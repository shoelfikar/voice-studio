package web

import (
	"bytes"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"
	"unicode/utf8"

	"studio-suara/internal/fish"
	"studio-suara/internal/script"
	"studio-suara/internal/store"
)

const maxVoiceID = 64

func (s *server) listVoices(w http.ResponseWriter, r *http.Request, _ store.User) {
	out, err := s.Store.LibraryVoices()
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

// voiceSample hanya untuk suara yang sudah dipilih admin.
func (s *server) voiceSample(w http.ResponseWriter, r *http.Request, u store.User) {
	ok, err := s.Store.HasLibraryVoice(r.PathValue("id"))
	if err == nil && !ok {
		err = store.ErrNotFound
	}
	if err != nil {
		failErr(w, r, err)
		return
	}
	s.librarySample(w, r, u)
}

// librarySample meneruskan contoh audio lewat server, supaya browser anggota tidak menghubungi Fish.
func (s *server) librarySample(w http.ResponseWriter, r *http.Request, _ store.User) {
	b, err := s.Fish.Sample(r.Context(), r.PathValue("id"))
	if err != nil {
		failFish(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(b)) // Safari hanya memutar audio yang mendukung Range
}

func (s *server) searchLibrary(w http.ResponseWriter, r *http.Request, _ store.User) {
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	gender := q.Get("gender")
	if gender != "" && gender != "female" && gender != "male" || utf8.RuneCountInString(q.Get("q")) > 100 || page > 100 {
		fail(w, 400, "isian", "Isian tidak bisa dibaca.")
		return
	}
	items, more, err := s.Fish.Search(r.Context(), q.Get("q"), gender, max(1, page))
	if err != nil {
		failFish(w, r, err)
		return
	}
	send(w, 200, map[string]any{"items": items, "more": more})
}

func (s *server) addVoice(w http.ResponseWriter, r *http.Request, _ store.User) {
	var in struct{ ID string }
	if !read(w, r, &in) {
		return
	}
	v, err := s.Fish.Voice(r.Context(), in.ID)
	if err != nil {
		failFish(w, r, err)
		return
	}
	name := []rune(v.Name)
	if len(name) == 0 {
		name = []rune("Suara tanpa nama")
	}
	if err := s.Store.AddLibraryVoice(store.LibraryVoice{ID: v.ID, Name: string(name[:min(len(name), script.MaxName)]), Gender: v.Gender}); err != nil {
		failErr(w, r, err)
		return
	}
	s.listVoices(w, r, store.User{})
}

func (s *server) deleteVoice(w http.ResponseWriter, r *http.Request, _ store.User) {
	if err := s.Store.DeleteLibraryVoice(r.PathValue("id")); err != nil {
		failErr(w, r, err)
		return
	}
	s.listVoices(w, r, store.User{})
}

func failFish(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, fish.ErrNotFound) {
		fail(w, 404, "suara_hilang", "Suara ini sudah tidak ada di pustaka Fish Audio.")
		return
	}
	if errors.Is(err, fish.ErrNoSample) {
		fail(w, 404, "tanpa_contoh", "Suara ini tidak punya contoh audio.")
		return
	}
	if r.Context().Err() == nil {
		log.Printf("pustaka suara: %v", err)
	}
	fail(w, 502, "pustaka", "Pustaka Fish Audio tidak bisa dihubungi. Coba lagi sebentar lagi.")
}
