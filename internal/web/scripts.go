package web

import (
	"errors"
	"fmt"
	"log"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"studio-suara/internal/audio"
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
		script.Doc
		Speed float64 `json:"speed"`
	}
	if !read(w, r, &in) {
		return
	}
	if in.Speed < 0.5 || in.Speed > 2 {
		fail(w, 400, "kecepatan", "Kecepatan harus antara 0,5 dan 2.")
		return
	}
	if len(in.Voice) > maxVoiceID {
		fail(w, 400, "suara", "Suara ini tidak dikenal. Pilih suara lain.")
		return
	}
	if d := in.Dialog; d != nil && !validDialog(w, d) {
		return
	}
	if in.Runes() > script.MaxRunes {
		fail(w, 400, "terlalu_panjang", "Naskahmu lebih dari 20.000 karakter. Pecah menjadi dua naskah.")
		return
	}
	var out store.Script
	var err error
	if id := r.PathValue("id"); id == "" {
		out, err = s.Store.CreateScript(u.ID, in.Doc, in.Speed)
	} else {
		out, err = s.Store.SaveScript(u.ID, id, in.Doc, in.Speed)
	}
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func validDialog(w http.ResponseWriter, d *script.Dialog) bool {
	if len(d.Turns) > script.MaxTurns {
		fail(w, 400, "terlalu_panjang", fmt.Sprintf("Dialogmu lebih dari %d giliran. Pecah menjadi dua naskah.", script.MaxTurns))
		return false
	}
	ok := len(d.Turns) > 0 && len(d.Speakers) <= script.MaxSpeakers
	for _, s := range d.Speakers {
		ok = ok && strings.TrimSpace(s.Name) != "" && utf8.RuneCountInString(s.Name) <= script.MaxName && len(s.Voice) <= maxVoiceID
	}
	for _, t := range d.Turns {
		ok = ok && t.Speaker >= 0 && t.Speaker < len(d.Speakers)
	}
	if !ok {
		fail(w, 400, "pembicara", fmt.Sprintf("Dialog butuh minimal satu giliran, dan nama pembicara harus 1 sampai %d karakter.", script.MaxName))
	}
	return ok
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
	case errors.Is(err, store.ErrVoice):
		fail(w, 409, "suara_dicabut", "Suara yang dipakai naskah ini sudah tidak tersedia. Pilih suara lain, lalu buat lagi.")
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

// scriptAudio mengirim satu WAV dari versi terpilih semua bagian.
func (s *server) scriptAudio(w http.ResponseWriter, r *http.Request, u store.User) {
	x, err := s.Store.Script(u.ID, r.PathValue("id"))
	if err != nil {
		failErr(w, r, err)
		return
	}
	var missing, odd []string
	for i, g := range x.Segments {
		if !g.Ready {
			missing = append(missing, strconv.Itoa(i+1))
		} else if g.Rate != x.Segments[0].Rate {
			odd = append(odd, strconv.Itoa(i+1))
		}
	}
	switch {
	case len(x.Segments) == 0:
		fail(w, 409, "belum_jadi", "Naskah ini belum punya audio.")
		return
	case missing != nil:
		fail(w, 409, "belum_jadi", "Audio bagian "+strings.Join(missing, ", ")+" belum jadi atau tidak cocok lagi dengan naskahnya. Buat dulu untuk mengunduh.")
		return
	case odd != nil:
		fail(w, 409, "sample_rate_beda", "Kualitas audio bagian "+strings.Join(odd, ", ")+" berbeda dari bagian 1, jadi tidak bisa digabung. Buat ulang dulu untuk mengunduh.")
		return
	}
	j, err := audio.Join(s.Store.AudioFiles(x), x.Segments[0].Rate)
	if err != nil {
		failErr(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "audio/wav")
	w.Header().Set("Content-Length", strconv.FormatInt(j.Size, 10))
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": fileName(x.Title) + ".wav"}))
	if _, err := j.WriteTo(w); err != nil {
		if r.Context().Err() == nil {
			log.Printf("unduh %s: %v", x.ID, err)
		}
		panic(http.ErrAbortHandler) // supaya browser tidak menganggap berkas yang terpotong sudah lengkap
	}
}

// fileName membuang karakter yang ditolak sistem berkas.
func fileName(title string) string {
	return strings.Trim(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune(`/\:*?"<>|`, r) {
			return -1
		}
		return r
	}, title), " .")
}

func (s *server) listTakes(w http.ResponseWriter, r *http.Request, u store.User) {
	out, err := s.Store.Takes(u.ID, r.PathValue("id"))
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) selectTake(w http.ResponseWriter, r *http.Request, u store.User) {
	var in struct {
		TakeID string `json:"take_id"`
	}
	if !read(w, r, &in) {
		return
	}
	out, err := s.Store.SelectTake(u.ID, r.PathValue("id"), in.TakeID)
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

// takeDetail mengirim yang dibutuhkan pemutar selain audionya. Isinya tidak pernah berubah.
func (s *server) takeDetail(w http.ResponseWriter, r *http.Request, u store.User) {
	path, words, err := s.Store.TakeFile(u.ID, r.PathValue("id"))
	if err == nil {
		var peaks []int
		if peaks, err = audio.Peaks(path); err == nil {
			send(w, 200, map[string]any{"words": words, "peaks": peaks})
			return
		}
	}
	failErr(w, r, err)
}

func (s *server) takeAudio(w http.ResponseWriter, r *http.Request, u store.User) {
	path, _, err := s.Store.TakeFile(u.ID, r.PathValue("id"))
	if err != nil {
		failErr(w, r, err)
		return
	}
	http.ServeFile(w, r, path)
}
