package web

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"studio-suara/internal/audio"
	"studio-suara/internal/script"
	"studio-suara/internal/store"
)

const (
	sampleRate    = 44100 // sama dengan aturan contoh di web/src/pages/Suara.tsx
	minSample     = 10 * time.Second
	maxSample     = 60 * time.Second // contohnya dikirim ulang di setiap request, jadi dijaga tetap kecil
	maxTranscript = 2000

	// consent disimpan bersama suaranya. Browser mengirim bunyi yang dilihat pengguna, dan harus sama persis.
	consent = "Pemilik suara ini mengizinkan suaranya ditiru di aplikasi ini."
)

func (s *server) listClones(w http.ResponseWriter, r *http.Request, u store.User) {
	out, err := s.Store.Clones(u.ID)
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) createClone(w http.ResponseWriter, r *http.Request, u store.User) {
	const size = 8 << 20 // contoh 60 detik berukuran 5,3 MB; semuanya muat di memori, tanpa berkas sementara
	r.Body = http.MaxBytesReader(w, r.Body, size)
	if err := r.ParseMultipartForm(size); err != nil {
		if _, big := errors.AsType[*http.MaxBytesError](err); big {
			failLength(w)
		} else {
			failSample(w)
		}
		return
	}
	if r.PostFormValue("consent") != consent {
		fail(w, 400, "tanpa_izin", "Centang dulu pernyataan izin dari pemilik suara.")
		return
	}
	name, ok := cloneName(w, r.PostFormValue("name"))
	if !ok {
		return
	}
	transcript := strings.TrimSpace(strings.ToValidUTF8(r.PostFormValue("transcript"), ""))
	if utf8.RuneCountInString(transcript) > maxTranscript {
		fail(w, 400, "terlalu_panjang", "Isi rekamannya lebih dari 2.000 karakter. Tulis hanya yang diucapkan.")
		return
	}
	f, _, err := r.FormFile("sample")
	if err != nil {
		failSample(w)
		return
	}
	defer f.Close()
	wav, err := io.ReadAll(f)
	if err != nil || len(wav) < audio.HeaderSize {
		failSample(w)
		return
	}
	pcm := wav[audio.HeaderSize:]
	if n, ok := audio.ReadHeader(wav[:audio.HeaderSize], sampleRate); !ok || n != int64(len(pcm)) {
		failSample(w)
		return
	}
	length := audio.Length(pcm, sampleRate)
	if length < minSample || length > maxSample {
		failLength(w)
		return
	}
	out, err := s.Store.CreateClone(u.ID, name, transcript, consent, wav, length)
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 201, out)
}

func failSample(w http.ResponseWriter) {
	fail(w, 400, "rekaman", "Rekaman ini tidak bisa dibaca server. Muat ulang halaman, lalu coba lagi.")
}

func failLength(w http.ResponseWriter) {
	fail(w, 400, "durasi", "Rekamannya harus 10 sampai 60 detik.")
}

func cloneName(w http.ResponseWriter, s string) (string, bool) {
	name := strings.Join(strings.Fields(strings.ToValidUTF8(s, "")), " ")
	if n := utf8.RuneCountInString(name); n == 0 || n > script.MaxName {
		fail(w, 400, "nama", "Nama suara harus 1 sampai 40 karakter.")
		return "", false
	}
	return name, true
}

func (s *server) renameClone(w http.ResponseWriter, r *http.Request, u store.User) {
	var in struct {
		Name string `json:"name"`
	}
	if !read(w, r, &in) {
		return
	}
	name, ok := cloneName(w, in.Name)
	if !ok {
		return
	}
	out, err := s.Store.RenameClone(u.ID, r.PathValue("id"), name)
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) deleteClone(w http.ResponseWriter, r *http.Request, u store.User) {
	if err := s.Store.DeleteClone(u.ID, r.PathValue("id")); err != nil {
		failErr(w, r, err)
		return
	}
	w.WriteHeader(204)
}

func (s *server) cloneAudio(w http.ResponseWriter, r *http.Request, u store.User) {
	path, err := s.Store.CloneFile(u.ID, r.PathValue("id"))
	if err != nil {
		failErr(w, r, err)
		return
	}
	http.ServeFile(w, r, path)
}
