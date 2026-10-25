package store

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"studio-suara/internal/script"
)

func save(t *testing.T, s *Store, user int64, id, body string) Script {
	t.Helper()
	x, err := s.SaveScript(user, id, script.Doc{Body: body}, 1)
	if err != nil {
		t.Fatal(err)
	}
	return x
}

func statuses(x Script) (out []string) {
	for _, g := range x.Segments {
		out = append(out, g.Status)
	}
	return out
}

// buat mengerjakan semua bagian yang belum selesai dan mengembalikan jumlah request-nya.
func buat(t *testing.T, s *Store, user int64, x Script) int {
	t.Helper()
	var ids []string
	for _, g := range x.Segments {
		if g.Status != "selesai" {
			ids = append(ids, g.ID)
		}
	}
	if err := s.Enqueue(user, x.ID, ids); err != nil {
		t.Fatal(err)
	}
	for range ids {
		if err := s.Finish(claim(t, s).ID, []byte("wav"), 44100, time.Second, nil); err != nil {
			t.Fatal(err)
		}
	}
	return len(ids)
}

func TestSuntingNaskah(t *testing.T) {
	s := open(t, t.TempDir())
	user, _ := naskah(t, s, "raka", 100, 0)
	var ps []string
	for i := range 5 {
		ps = append(ps, fmt.Sprintf("Paragraf %d. ", i)+strings.TrimSpace(strings.Repeat("isi panjang ", 50)))
	}
	body := func(p ...string) string { return strings.Join(p, "\n\n") }
	x, err := s.CreateScript(user, script.Doc{Body: body(ps...)}, 1)
	if err != nil {
		t.Fatal(err)
	}
	if got := statuses(x); !reflect.DeepEqual(got, []string{"belum", "belum", "belum", "belum", "belum"}) || !strings.HasPrefix(x.Title, "Paragraf 0. isi") {
		t.Fatalf("%v %q", got, x.Title)
	}
	awal := x.Segments
	buat(t, s, user, x)

	check := func(name string, x Script, want ...string) {
		t.Helper()
		if got := statuses(x); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %v, ingin %v", name, got, want)
		}
	}
	const ok = "selesai"
	x = save(t, s, user, x.ID, body(ps[0], ps[1]+" Tambahan.", ps[2], ps[3], ps[4]))
	check("sunting satu bagian", x, ok, "berubah", ok, ok, ok)
	if x.Segments[1].ID != awal[1].ID || x.Segments[1].Audio == "" {
		t.Error("bagian yang disunting kehilangan versi lamanya")
	}
	check("kembalikan teks", save(t, s, user, x.ID, body(ps...)), ok, ok, ok, ok, ok)
	check("sisip bagian", save(t, s, user, x.ID, body(ps[0], "Bagian baru.", ps[1], ps[2], ps[3], ps[4])), ok, "belum", ok, ok, ok, ok)
	check("potong", save(t, s, user, x.ID, body(ps[0], ps[3], ps[4])), ok, ok, ok)
	check("kosongkan", save(t, s, user, x.ID, ""))
	x = save(t, s, user, x.ID, body(ps[4], ps[0], ps[1], ps[2], ps[3]))
	check("tempel di urutan lain", x, ok, ok, ok, ok, ok)
	used(t, s, user, 5)

	// Gagal membuat ulang teks baru, lalu teksnya dikembalikan: audio lama tetap berlaku.
	x = save(t, s, user, x.ID, body(ps[4]+" Ubah.", ps[0]))
	if err := s.Enqueue(user, x.ID, []string{x.Segments[0].ID}); err != nil {
		t.Fatal(err)
	}
	check("sedang dibuat", save(t, s, user, x.ID, body(ps[4]+" Ubah.", ps[0])), "antre", ok)
	if err := s.Fail(claim(t, s).ID, FailedService, false); err != nil {
		t.Fatal(err)
	}
	x = save(t, s, user, x.ID, body(ps[4]+" Ubah.", ps[0]))
	check("gagal", x, "gagal", ok)
	if x.Segments[0].Error != FailedService {
		t.Errorf("alasan %q", x.Segments[0].Error)
	}
	check("kembalikan setelah gagal", save(t, s, user, x.ID, body(ps[4], ps[0])), ok, ok)

	// Coba lagi memakai teks terbaru, bukan teks saat gagal.
	x = save(t, s, user, x.ID, body(ps[4]+" Ubah lagi.", ps[0]))
	if n := buat(t, s, user, x); n != 1 {
		t.Errorf("%d request, ingin 1", n)
	}
	check("coba lagi", save(t, s, user, x.ID, x.Body), ok, ok)
}

func TestHapusNaskah(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	raka, _ := naskah(t, s, "raka", 100, 0)
	sinta, _ := naskah(t, s, "sinta", 100, 1)
	x, err := s.CreateScript(raka, script.Doc{Body: strings.Repeat("Halo dunia. ", 180)}, 1) // 3 bagian
	if err != nil || len(x.Segments) != 3 {
		t.Fatalf("%d bagian, %v", len(x.Segments), err)
	}
	if err := s.Enqueue(raka, x.ID, []string{x.Segments[0].ID, x.Segments[1].ID, x.Segments[2].ID}); err != nil {
		t.Fatal(err)
	}
	if err := s.Enqueue(sinta, "sinta", []string{"sinta-0"}); err != nil {
		t.Fatal(err)
	}
	if err := s.Finish(claim(t, s).ID, []byte("wav"), 44100, 0, nil); err != nil {
		t.Fatal(err)
	}
	jalan := claim(t, s)
	if err := s.DeleteScript(sinta, x.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("milik orang lain: %v", err)
	}
	used(t, s, raka, 3)
	if err := s.DeleteScript(raka, x.ID); err != nil {
		t.Fatal(err)
	}
	used(t, s, raka, 2) // satu selesai, satu sudah dikirim, satu masih antre dan dikembalikan
	used(t, s, sinta, 1)
	count(t, s, "antre", 1)
	if err := s.Finish(jalan.ID, []byte("wav"), 44100, 0, nil); err == nil {
		t.Error("audio untuk naskah terhapus tersimpan")
	}
	if e, err := os.ReadDir(filepath.Join(dir, "takes")); err != nil || len(e) != 0 {
		t.Errorf("berkas tersisa: %v %v", e, err)
	}
}

func TestBagianSalahDitolak(t *testing.T) {
	s := open(t, t.TempDir())
	user, _ := naskah(t, s, "raka", 100, 0)
	x, err := s.CreateScript(user, script.Doc{Body: "Halo <slow>dunia"}, 1)
	if err != nil || len(x.Problems) != 1 || x.Problems[0].Code != script.Unclosed {
		t.Fatalf("%+v %v", x.Problems, err)
	}
	if err := s.Enqueue(user, x.ID, []string{x.Segments[0].ID}); !errors.Is(err, ErrInvalid) {
		t.Error(err)
	}
	used(t, s, user, 0)
}
