package web

import (
	"net/http"
	"strings"
	"testing"

	"studio-suara/internal/fish"
	"studio-suara/internal/store"
)

const wanita, pria = "8a62f569b9e54dda88dad8560635a4ad", "248cf6d6ff744c2ba09d379de5c118ae"

// pustakaPalsu mengenal dua suara; contohnya berisi "mp3".
func pustakaPalsu(c *Config) {
	c.Fish = fish.New().WithTransport(&upstream{handler: func(w http.ResponseWriter, r *http.Request) {
		id, ok := strings.CutPrefix(r.URL.Path, "/model/")
		switch {
		case r.URL.Host == "platform.r2.fish.audio":
			w.Write([]byte("mp3"))
		case r.URL.Path == "/model":
			w.Write([]byte(`{"items":[],"has_more":false}`))
		case ok && (id == wanita || id == pria):
			w.Write([]byte(`{"_id":"` + id + `","title":"` + strings.Repeat("Suara ", 20) + `","state":"trained","visibility":"public","samples":[{"audio":"https://platform.r2.fish.audio/a.mp3"}]}`))
		default:
			w.WriteHeader(404)
		}
	}})
}

func TestHanyaAdminMengaturSuara(t *testing.T) {
	a := newApp(t, pustakaPalsu)
	_, admin := a.account("admin", true)
	_, member := a.account("sinta", false)
	tambah := `{"id":"` + wanita + `"}`
	for _, x := range [][3]string{{"GET", "/api/admin/library", ""}, {"GET", "/api/admin/library/" + wanita + "/sample", ""}, {"POST", "/api/admin/voices", tambah}, {"DELETE", "/api/admin/voices/" + wanita, ""}} {
		a.do(member, x[0], x[1], x[2], 403)
	}
	a.do(member, "GET", "/api/voices/"+wanita+"/sample", "", 404) // belum dipilih admin
	a.do(admin, "GET", "/api/admin/library?q=ibu&gender=female", "", 200)
	a.do(admin, "GET", "/api/admin/library?gender=x", "", 400)
	a.do(admin, "POST", "/api/admin/voices", `{"id":"00000000000000000000000000000000"}`, 404)
	a.do(admin, "POST", "/api/admin/voices", tambah, 200)
	a.do(admin, "POST", "/api/admin/voices", tambah, 200) // dua kali tidak menjadi dua baris
	if vs, _ := a.s.LibraryVoices(); len(vs) != 1 || len(vs[0].Name) > 40 {
		t.Errorf("%+v", vs)
	}
	if b := a.do(member, "GET", "/api/voices/"+wanita+"/sample", "", 200).Body.String(); b != "mp3" {
		t.Error(b)
	}
	a.do(admin, "DELETE", "/api/admin/voices/"+wanita, "", 200)
	a.do(admin, "DELETE", "/api/admin/voices/"+wanita, "", 404)
}

func TestSuaraNaskah(t *testing.T) {
	a := newApp(t, pustakaPalsu)
	_, c := a.account("raka", false)
	for _, v := range []store.LibraryVoice{{ID: wanita, Name: "Wanita"}, {ID: pria, Name: "Pria"}} {
		if err := a.s.AddLibraryVoice(v); err != nil {
			t.Fatal(err)
		}
	}
	narasi := func(v string) map[string]any { return map[string]any{"body": "Halo.", "speed": 1, "voice": v} }
	status := func(x store.Script, want ...string) {
		t.Helper()
		for i, g := range x.Segments {
			if g.Status != want[i] || g.Ready != (want[i] == "selesai") {
				t.Errorf("bagian %d: %s ready=%v, ingin %s", i+1, g.Status, g.Ready, want[i])
			}
		}
	}

	x := a.script(c, "POST", "", narasi(""))
	x = a.buat(c, x, 44100, 0)
	status(x, "selesai")
	x = a.script(c, "PUT", "/"+x.ID, narasi(wanita))
	status(x, "berubah")
	status(a.script(c, "PUT", "/"+x.ID, narasi("")), "selesai") // kembali ke suara semula tidak memakai request baru
	x = a.script(c, "PUT", "/"+x.ID, narasi(wanita))
	a.do(c, "POST", "/api/scripts/"+x.ID+"/generate", pilih(x.Segments[0].ID), 200)
	if j, err := a.s.Claim(); err != nil || j.Voice != wanita {
		t.Fatalf("%+v %v", j, err)
	} else if err := a.s.Fail(j.ID, store.FailedVoice, false); err != nil {
		t.Fatal(err)
	}
	a.used(c, 1)
	status(a.script(c, "GET", "/"+x.ID, nil), "gagal")
	status(a.script(c, "PUT", "/"+x.ID, narasi(pria)), "berubah") // kegagalan suara lama tidak berlaku untuk suara baru
	x = a.script(c, "PUT", "/"+x.ID, narasi(wanita))
	x = a.buat(c, x, 44100, 0)
	status(x, "selesai")
	if ts, _ := a.s.Takes(1, x.Segments[0].ID); len(ts) != 2 || ts[0].VoiceName != "Suara bawaan" || ts[1].VoiceName != "Wanita" {
		t.Errorf("%+v", ts)
	}

	// Mengganti suara satu pembicara hanya mengubah gilirannya, walau kalimatnya sama.
	d := duaOrang("Ya.", "Ya.")
	d.Dialog.Speakers[0].Voice = wanita
	y := a.script(c, "POST", "", d)
	y = a.buat(c, y, 44100, 0, 1)
	status(y, "selesai", "selesai")
	first := y.Segments[0].ID
	d.Dialog.Speakers[1].Voice = pria
	y = a.script(c, "PUT", "/"+y.ID, d)
	status(y, "selesai", "berubah")
	d.Dialog.Turns[0], d.Dialog.Turns[1] = d.Dialog.Turns[1], d.Dialog.Turns[0]
	if y = a.script(c, "PUT", "/"+y.ID, d); y.Segments[1].ID != first {
		t.Error("audio tertukar antar-pembicara")
	}
	status(y, "berubah", "selesai")

	// Suara yang dicabut tidak bisa dipakai lagi, tetapi naskah dan audionya tetap ada.
	if err := a.s.DeleteLibraryVoice(wanita); err != nil {
		t.Fatal(err)
	}
	x = a.script(c, "PUT", "/"+x.ID, narasi(wanita))
	status(x, "selesai")
	if w := a.do(c, "POST", "/api/scripts/"+x.ID+"/generate", pilih(x.Segments[0].ID), 409); code(w) != "suara_dicabut" {
		t.Error(w.Body)
	}
	a.used(c, 4)
	a.do(c, "PUT", "/api/scripts/"+x.ID, `{"body":"a","speed":1,"voice":"`+strings.Repeat("x", 65)+`"}`, 400)
}
