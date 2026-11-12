package web

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"studio-suara/internal/audio"
	"studio-suara/internal/store"
)

func contohSuara(d time.Duration) []byte {
	return audio.WAV(make([]byte, 2*int(d*sampleRate/time.Second)), sampleRate)
}

// tiru mengirim form suara baru. Isian ditulis "nama=nilai" dan menimpa bawaannya.
func (a *app) tiru(c *http.Cookie, want int, wav []byte, fields ...string) *httptest.ResponseRecorder {
	a.t.Helper()
	in := map[string]string{"name": "Raka", "consent": consent}
	for _, f := range fields {
		k, v, _ := strings.Cut(f, "=")
		in[k] = v
	}
	var b bytes.Buffer
	w := multipart.NewWriter(&b)
	for k, v := range in {
		w.WriteField(k, v)
	}
	if wav != nil {
		f, _ := w.CreateFormFile("sample", "contoh.wav")
		f.Write(wav)
	}
	w.Close()
	r := httptest.NewRequest("POST", "/api/clones", &b)
	r.Header.Set("Content-Type", w.FormDataContentType())
	r.AddCookie(c)
	out := httptest.NewRecorder()
	a.h.ServeHTTP(out, r)
	if out.Code != want {
		a.t.Fatalf("status %d, ingin %d: %s", out.Code, want, out.Body)
	}
	return out
}

func (a *app) suara(c *http.Cookie, name string) (v store.Clone) {
	a.t.Helper()
	if err := json.Unmarshal(a.tiru(c, 201, contohSuara(10*time.Second), "name="+name).Body.Bytes(), &v); err != nil {
		a.t.Fatal(err)
	}
	return v
}

func (a *app) ditolak(c *http.Cookie, nama, kode string, wav []byte, fields ...string) {
	a.t.Helper()
	if k := code(a.tiru(c, 400, wav, fields...)); k != kode {
		a.t.Errorf("%s: kode %q, ingin %q", nama, k, kode)
	}
	if e, err := os.ReadDir(filepath.Join(a.dir, "voices")); err != nil || len(e) != 0 {
		a.t.Errorf("%s: %d berkas tertinggal (%v)", nama, len(e), err)
	}
}

func TestTolakTanpaIzin(t *testing.T) {
	a := newApp(t)
	user, c := a.account("raka", false)
	ok := contohSuara(10 * time.Second)
	for _, v := range []string{"", "true", "Pemilik suara ini mengizinkan."} {
		a.ditolak(c, "izin "+v, "tanpa_izin", ok, "consent="+v)
	}
	a.ditolak(c, "tanpa nama", "nama", ok, "name=  ")
	a.ditolak(c, "nama panjang", "nama", ok, "name="+strings.Repeat("a", 41))
	a.ditolak(c, "isi rekaman panjang", "terlalu_panjang", ok, "transcript="+strings.Repeat("a", 2001))
	if vs, err := a.s.Clones(user); err != nil || len(vs) != 0 {
		t.Errorf("%+v %v", vs, err)
	}
}

func TestTolakDurasi(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	for _, d := range []time.Duration{9 * time.Second, 61 * time.Second, 5 * time.Minute} {
		a.ditolak(c, d.String(), "durasi", contohSuara(d))
	}
	a.tiru(c, 201, contohSuara(10*time.Second))
	a.tiru(c, 201, contohSuara(60*time.Second))
}

func TestTolakBukanWAV(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	ok := contohSuara(10 * time.Second)
	for nama, b := range map[string][]byte{
		"tanpa berkas":      nil,
		"MP3":               []byte("ID3"),
		"MP3 panjang":       bytes.Repeat([]byte("ID3"), 1000),
		"16 kHz":            wav(10 * time.Second),
		"terpotong":         ok[:len(ok)-2],
		"lebih dari header": append(bytes.Clone(ok), 0, 0),
	} {
		a.ditolak(c, nama, "rekaman", b)
	}
	a.do(c, "POST", "/api/clones", "{}", 400)
}

func TestHapusSuaraMenghapusBerkas(t *testing.T) {
	a := newApp(t)
	user, c := a.account("raka", false)
	v := a.suara(c, "  Raka   asli ")
	path := filepath.Join(a.dir, "voices", v.ID+".wav")
	if v.Name != "Raka asli" || v.DurationMS != 10_000 {
		t.Errorf("%+v", v)
	}
	if b := a.do(c, "GET", "/api/clones/"+v.ID+"/audio", "", 200).Body.Bytes(); !bytes.Equal(b, contohSuara(10*time.Second)) {
		t.Errorf("contoh %d byte", len(b))
	}
	a.do(c, "PATCH", "/api/clones/"+v.ID, `{"name":" "}`, 400)
	a.do(c, "PATCH", "/api/clones/"+v.ID, `{"name":"Raka"}`, 200)

	narasi := map[string]any{"body": "Halo.", "speed": 1, "voice": v.ID}
	jadi := a.buat(c, a.script(c, "POST", "", narasi), 44100, 0)
	tunggu := a.script(c, "POST", "", narasi)
	a.do(c, "POST", "/api/scripts/"+tunggu.ID+"/generate", pilih(tunggu.Segments[0].ID), 200)
	a.used(c, 2)
	if ts, _ := a.s.Takes(user, jadi.Segments[0].ID); len(ts) != 1 || ts[0].VoiceName != "Raka" {
		t.Errorf("%+v", ts)
	}

	a.do(c, "DELETE", "/api/clones/"+v.ID, "", 204)
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("contohnya masih ada (%v)", err)
	}
	a.do(c, "DELETE", "/api/clones/"+v.ID, "", 404)
	a.used(c, 1) // yang masih antre tidak pernah dikirim
	if _, err := a.s.Claim(); err != store.ErrNotFound {
		t.Errorf("pekerjaan tersisa: %v", err)
	}
	if g := a.script(c, "GET", "/"+tunggu.ID, nil).Segments[0]; g.Status != "gagal" || g.Error != store.FailedVoice {
		t.Errorf("%+v", g)
	}
	if g := a.script(c, "GET", "/"+jadi.ID, nil).Segments[0]; !g.Ready {
		t.Error("audio yang sudah dibuat ikut hilang")
	}
	if k := code(a.do(c, "POST", "/api/scripts/"+jadi.ID+"/generate", pilih(jadi.Segments[0].ID), 409)); k != "suara_dicabut" {
		t.Error(k)
	}
}

func TestSuaraPrivat(t *testing.T) {
	a := newApp(t)
	_, admin := a.account("admin", true)
	_, c := a.account("raka", false)
	v := a.suara(c, "Raka")
	// Menulis ID suara orang lain di naskah sendiri tidak membuatnya bisa dipakai.
	narasi := map[string]any{"body": "Halo.", "speed": 1, "voice": v.ID}
	x := a.script(admin, "POST", "", narasi)
	if k := code(a.do(admin, "POST", "/api/scripts/"+x.ID+"/generate", pilih(x.Segments[0].ID), 409)); k != "suara_dicabut" {
		t.Error(k)
	}
	a.used(admin, 0)
	y := a.script(c, "POST", "", narasi)
	a.do(c, "POST", "/api/scripts/"+y.ID+"/generate", pilih(y.Segments[0].ID), 200)
	if j, err := a.s.Claim(); err != nil || j.Sample != filepath.Join(a.dir, "voices", v.ID+".wav") {
		t.Errorf("%+v %v", j, err)
	}
}
