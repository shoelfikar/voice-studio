package queue

import (
	"context"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"studio-suara/internal/openrouter"
	"studio-suara/internal/store"
)

// transcribe menjalankan antrean berisi satu transkrip yang isi tiap potongannya disebut.
func transcribe(t *testing.T, answer func(part string) (*http.Response, error), parts ...string) store.Transcript {
	t.Helper()
	e := start(t, 0, nil)
	e.stop()
	var uploads []store.Upload
	for _, p := range parts {
		id, err := e.st.SaveUpload(strings.NewReader(p))
		if err != nil {
			t.Fatal(err)
		}
		uploads = append(uploads, store.Upload{ID: id, Duration: time.Minute})
	}
	x, err := e.st.CreateTranscript(e.user, "", "id", uploads, len(uploads))
	if err != nil {
		t.Fatal(err)
	}
	q := New(e.st, openrouter.New("k").WithTransport(transport(func(r *http.Request) (*http.Response, error) {
		f, _, err := r.FormFile("file")
		if err != nil || r.FormValue("language") != "id" {
			t.Errorf("isi request: %v, bahasa %q", err, r.FormValue("language"))
			return nil, err
		}
		b, _ := io.ReadAll(f)
		return answer(string(b))
	})))
	ctx, cancel := context.WithCancel(t.Context())
	go q.Run(ctx)
	time.Sleep(5 * time.Minute)
	cancel()
	synctest.Wait()
	x, err = e.st.Transcript(e.user, x.ID)
	if err != nil {
		t.Fatal(err)
	}
	return x
}

func says(text string) *http.Response {
	return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"text":"<|speaker:0|> ` + text + `"}`))}
}

func TestUrutanPotongan(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var mu sync.Mutex
		var done []string
		x := transcribe(t, func(part string) (*http.Response, error) {
			if part == "satu" {
				time.Sleep(time.Minute) // selesai paling akhir
			}
			mu.Lock()
			defer mu.Unlock()
			done = append(done, part)
			return says(part), nil
		}, "satu", "dua", "tiga")
		if !slices.Equal(done, []string{"dua", "tiga", "satu"}) {
			t.Errorf("urutan selesai: %v", done)
		}
		if x.Text != "satu dua tiga" {
			t.Errorf("%q", x.Text)
		}
	})
}

func TestPotonganGagalTidakMembuangLain(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		x := transcribe(t, func(part string) (*http.Response, error) {
			if part == "dua" {
				return fixture(502, "stt_200.json"), nil
			}
			return says(part), nil
		}, "satu", "dua", "tiga")
		if x.Text != "satu tiga" || x.Parts[1].Status != "gagal" || x.Parts[1].Error != store.FailedService {
			t.Errorf("%q, potongan kedua %+v", x.Text, x.Parts[1])
		}
	})
}
