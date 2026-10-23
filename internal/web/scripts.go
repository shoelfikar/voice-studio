package web

import (
	"errors"
	"fmt"
	"net/http"
	"unicode/utf8"

	"studio-suara/internal/script"
	"studio-suara/internal/store"
)

func (s *server) listScripts(w http.ResponseWriter, r *http.Request, u store.User) {
	out, err := s.Store.Scripts(u.ID)
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) getScript(w http.ResponseWriter, r *http.Request, u store.User) {
	out, err := s.Store.Script(u.ID, r.PathValue("id"))
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

// saveScript membuat naskah baru, atau menyimpan naskah {id}. Naskah yang tagnya salah tetap
// disimpan; kesalahannya ikut di jawaban dan bagiannya tidak bisa dibuat.
func (s *server) saveScript(w http.ResponseWriter, r *http.Request, u store.User) {
	var in struct {
		Body  string  `json:"body"`
		Speed float64 `json:"speed"`
	}
	if !read(w, r, &in) {
		return
	}
	if in.Speed < 0.5 || in.Speed > 2 {
		fail(w, 400, "kecepatan", "Kecepatan harus antara 0,5 dan 2.")
		return
	}
	if utf8.RuneCountInString(in.Body) > script.MaxRunes {
		fail(w, 400, "terlalu_panjang", "Naskahmu lebih dari 20.000 karakter. Pecah menjadi dua naskah.")
		return
	}
	var out store.Script
	var err error
	if id := r.PathValue("id"); id == "" {
		out, err = s.Store.CreateScript(u.ID, in.Body, in.Speed)
	} else {
		out, err = s.Store.SaveScript(u.ID, id, in.Body, in.Speed)
	}
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) deleteScript(w http.ResponseWriter, r *http.Request, u store.User) {
	if err := s.Store.DeleteScript(u.ID, r.PathValue("id")); err != nil {
		failErr(w, r, err)
		return
	}
	w.WriteHeader(204)
}

// generate mengantrekan bagian yang disebut. Satu bagian selalu satu request, jadi jumlahnya
// tidak bisa berbeda dari yang dilihat pengguna.
func (s *server) generate(w http.ResponseWriter, r *http.Request, u store.User) {
	var in struct {
		SegmentIDs []string `json:"segment_ids"`
	}
	if !read(w, r, &in) {
		return
	}
	id := r.PathValue("id")
	if _, err := s.Store.Script(u.ID, id); err != nil {
		failErr(w, r, err)
		return
	}
	switch err := s.Store.Enqueue(u.ID, id, in.SegmentIDs); {
	case errors.Is(err, store.ErrStale):
		fail(w, 409, "naskah_berubah", "Naskahnya berubah di tab atau perangkat lain. Periksa lagi jumlah request-nya.")
		return
	case errors.Is(err, store.ErrInvalid):
		fail(w, 400, "naskah_salah", "Perbaiki dulu bagian yang ditandai.")
		return
	case errors.Is(err, store.ErrQuota):
		fail(w, 409, "jatah_kurang", fmt.Sprintf("Butuh %d request, sisa jatahmu %d.", len(in.SegmentIDs), max(0, u.DailyLimit-u.Used)))
		return
	case err != nil:
		failErr(w, r, err)
		return
	}
	s.Wake()
	s.getScript(w, r, u)
}

func (s *server) takeAudio(w http.ResponseWriter, r *http.Request, u store.User) {
	path, err := s.Store.TakeFile(u.ID, r.PathValue("id"))
	if err != nil {
		failErr(w, r, err)
		return
	}
	http.ServeFile(w, r, path)
}
