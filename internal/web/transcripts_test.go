package web

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"studio-suara/internal/audio"
	"studio-suara/internal/store"
)

func wav(d time.Duration) []byte {
	return audio.WAV(make([]byte, 2*int(d*uploadRate/time.Second)), uploadRate)
}

// unggah mengirim rekaman seperti browser. Isian ditulis "nama=nilai"; requests bawaannya semua potongan.
func (a *app) unggah(c *http.Cookie, want int, fields []string, parts ...[]byte) *httptest.ResponseRecorder {
	a.t.Helper()
	var b bytes.Buffer
	w := multipart.NewWriter(&b)
	for _, f := range append([]string{"requests=" + strconv.Itoa(len(parts))}, fields...) {
		k, v, _ := strings.Cut(f, "=")
		w.WriteField(k, v)
	}
	for _, p := range parts {
		f, _ := w.CreateFormFile("part", "rekaman.wav")
		f.Write(p)
	}
	w.Close()
	r := httptest.NewRequest("POST", "/api/transcripts", &b)
	r.Header.Set("Content-Type", w.FormDataContentType())
	r.AddCookie(c)
	out := httptest.NewRecorder()
	a.h.ServeHTTP(out, r)
	if out.Code != want {
		a.t.Fatalf("status %d, ingin %d: %s", out.Code, want, out.Body)
	}
	return out
}

func (a *app) transkrip(w *httptest.ResponseRecorder) (x store.Transcript) {
	a.t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), &x); err != nil {
		a.t.Fatal(err)
	}
	return x
}

func TestTranskripPrivat(t *testing.T) {
	a := newApp(t)
	_, admin := a.account("admin", true)
	_, c := a.account("raka", false)
	x := a.transkrip(a.unggah(c, 201, []string{"title=  Rapat  tim ", "language=id"}, wav(2*time.Second), wav(time.Second)))
	if x.Title != "Rapat tim" || x.Language != "id" || len(x.Parts) != 2 || x.Parts[1].StartMS != 2000 || x.Parts[1].DurationMS != 1000 {
		t.Errorf("%+v", x)
	}
	path := "/api/transcripts/" + x.ID
	retry := `{"part_ids":["` + x.Parts[0].ID + `"]}`
	for _, q := range [][3]string{{"GET", path, ""}, {"PATCH", path, `{"text":"x"}`}, {"DELETE", path, ""}, {"POST", path + "/retry", retry}} {
		a.do(admin, q[0], q[1], q[2], 404)
		a.do(nil, q[0], q[1], q[2], 401)
	}
	if b := a.do(admin, "GET", "/api/transcripts", "", 200).Body.String(); b != "[]\n" {
		t.Errorf("daftar milik orang lain: %s", b)
	}
	// Potongan milik orang lain tidak bisa dititipkan lewat transkrip sendiri.
	mine := a.transkrip(a.unggah(admin, 201, nil, wav(time.Second)))
	a.do(admin, "POST", "/api/transcripts/"+mine.ID+"/retry", retry, 409)

	if k := code(a.do(c, "PATCH", path, `{"text":"x"}`, 409)); k != "belum_selesai" {
		t.Error(k)
	}
	for _, text := range []string{"Halo.", "Selesai."} {
		j, err := a.s.Claim()
		if err == nil {
			err = a.s.FinishPart(j.ID, text)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if x := a.transkrip(a.do(c, "GET", path, "", 200)); x.Text != "Halo. Selesai." {
		t.Errorf("%q", x.Text)
	}
	if x := a.transkrip(a.do(c, "PATCH", path, `{"text":"Halo semua."}`, 200)); x.Text != "Halo semua." {
		t.Errorf("%q", x.Text)
	}
	a.used(c, 2)
	a.do(c, "DELETE", path, "", 204)
	a.do(c, "GET", path, "", 404)
}

func TestUnggahanDitolak(t *testing.T) {
	bangun := 0
	a := newApp(t, func(c *Config) { c.Wake = func() { bangun++ } })
	user, c := a.account("raka", false)
	if err := a.s.SetDailyLimit(user, 1); err != nil {
		t.Fatal(err)
	}
	ok := wav(time.Second)
	longer := func(d time.Duration, n int) (out [][]byte) {
		for range n {
			out = append(out, wav(d))
		}
		return out
	}
	for name, x := range map[string]struct {
		status int
		code   string
		fields []string
		parts  [][]byte
	}{
		"tanpa rekaman":          {400, "rekaman", nil, nil},
		"bukan WAV":              {400, "rekaman", nil, [][]byte{ok, []byte("ID3")}},
		"44,1 kHz":               {400, "rekaman", nil, [][]byte{audio.WAV(make([]byte, 100), 44100)}},
		"kosong":                 {400, "rekaman", nil, [][]byte{wav(0)}},
		"terpotong":              {400, "rekaman", nil, [][]byte{ok[:len(ok)-2]}},
		"lebih dari header":      {400, "rekaman", nil, [][]byte{append(bytes.Clone(ok), 0)}},
		"bahasa aneh":            {400, "rekaman", []string{"language=../x"}, [][]byte{ok}},
		"isian asing":            {400, "rekaman", []string{"model=x"}, [][]byte{ok}},
		"potongan terlalu besar": {400, "rekaman", nil, longer(14*time.Minute, 1)},
		"lebih dari 30 menit":    {413, "terlalu_panjang", nil, longer(10*time.Minute+time.Second, 3)},
		"terlalu banyak":         {400, "rekaman", nil, longer(time.Second, maxParts+1)},
		"request berlebih":       {400, "rekaman", []string{"requests=2"}, [][]byte{ok}},
		"request bukan angka":    {400, "rekaman", []string{"requests=x"}, [][]byte{ok}},
		"jatah kurang":           {409, "jatah_kurang", nil, [][]byte{ok, ok}},
	} {
		if k := code(a.unggah(c, x.status, x.fields, x.parts...)); k != x.code {
			t.Errorf("%s: kode %q", name, k)
		}
		if e, err := os.ReadDir(filepath.Join(a.dir, "uploads")); err != nil || len(e) != 0 {
			t.Errorf("%s: %d berkas tertinggal (%v)", name, len(e), err)
		}
	}
	a.do(c, "POST", "/api/transcripts", "{}", 400)
	a.used(c, 0)
	if bangun != 0 {
		t.Error("antrean dibangunkan")
	}
	a.unggah(c, 201, []string{"language=", "requests=1"}, ok, ok)
	a.used(c, 1)
	if bangun != 1 {
		t.Error("antrean tidak dibangunkan")
	}
}

func TestTranskripPanjang(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	five := wav(5 * time.Minute)
	x := a.transkrip(a.unggah(c, 201, nil, five, five, five, five, five, five))
	if p := x.Parts[5]; p.StartMS != 25*60_000 {
		t.Errorf("%+v", p)
	}
}
