package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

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
	x2 := a.script(c, "POST", "", isi{"Naskah kedua", 1})
	a.do(c, "POST", "/api/scripts/"+x2.ID+"/generate", pilih(x.Segments[0].ID), 409)
	if a.script(c, "GET", "/"+x.ID, nil).Body != "Halo rahasia" {
		t.Error("naskah berubah")
	}
	a.do(c, "GET", "/api/takes/..%2f..%2fapp.db/audio", "", 404)
	a.do(c, "DELETE", "/api/scripts/"+x.ID, "", 204)
	a.do(c, "GET", "/api/scripts/"+x.ID, "", 404)
	a.do(c, "GET", "/api/takes/"+j.ID+"/audio", "", 404)
}
