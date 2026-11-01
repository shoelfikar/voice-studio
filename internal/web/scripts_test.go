package web

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"studio-suara/internal/audio"
	"studio-suara/internal/script"
	"studio-suara/internal/store"
)

// script mengirim request naskah dan membaca jawabannya.
func (a *app) script(c *http.Cookie, method, path string, in any) (out store.Script) {
	a.t.Helper()
	b, _ := json.Marshal(in)
	if err := json.Unmarshal(a.do(c, method, "/api/scripts"+path, string(b), 200).Body.Bytes(), &out); err != nil {
		a.t.Fatal(err)
	}
	return out
}

type isi struct {
	Body  string  `json:"body"`
	Speed float64 `json:"speed"`
}

func (a *app) used(c *http.Cookie, want int) {
	a.t.Helper()
	var u store.User
	json.Unmarshal(a.do(c, "GET", "/api/me", "", 200).Body.Bytes(), &u)
	if u.Used != want {
		a.t.Errorf("terpakai %d, ingin %d", u.Used, want)
	}
}

func pilih(ids ...string) string {
	b, _ := json.Marshal(map[string][]string{"segment_ids": ids})
	return string(b)
}

func TestValidasiTidakMemakaiKuota(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	x := a.script(c, "POST", "", isi{"<slow>Halo", 1})
	for _, body := range []string{"<slow>Halo", "Halo <|x|> dunia", "[tertawa]"} {
		x = a.script(c, "PUT", "/"+x.ID, isi{body, 1})
		if len(x.Problems) == 0 {
			t.Errorf("%q diterima", body)
		}
		if k := code(a.do(c, "POST", "/api/scripts/"+x.ID+"/generate", pilih(x.Segments[0].ID), 400)); k != "naskah_salah" {
			t.Errorf("%q: kode %q", body, k)
		}
	}
	a.do(c, "PUT", "/api/scripts/"+x.ID, fmt.Sprintf(`{"body":%q,"speed":1}`, strings.Repeat("é", 20001)), 400)
	a.script(c, "PUT", "/"+x.ID, isi{strings.Repeat("😀 ", 10000), 1})
	a.used(c, 0)
}

func TestTolakSpeedDiLuarRentang(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	for _, v := range []string{"0.49", "2.01", "-1", "0", "null", `"1"`, "1e999"} {
		a.do(c, "POST", "/api/scripts", `{"body":"Halo","speed":`+v+`}`, 400)
	}
	for _, v := range []float64{0.5, 2} {
		if x := a.script(c, "POST", "", isi{"Halo", v}); x.Speed != v {
			t.Errorf("kecepatan %v menjadi %v", v, x.Speed)
		}
	}
}

