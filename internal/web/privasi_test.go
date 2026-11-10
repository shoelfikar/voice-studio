package web

import (
	"encoding/json"
	"net/http"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"
)

var ruteRE = regexp.MustCompile(`mux\.HandleFunc\("([A-Z]+) (/api/[^"]*)", s\.(\w+)`)

// Daftar rute dibaca dari server.go, jadi rute baru membuat tes ini gagal sampai pemiliknya ditentukan di sini.
func TestSetiapRutePrivat(t *testing.T) {
	src, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	rute := ruteRE.FindAllStringSubmatch(string(src), -1)
	if n := strings.Count(string(src), `mux.HandleFunc("`) - 2; len(rute) != n { // selain "/api/" dan "/"
		t.Fatalf("%d rute terbaca, ingin %d", len(rute), n)
	}

	a := newApp(t, pustakaPalsu)
	_, admin := a.account("admin", true)
	_, raka := a.account("raka", false)
	_, sinta := a.account("sinta", false)
	_, awal, err := CreateUser(a.s, "baru", true)
	if err != nil {
		t.Fatal(err)
	}
	baru := a.login("baru", awal)

	const rahasia = "Kalimat rahasia raka."
	k := a.suara(raka, rahasia)
	n := a.script(raka, "POST", "", isi{rahasia, 1})
	n = a.buat(raka, n, 44100, 0)
	bagian, versi := n.Segments[0].ID, n.Segments[0].Audio
	x := a.transkrip(a.unggah(raka, 201, []string{"title=" + rahasia}, wav(time.Second)))
	j, err := a.s.Claim()
	if err == nil {
		err = a.s.FinishPart(j.ID, rahasia)
	}
	if err != nil {
		t.Fatal(err)
	}

	type milik struct{ id, body string }
	privat := map[string]milik{
		"GET /api/scripts/{id}":                {n.ID, ""},
		"PUT /api/scripts/{id}":                {n.ID, `{"body":"diubah","speed":1}`},
		"DELETE /api/scripts/{id}":             {n.ID, ""},
		"POST /api/scripts/{id}/generate":      {n.ID, pilih(bagian)},
		"GET /api/scripts/{id}/audio":          {n.ID, ""},
		"GET /api/segments/{id}/takes":         {bagian, ""},
		"PUT /api/segments/{id}/selected-take": {bagian, `{"take_id":"` + versi + `"}`},
		"GET /api/takes/{id}":                  {versi, ""},
		"GET /api/takes/{id}/audio":            {versi, ""},
		"PATCH /api/clones/{id}":               {k.ID, `{"name":"diubah"}`},
		"DELETE /api/clones/{id}":              {k.ID, ""},
		"GET /api/clones/{id}/audio":           {k.ID, ""},
		"GET /api/transcripts/{id}":            {x.ID, ""},
		"PATCH /api/transcripts/{id}":          {x.ID, `{"text":"diubah"}`},
		"DELETE /api/transcripts/{id}":         {x.ID, ""},
		"POST /api/transcripts/{id}/retry":     {x.ID, `{"part_ids":["` + x.Parts[0].ID + `"]}`},
	}
	// Rute tanpa {id} yang hanya boleh menjawab dengan data pemilik sesi.
	daftar := map[string]bool{"GET /api/me": true, "GET /api/scripts": true, "GET /api/transcripts": true, "GET /api/voices": true, "GET /api/clones": true}
	// Suara tim memang dipakai bersama; membuat data baru tidak menyentuh milik orang lain.
	bersama := map[string]bool{"GET /api/voices/{id}/sample": true, "POST /api/scripts": true, "POST /api/transcripts": true, "POST /api/clones": true}

	potret := func() (s string) {
		for _, p := range []string{"/api/scripts/" + n.ID, "/api/scripts/" + n.ID + "/audio", "/api/segments/" + bagian + "/takes", "/api/takes/" + versi, "/api/takes/" + versi + "/audio", "/api/transcripts/" + x.ID, "/api/clones", "/api/clones/" + k.ID + "/audio", "/api/scripts", "/api/transcripts", "/api/me"} {
			s += a.do(raka, "GET", p, "", 200).Body.String()
		}
		return
	}
	sebelum := potret()
	if strings.Count(sebelum, rahasia) < 5 {
		t.Fatal("data ujinya tidak memuat teks rahasia")
	}

	orang := map[string]*http.Cookie{"anggota lain": sinta, "admin": admin}
	for _, r := range rute {
		method, pola, lapis := r[1], r[2], r[3]
		nama := method + " " + pola
		if lapis == "login" || lapis == "logout" {
			continue
		}
		m := privat[nama]
		delete(privat, nama)
		alamat := strings.Replace(pola, "{id}", m.id+"0", 1)
		if m.id != "" {
			alamat = strings.Replace(pola, "{id}", m.id, 1)
		}
		a.do(nil, method, alamat, m.body, 401)
		if lapis == "session" {
			continue
		}
		if k := code(a.do(baru, method, alamat, m.body, 403)); k != "wajib_ganti_password" {
			t.Errorf("%s dengan password awal: %q", nama, k)
		}
		if admin := strings.HasPrefix(pola, "/api/admin/"); admin || lapis == "admin" {
			if !admin || lapis != "admin" {
				t.Errorf("%s memakai lapis %s", nama, lapis)
			}
			if k := code(a.do(raka, method, alamat, "{}", 403)); k != "bukan_admin" {
				t.Errorf("%s oleh anggota: %q", nama, k)
			}
			continue
		}
		for siapa, c := range orang {
			switch {
			case m.id != "":
				// Jawabannya sama dengan ID yang tidak ada, supaya keberadaan datanya tidak bocor.
				asing := a.do(c, method, alamat, m.body, 404).Body.String()
				kosong := a.do(c, method, strings.Replace(pola, "{id}", strings.Repeat("A", len(m.id)), 1), m.body, 404).Body.String()
				if asing != kosong {
					t.Errorf("%s oleh %s: %s berbeda dari %s", nama, siapa, asing, kosong)
				}
			case daftar[nama]:
				b := a.do(c, method, pola, "", 200).Body.String()
				for _, s := range []string{rahasia, n.ID, bagian, versi, x.ID, k.ID, "raka"} {
					if strings.Contains(b, s) {
						t.Errorf("%s oleh %s memuat %q", nama, siapa, s)
					}
				}
			case !bersama[nama]:
				t.Fatalf("rute %s belum ditentukan pemiliknya di tes ini", nama)
			}
		}
	}
	if len(privat) > 0 {
		b, _ := json.Marshal(privat)
		t.Errorf("rute yang sudah tidak ada: %s", b)
	}
	if potret() != sebelum {
		t.Error("data raka berubah")
	}
}
