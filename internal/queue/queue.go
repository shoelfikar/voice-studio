// Package queue mengirim pekerjaan antre ke OpenRouter tanpa melewati batas per menitnya.
package queue

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"sync"
	"time"

	"studio-suara/internal/audio"
	"studio-suara/internal/openrouter"
	"studio-suara/internal/store"
)

const (
	gap      = 3 * time.Second // 20 request per menit
	parallel = 4
	maxTries = 3 // untuk 429 per menit
)

type Queue struct {
	store  *store.Store
	client *openrouter.Client
	wake   chan struct{}

	mu    sync.Mutex
	next  time.Time      // request berikutnya paling cepat dikirim saat ini
	tries map[string]int // jumlah 429 per menit untuk tiap pekerjaan
}

func New(st *store.Store, c *openrouter.Client) *Queue {
	return &Queue{store: st, client: c, wake: make(chan struct{}, 1), tries: map[string]int{}}
}

// Wake memberi tahu bahwa ada pekerjaan baru.
func (q *Queue) Wake() {
	select {
	case q.wake <- struct{}{}:
	default:
	}
}

// Run bekerja sampai ctx dibatalkan. Request yang sedang berjalan ikut dibatalkan, dan
// pekerjaannya ditandai gagal saat Run berikutnya.
func (q *Queue) Run(ctx context.Context) {
	report(q.store.Recover())
	var wg sync.WaitGroup
	defer wg.Wait()
	slots := make(chan struct{}, parallel)
	for {
		select {
		case slots <- struct{}{}:
		case <-ctx.Done():
			return
		}
		if !q.waitTurn(ctx) {
			return
		}
		job, err := q.store.Claim()
		if err != nil {
			<-slots
			var retry <-chan time.Time
			if !errors.Is(err, store.ErrNotFound) {
				report(err)
				retry = time.After(10 * time.Second)
			}
			select {
			case <-q.wake:
			case <-retry:
			case <-ctx.Done():
				return
			}
			continue
		}
		q.delay(gap)
		wg.Go(func() {
			defer func() { <-slots }()
			q.process(ctx, job)
		})
	}
}

// waitTurn menunggu giliran kirim. Gilirannya bisa mundur selama menunggu, karena 429.
func (q *Queue) waitTurn(ctx context.Context) bool {
	for {
		q.mu.Lock()
		d := time.Until(q.next)
		q.mu.Unlock()
		if d <= 0 {
			return ctx.Err() == nil
		}
		select {
		case <-time.After(d):
		case <-ctx.Done():
			return false
		}
	}
}

func (q *Queue) delay(d time.Duration) {
	q.mu.Lock()
	defer q.mu.Unlock()
	if t := time.Now().Add(d); t.After(q.next) {
		q.next = t
	}
}

// send mengirim satu request dan mengembalikan cara menyimpan hasilnya.
func (q *Queue) send(ctx context.Context, job store.Job) (save func() error, err error) {
	if job.Upload != "" {
		wav, err := os.ReadFile(job.Upload)
		if err != nil {
			return nil, err
		}
		text, err := q.client.Transcribe(ctx, wav, job.Language)
		return func() error { return q.store.FinishPart(job.ID, text) }, err
	}
	voice := openrouter.Voice{ID: job.Voice, Transcript: job.SampleText}
	if job.Sample != "" {
		if voice.Sample, err = os.ReadFile(job.Sample); err != nil {
			return nil, err
		}
	}
	s, err := q.client.Speak(ctx, job.Text, voice, job.Speed)
	return func() error {
		return q.store.Finish(job.ID, audio.WAV(s.PCM, s.Rate), s.Rate, audio.Length(s.PCM, s.Rate), s.Words)
	}, err
}

func (q *Queue) process(ctx context.Context, job store.Job) {
	save, err := q.send(ctx, job)
	if err == nil {
		if err := save(); err != nil && !errors.Is(err, store.ErrNotFound) {
			report(err, q.store.Fail(job, store.FailedService, true))
		}
		q.forget(job.ID)
		return
	}
	if ctx.Err() != nil {
		return
	}
	log.Printf("antrean: %s: %v", job.ID, err)
	e, answered := errors.AsType[*openrouter.Error](err)
	if answered && e.Minute && q.again(job.ID) {
		d := time.Until(e.Reset)
		if d <= 0 || d > time.Minute { // tidak dikirim, atau jam server ini meleset
			d = time.Minute
		}
		q.delay(d)
		report(q.store.Requeue(job))
		q.Wake()
		return
	}
	q.forget(job.ID)
	switch {
	case !answered:
		code, counted := store.FailedService, true
		if op, ok := errors.AsType[*net.OpError](err); ok && op.Op == "dial" {
			code, counted = store.FailedUnreachable, false // sambungan tidak pernah terbuka
		} else if _, ok := errors.AsType[*fs.PathError](err); ok {
			counted = false // berkasnya tidak terbaca, jadi tidak ada yang dikirim
			if job.Sample != "" {
				code = store.FailedVoice // suaranya baru saja dihapus pemiliknya
			}
		} else if n, ok := errors.AsType[net.Error](err); ok && n.Timeout() {
			code = store.FailedNoAnswer
		}
		report(q.store.Fail(job, code, counted))
	case e.NoVoice:
		report(q.store.Fail(job, store.FailedVoice, false))
	case e.Status == http.StatusTooManyRequests && !e.Minute:
		report(q.store.Hold(job, store.HeldAccount))
	case e.Status == http.StatusPaymentRequired:
		report(q.store.Hold(job, store.HeldBudget))
	case e.Status == http.StatusUnauthorized:
		report(q.store.Hold(job, store.HeldKey))
	case e.Status == http.StatusNotFound:
		report(q.store.Hold(job, store.HeldModel))
	default:
		report(q.store.Fail(job, store.FailedService, false))
	}
}

// again mencatat satu 429 dan menjawab apakah pekerjaan ini masih boleh dicoba.
func (q *Queue) again(id string) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.tries[id]++
	return q.tries[id] < maxTries
}

func (q *Queue) forget(id string) {
	q.mu.Lock()
	defer q.mu.Unlock()
	delete(q.tries, id)
}

func report(errs ...error) {
	if err := errors.Join(errs...); err != nil {
		log.Printf("antrean: %v", err)
	}
}
