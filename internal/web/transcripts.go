package web

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"studio-suara/internal/audio"
	"studio-suara/internal/store"
)

const (
	uploadRate  = 16000                          // browser selalu mengirim WAV 16-bit mono 16 kHz
	maxPart     = 25 << 20                       // batas satu request di OpenRouter
	maxParts    = 10                             // browser memotong 30 menit menjadi 6
	maxDuration = 30*time.Minute + time.Second   // sedetik untuk pembulatan saat konversi
	maxUpload   = 30*60*uploadRate*2 + (1 << 20) // 30 menit, ditambah header dan isian lain
	maxTitle    = 60
)

var languageRE = regexp.MustCompile(`^([a-z]{2})?$`)

func (s *server) listTranscripts(w http.ResponseWriter, r *http.Request, u store.User) {
	out, err := s.Store.Transcripts(u.ID)
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) getTranscript(w http.ResponseWriter, r *http.Request, u store.User) {
	out, err := s.Store.Transcript(u.ID, r.PathValue("id"))
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

// createTranscript menerima title, language, requests, lalu potongan rekaman sesuai urutannya.
// requests adalah jumlah request yang dilihat pengguna; potongan selebihnya ditahan.
func (s *server) createTranscript(w http.ResponseWriter, r *http.Request, u store.User) {
	r.Body = http.MaxBytesReader(w, r.Body, maxUpload)
	in, parts, err := s.readUpload(r)
	if err == nil && (len(parts) == 0 || in.requests < 0 || in.requests > len(parts)) {
		err = errUpload
	}
	if err != nil {
		if derr := s.Store.DropUploads(parts); derr != nil {
			log.Printf("membuang unggahan: %v", derr)
		}
		_, big := errors.AsType[*http.MaxBytesError](err)
		switch {
		case big || errors.Is(err, errTooLong):
			fail(w, 413, "terlalu_panjang", "Rekamannya terlalu panjang. Batasnya 30 menit, jadi potong dulu.")
		case errors.Is(err, errUpload):
			fail(w, 400, "rekaman", "Rekaman ini tidak bisa dibaca server. Muat ulang halaman, lalu coba lagi.")
		case r.Context().Err() == nil:
			failErr(w, r, err)
		}
		return
	}
	out, err := s.Store.CreateTranscript(u.ID, cutTitle(in.title), in.language, parts, in.requests)
	if errors.Is(err, store.ErrQuota) {
		failQuota(w, u, in.requests)
		return
	}
	if err != nil {
		failErr(w, r, err)
		return
	}
	s.Wake()
	send(w, 201, out)
}

var (
	errUpload  = errors.New("unggahan tidak sesuai")
	errTooLong = errors.New("rekaman terlalu panjang")
)

type uploadForm struct {
	title, language string
	requests        int
}

// readUpload menulis potongan langsung ke disk. Yang sudah tertulis dikembalikan juga saat gagal.
func (s *server) readUpload(r *http.Request) (in uploadForm, parts []store.Upload, err error) {
	m, err := r.MultipartReader()
	if err != nil {
		return in, nil, errUpload
	}
	var total time.Duration
	for {
		p, err := m.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return in, parts, badUpload(err)
		}
		if name := p.FormName(); name != "part" {
			b, err := io.ReadAll(io.LimitReader(p, 4<<10))
			switch {
			case err != nil:
				return in, parts, badUpload(err)
			case name == "title":
				in.title = string(b)
			case name == "language" && languageRE.Match(b):
				in.language = string(b)
			case name == "requests":
				if in.requests, err = strconv.Atoi(string(b)); err != nil {
					return in, parts, errUpload
				}
			default:
				return in, parts, errUpload
			}
			continue
		}
		head := make([]byte, audio.HeaderSize)
		if _, err := io.ReadFull(p, head); err != nil {
			return in, parts, badUpload(err)
		}
		n, ok := audio.ReadHeader(head, uploadRate)
		if !ok || n > maxPart-audio.HeaderSize || len(parts) == maxParts {
			return in, parts, errUpload
		}
		d := time.Duration(n/2) * time.Second / uploadRate
		if total += d; total > maxDuration {
			return in, parts, errTooLong
		}
		c := &counter{r: io.LimitReader(p, n+1)}
		id, err := s.Store.SaveUpload(io.MultiReader(bytes.NewReader(head), c))
		if err != nil {
			return in, parts, badUpload(err)
		}
		parts = append(parts, store.Upload{ID: id, Duration: d})
		if c.n != n {
			return in, parts, errUpload
		}
	}
	return in, parts, nil
}

// badUpload membedakan kiriman yang terpotong dari kegagalan server.
func badUpload(err error) error {
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return errUpload
	}
	return err
}

type counter struct {
	r io.Reader
	n int64
}

func (c *counter) Read(b []byte) (int, error) {
	n, err := c.r.Read(b)
	c.n += int64(n)
	return n, err
}

func cutTitle(t string) string {
	r := []rune(strings.Join(strings.Fields(strings.ToValidUTF8(t, "")), " "))
	if len(r) == 0 {
		return "Rekaman tanpa judul"
	}
	if len(r) > maxTitle {
		return strings.TrimSpace(string(r[:maxTitle-1])) + "…"
	}
	return string(r)
}

func (s *server) editTranscript(w http.ResponseWriter, r *http.Request, u store.User) {
	var in struct {
		Text string `json:"text"`
	}
	if !read(w, r, &in) {
		return
	}
	out, err := s.Store.EditTranscript(u.ID, r.PathValue("id"), in.Text)
	if errors.Is(err, store.ErrStale) {
		fail(w, 409, "belum_selesai", "Transkrip baru bisa disunting setelah semua potongannya selesai.")
		return
	}
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) deleteTranscript(w http.ResponseWriter, r *http.Request, u store.User) {
	if err := s.Store.DeleteTranscript(u.ID, r.PathValue("id")); err != nil {
		failErr(w, r, err)
		return
	}
	w.WriteHeader(204)
}

// retryTranscript mengantrekan lagi potongan yang disebut; satu potongan satu request.
func (s *server) retryTranscript(w http.ResponseWriter, r *http.Request, u store.User) {
	var in struct {
		PartIDs []string `json:"part_ids"`
	}
	if !read(w, r, &in) {
		return
	}
	id := r.PathValue("id")
	if _, err := s.Store.Transcript(u.ID, id); err != nil {
		failErr(w, r, err)
		return
	}
	out, err := s.Store.RetryParts(u.ID, id, in.PartIDs)
	switch {
	case errors.Is(err, store.ErrStale):
		fail(w, 409, "transkrip_berubah", "Transkripnya berubah di tab atau perangkat lain. Periksa lagi jumlah request-nya.")
		return
	case errors.Is(err, store.ErrQuota):
		failQuota(w, u, len(in.PartIDs))
		return
	case err != nil:
		failErr(w, r, err)
		return
	}
	s.Wake()
	send(w, 200, out)
}

func failQuota(w http.ResponseWriter, u store.User, n int) {
	fail(w, 409, "jatah_kurang", fmt.Sprintf("Butuh %d request, sisa jatahmu %d.", n, max(0, u.DailyLimit-u.Used)))
}