func TestRegenerateSatuRequest(t *testing.T) {
	bangun := 0
	a := newApp(t, func(c *Config) { c.Wake = func() { bangun++ } })
	_, c := a.account("raka", false)
	x := a.script(c, "POST", "", isi{strings.Repeat("Halo dunia. ", 100), 1})
	if len(x.Segments) != 2 {
		t.Fatalf("%d bagian", len(x.Segments))
	}
	gen := "/" + x.ID + "/generate"
	finish := func() {
		t.Helper()
		j, err := a.s.Claim()
		if err == nil {
			err = a.s.Finish(j.ID, []byte("RIFF"+j.ID), 44100, time.Second, nil)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	x = a.script(c, "POST", gen, json.RawMessage(pilih(x.Segments[0].ID, x.Segments[1].ID)))
	if x.Segments[0].Status != "antre" || bangun != 1 {
		t.Errorf("status %q, antrean dibangunkan %d kali", x.Segments[0].Status, bangun)
	}
	finish()
	finish()
	x = a.script(c, "GET", "/"+x.ID, nil)
	lama := x.Segments[0].Audio
	x = a.script(c, "POST", gen, json.RawMessage(pilih(x.Segments[0].ID)))
	a.used(c, 3)
	if _, err := a.s.Claim(); err != nil {
		t.Fatal(err)
	}
	if _, err := a.s.Claim(); !errors.Is(err, store.ErrNotFound) {
		t.Error("lebih dari satu request")
	}
	if b := a.do(c, "GET", "/api/takes/"+lama+"/audio", "", 200).Body.String(); b != "RIFF"+lama {
		t.Errorf("versi lama hilang: %q", b)
	}
}

func TestJumlahBerubah409(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	x := a.script(c, "POST", "", isi{strings.Repeat("Halo dunia. ", 100), 1})
	gen := "/api/scripts/" + x.ID + "/generate"
	ids := pilih(x.Segments[0].ID, x.Segments[1].ID)
	a.script(c, "PUT", "/"+x.ID, isi{"Pendek.", 1}) // tab lain
	if k := code(a.do(c, "POST", gen, ids, 409)); k != "naskah_berubah" {
		t.Errorf("kode %q", k)
	}
	a.used(c, 0)

	x = a.script(c, "PUT", "/"+x.ID, isi{strings.Repeat("Kata lain. ", 800), 1}) // 11 bagian, jatah 10
	var all []string
	for _, g := range x.Segments {
		all = append(all, g.ID)
	}
	w := a.do(c, "POST", gen, pilih(all...), 409)
	if want := fmt.Sprintf("Butuh %d request, sisa jatahmu 10.", len(all)); code(w) != "jatah_kurang" || !strings.Contains(w.Body.String(), want) {
		t.Errorf("%s", w.Body)
	}
	a.used(c, 0)
	a.do(c, "POST", gen, pilih(all[:1]...), 200)
	a.do(c, "POST", gen, pilih(all[:1]...), 409) // tekan dua kali
	a.used(c, 1)
}

func TestNaskahPrivat(t *testing.T) {
	a := newApp(t)
	_, admin := a.account("admin", true)
	_, c := a.account("raka", false)
	x := a.script(c, "POST", "", isi{"Halo rahasia", 1})
	a.script(c, "POST", "/"+x.ID+"/generate", json.RawMessage(pilih(x.Segments[0].ID)))
	j, err := a.s.Claim()
	if err == nil {
		a.do(c, "GET", "/api/takes/"+j.ID+"/audio", "", 404) // belum selesai
		err = a.s.Finish(j.ID, []byte("RIFF"), 44100, 0, nil)
	}
	if err != nil {
		t.Fatal(err)
	}
	reqs := [][3]string{
		{"GET", "/api/scripts/" + x.ID, ""},
		{"PUT", "/api/scripts/" + x.ID, `{"body":"x","speed":1}`},
		{"DELETE", "/api/scripts/" + x.ID, ""},
		{"POST", "/api/scripts/" + x.ID + "/generate", pilih(x.Segments[0].ID)},
		{"GET", "/api/takes/" + j.ID + "/audio", ""},
		{"GET", "/api/takes/" + j.ID, ""},
		{"GET", "/api/scripts/" + x.ID + "/audio", ""},
		{"GET", "/api/segments/" + x.Segments[0].ID + "/takes", ""},
		{"PUT", "/api/segments/" + x.Segments[0].ID + "/selected-take", `{"take_id":"` + j.ID + `"}`},
	}
	for _, q := range reqs {
		a.do(admin, q[0], q[1], q[2], 404)
		a.do(nil, q[0], q[1], q[2], 401)
	}
	if b := a.do(admin, "GET", "/api/scripts", "", 200).Body.String(); b != "[]\n" {
		t.Errorf("daftar milik orang lain: %s", b)
	}
	// Bagian milik orang lain tidak bisa dititipkan lewat naskah sendiri.
	mine := a.script(admin, "POST", "", isi{"Punyaku", 1})
	a.do(admin, "POST", "/api/scripts/"+mine.ID+"/generate", pilih(x.Segments[0].ID), 409)
	a.used(admin, 0)
	a.do(admin, "PUT", "/api/segments/"+mine.Segments[0].ID+"/selected-take", `{"take_id":"`+j.ID+`"}`, 404)
	x2 := a.script(c, "POST", "", isi{"Naskah kedua", 1})
	a.do(c, "POST", "/api/scripts/"+x2.ID+"/generate", pilih(x.Segments[0].ID), 409)
	if a.script(c, "GET", "/"+x.ID, nil).Body != "Halo rahasia" {
		t.Error("naskah berubah")
	}
	a.do(c, "GET", "/api/takes/..%2f..%2fapp.db/audio", "", 404)
	a.do(c, "GET", "/api/takes/"+j.ID, "", 200)
	a.do(c, "DELETE", "/api/scripts/"+x.ID, "", 204)
	a.do(c, "GET", "/api/scripts/"+x.ID, "", 404)
	a.do(c, "GET", "/api/takes/"+j.ID+"/audio", "", 404)
}

// finish mengerjakan semua yang antre; audio ke-i berisi i+1 sampel bernilai i+1.
func (a *app) finish(rate int) (n int) {
	a.t.Helper()
	for ; ; n++ {
		j, err := a.s.Claim()
		if errors.Is(err, store.ErrNotFound) {
			return n
		}
		if err == nil {
			words := []map[string]any{{"text": j.Text, "start": 0, "end": 1}}
			err = a.s.Finish(j.ID, audio.WAV(bytes.Repeat([]byte{byte(n + 1), 0}, n+1), rate), rate, time.Second, words)
		}
		if err != nil {
			a.t.Fatal(err)
		}
	}
}

// buat mengerjakan bagian yang disebut dan mengembalikan naskah terbarunya.
func (a *app) buat(c *http.Cookie, x store.Script, rate int, parts ...int) store.Script {
	a.t.Helper()
	var ids []string
	for _, i := range parts {
		ids = append(ids, x.Segments[i].ID)
	}
	a.script(c, "POST", "/"+x.ID+"/generate", json.RawMessage(pilih(ids...)))
	if n := a.finish(rate); n != len(parts) {
		a.t.Fatalf("%d request, ingin %d", n, len(parts))
	}
	return a.script(c, "GET", "/"+x.ID, nil)
}

type dialog struct {
	Dialog script.Dialog `json:"dialog"`
	Speed  float64       `json:"speed"`
}

func duaOrang(turns ...string) dialog {
	d := script.Dialog{Speakers: []script.Speaker{{Name: "Raka"}, {Name: "Sinta"}}}
	for i, t := range turns {
		d.Turns = append(d.Turns, script.Turn{Speaker: i % 2, Text: t})
	}
	return dialog{d, 1}
}

func TestDialogSatuGiliranSatuRequest(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	x := a.script(c, "POST", "", duaOrang("Ya.", "Ya.", "[cemas] Yakin?", ""))
	if x.Mode != "dialog" || x.Title != "Ya. Ya. Yakin?" || len(x.Segments) != 3 || x.Segments[1].Speaker != "Sinta" {
		t.Fatalf("%+v", x)
	}
	x = a.buat(c, x, 44100, 0, 1, 2)
	a.used(c, 3)
	d := duaOrang("Ya.", "Ya.", "Yakin sekali?", "")
	x = a.script(c, "PUT", "/"+x.ID, d)
	if x.Segments[0].Status != "selesai" || x.Segments[1].Status != "selesai" || x.Segments[2].Status != "berubah" {
		t.Errorf("%+v", x.Segments)
	}
	if got := a.script(c, "GET", "/"+x.ID, nil); !reflect.DeepEqual(*got.Dialog, d.Dialog) {
		t.Errorf("%+v, ingin %+v", got.Dialog, d.Dialog)
	}

	giliran := func(n int) dialog { return duaOrang(strings.Split(strings.Repeat("a ", n-1)+"a", " ")...) }
	a.script(c, "POST", "", giliran(script.MaxTurns))
	luar, nama, panjang := duaOrang("a"), duaOrang("a"), duaOrang(strings.Repeat("é", 10001), strings.Repeat("é", 10000))
	luar.Dialog.Turns[0].Speaker = 2
	nama.Dialog.Speakers[1].Name = " "
	for i, d := range []dialog{giliran(script.MaxTurns + 1), duaOrang(), luar, nama, panjang} {
		b, _ := json.Marshal(d)
		if a.do(c, "PUT", "/api/scripts/"+x.ID, string(b), 400); t.Failed() {
			t.Fatalf("dialog salah %d diterima", i)
		}
	}
}

func TestUnduhDitahanTeksBerubah(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	unduh := func(x store.Script, want int) *httptest.ResponseRecorder {
		t.Helper()
		return a.do(c, "GET", "/api/scripts/"+x.ID+"/audio", "", want)
	}
	awal := duaOrang("Satu.", "Dua.", "Tiga.")
	x := a.script(c, "POST", "", awal)
	unduh(x, 409)
	x = a.buat(c, x, 44100, 0, 1)
	if w := unduh(x, 409); !strings.Contains(w.Body.String(), "bagian 3 belum jadi") {
		t.Errorf("%s", w.Body)
	}
	x = a.buat(c, x, 44100, 2)
	w := unduh(x, 200)
	if want := audio.WAV([]byte{1, 0, 2, 0, 2, 0, 1, 0}, 44100); !bytes.Equal(w.Body.Bytes(), want) || w.Header().Get("Content-Length") != strconv.Itoa(len(want)) {
		t.Errorf("% x\ningin\n% x", w.Body.Bytes(), want)
	}
	if _, p, err := mime.ParseMediaType(w.Header().Get("Content-Disposition")); err != nil || p["filename"] != "Satu. Dua. Tiga.wav" {
		t.Errorf("nama berkas %q %v", p["filename"], err)
	}

	ubah := duaOrang("Satu.", "Dua setengah.", "Tiga.")
	x = a.script(c, "PUT", "/"+x.ID, ubah)
	unduh(x, 409)
	unduh(a.script(c, "PUT", "/"+x.ID, awal), 200) // teks dikembalikan, tanpa request
	x = a.script(c, "PUT", "/"+x.ID, ubah)
	x = a.buat(c, x, 44100, 1)
	unduh(x, 200)
	ubah.Speed = 1.5
	x = a.script(c, "PUT", "/"+x.ID, ubah)
	unduh(x, 200) // beda kecepatan saja tidak menahan
	a.used(c, 4)

	// Selama versi baru dibuat, dan setelah gagal, versi lama tetap bisa diputar dan diunduh.
	a.script(c, "POST", "/"+x.ID+"/generate", json.RawMessage(pilih(x.Segments[0].ID)))
	unduh(x, 200)
	j, err := a.s.Claim()
	if err == nil {
		err = a.s.Fail(j.ID, store.FailedService, true)
	}
	if err != nil {
		t.Fatal(err)
	}
	if x = a.script(c, "GET", "/"+x.ID, nil); x.Segments[0].Status != "gagal" || !x.Segments[0].Ready {
		t.Errorf("%+v", x.Segments[0])
	}
	unduh(x, 200)
	unduh(a.script(c, "POST", "", isi{"", 1}), 409)
}

func TestTolakSampleRateBeda(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	x := a.script(c, "POST", "", duaOrang("Satu.", "Dua."))
	a.buat(c, x, 44100, 0)
	a.buat(c, x, 24000, 1)
	if w := a.do(c, "GET", "/api/scripts/"+x.ID+"/audio", "", 409); code(w) != "sample_rate_beda" || !strings.Contains(w.Body.String(), "bagian 2 berbeda") {
		t.Errorf("%s", w.Body)
	}
}

func TestVersiTerpilihDipakai(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	x := a.script(c, "POST", "", isi{"Halo dunia.", 1})
	seg := "/api/segments/" + x.Segments[0].ID
	a.do(c, "GET", seg+"/takes", "", 404)
	x = a.buat(c, x, 44100, 0)
	x = a.script(c, "PUT", "/"+x.ID, isi{"Halo bumi.", 2})
	x = a.buat(c, x, 24000, 0)
	var v []store.Take
	json.Unmarshal(a.do(c, "GET", seg+"/takes", "", 200).Body.Bytes(), &v)
	if len(v) != 2 || v[0].Text != "Halo dunia." || v[0].Speed != 1 || v[1].Speed != 2 || v[1].VoiceName != "Suara bawaan" || v[1].ID != x.Segments[0].Audio || x.Segments[0].Versions != 2 {
		t.Fatalf("%+v %+v", v, x.Segments[0])
	}
	pakai := func(id string, want int) *httptest.ResponseRecorder {
		t.Helper()
		return a.do(c, "PUT", seg+"/selected-take", `{"take_id":"`+id+`"}`, want)
	}
	json.Unmarshal(pakai(v[0].ID, 200).Body.Bytes(), &x)
	if g := x.Segments[0]; g.Audio != v[0].ID || g.Status != "berubah" || g.Ready {
		t.Errorf("%+v", g)
	}
	x = a.script(c, "PUT", "/"+x.ID, isi{"Halo dunia.", 2})
	if b := a.do(c, "GET", "/api/scripts/"+x.ID+"/audio", "", 200).Body.Bytes(); binary.LittleEndian.Uint32(b[24:]) != 44100 {
		t.Error("unduhan tidak memakai versi terpilih")
	}

	// Versi bagian lain dan versi yang belum selesai ditolak.
	y := a.buat(c, a.script(c, "POST", "", isi{"Lain.", 1}), 44100, 0)
	pakai(y.Segments[0].Audio, 404)
	a.script(c, "POST", "/"+x.ID+"/generate", json.RawMessage(pilih(x.Segments[0].ID)))
	j, err := a.s.Claim()
	if err != nil {
		t.Fatal(err)
	}
	pakai(j.ID, 404)

	var d struct {
		Words []struct{ Text string }
		Peaks []int
	}
	json.Unmarshal(a.do(c, "GET", "/api/takes/"+v[0].ID, "", 200).Body.Bytes(), &d)
	if len(d.Words) != 1 || d.Words[0].Text != "Halo dunia." || len(d.Peaks) != 200 {
		t.Errorf("%+v", d)
	}
}

func TestHapusRiwayatMenghapusAudio(t *testing.T) {
	a := newApp(t)
	_, c := a.account("raka", false)
	x := a.buat(c, a.script(c, "POST", "", isi{"Halo dunia.", 1}), 44100, 0)
	x = a.buat(c, a.script(c, "PUT", "/"+x.ID, isi{"Halo bumi.", 1}), 44100, 0)
	y := a.buat(c, a.script(c, "POST", "", duaOrang("Satu.", "Dua.")), 44100, 0, 1)
	files := a.s.AudioFiles(y)
	dir := filepath.Dir(files[0])
	if e, _ := os.ReadDir(dir); len(e) != 4 {
		t.Fatalf("%d berkas", len(e))
	}
	a.do(c, "DELETE", "/api/scripts/"+x.ID, "", 204)
	if e, _ := os.ReadDir(dir); len(e) != 2 {
		t.Errorf("%d berkas tersisa, ingin 2 milik naskah lain", len(e))
	}
	var l []store.ScriptInfo
	json.Unmarshal(a.do(c, "GET", "/api/scripts", "", 200).Body.Bytes(), &l)
	if len(l) != 1 || l[0].ID != y.ID || l[0].Mode != "dialog" {
		t.Errorf("%+v", l)
	}
}

func TestNamaBerkas(t *testing.T) {
	for in, want := range map[string]string{`../a/b: "c"?`: "ab c", "Halo é 😀.": "Halo é 😀", "a\nb…": "ab…"} {
		if got := fileName(in); got != want {
			t.Errorf("%q menjadi %q, ingin %q", in, got, want)
		}
	}
}
