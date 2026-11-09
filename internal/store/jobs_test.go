package store

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// naskah membuat akun dengan jatah limit dan satu naskah berisi n bagian bernama <nama>-0, <nama>-1, …
func naskah(t *testing.T, s *Store, name string, limit, n int) (user int64, ids []string) {
	t.Helper()
	u, err := s.CreateUser(name, "x", false)
	if err == nil {
		err = s.SetDailyLimit(u.ID, limit)
	}
	if err == nil {
		_, err = s.db.Exec("INSERT INTO scripts (id, user_id, title, mode, body, updated_at) VALUES (?, ?, '', 'narasi', '\"\"', '')", name, u.ID)
	}
	for i := range n {
		id := fmt.Sprintf("%s-%d", name, i)
		ids = append(ids, id)
		if err == nil {
			_, err = s.db.Exec("INSERT INTO segments (id, script_id, position, text) VALUES (?, ?, ?, 'Halo '||?)", id, name, i, i)
		}
	}
	if err != nil {
		t.Fatal(err)
	}
	return u.ID, ids
}

func used(t *testing.T, s *Store, user int64, want int) {
	t.Helper()
	if u, err := s.UserByID(user); err != nil || u.Used != want {
		t.Errorf("terpakai %d, ingin %d (%v)", u.Used, want, err)
	}
}

func count(t *testing.T, s *Store, status string, want int) {
	t.Helper()
	var n int
	if err := s.db.QueryRow("SELECT count(*) FROM takes WHERE status = ?", status).Scan(&n); err != nil || n != want {
		t.Errorf("%s: %d, ingin %d (%v)", status, n, want, err)
	}
}

func claim(t *testing.T, s *Store) Job {
	t.Helper()
	j, err := s.Claim()
	if err != nil {
		t.Fatal(err)
	}
	return j
}

func TestKuotaSerentak(t *testing.T) {
	s := open(t, t.TempDir())
	user, ids := naskah(t, s, "raka", 50, 200)
	var ok, full atomic.Int32
	var wg sync.WaitGroup
	for _, id := range ids {
		wg.Go(func() {
			switch err := s.Enqueue(user, "raka", []string{id}); {
			case err == nil:
				ok.Add(1)
			case errors.Is(err, ErrQuota):
				full.Add(1)
			default:
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if ok.Load() != 50 || full.Load() != 150 {
		t.Errorf("diterima %d, ditolak %d; ingin 50 dan 150", ok.Load(), full.Load())
	}
	used(t, s, user, 50)
	count(t, s, "antre", 50)
}

func TestPesanSemuaAtauTidak(t *testing.T) {
	s := open(t, t.TempDir())
	raka, ids := naskah(t, s, "raka", 5, 6)
	sinta, _ := naskah(t, s, "sinta", 5, 1)
	for _, x := range []struct {
		user int64
		ids  []string
		want error
	}{{raka, ids, ErrQuota}, {sinta, ids[:1], ErrStale}, {raka, []string{ids[0], "sinta-0"}, ErrStale}, {raka, []string{ids[0], ids[0]}, ErrStale}} {
		if err := s.Enqueue(x.user, "raka", x.ids); !errors.Is(err, x.want) {
			t.Errorf("%v: %v, ingin %v", x.ids, err, x.want)
		}
	}
	used(t, s, raka, 0)
	count(t, s, "antre", 0)
	if err := s.Enqueue(raka, "raka", ids[:5]); err != nil {
		t.Fatal(err)
	}
	used(t, s, raka, 5)
}

func TestGagalMengembalikanJatah(t *testing.T) {
	s := open(t, t.TempDir())
	user, ids := naskah(t, s, "raka", 5, 2)
	if err := s.Enqueue(user, "raka", ids); err != nil {
		t.Fatal(err)
	}
	a, b := claim(t, s), claim(t, s)
	if a.Text != "Halo 0" || b.Text != "Halo 1" {
		t.Errorf("urutan salah: %q, %q", a.Text, b.Text)
	}
	for range 2 { // yang kedua tidak mengembalikan apa-apa lagi
		if err := s.Fail(a, FailedService, false); err != nil {
			t.Fatal(err)
		}
		used(t, s, user, 1)
	}
	if err := s.Fail(b, FailedNoAnswer, true); err != nil {
		t.Fatal(err)
	}
	used(t, s, user, 1)
	count(t, s, "gagal", 2)
}

func TestLanjutkanHanyaSisa(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	user, ids := naskah(t, s, "raka", 5, 4)
	lain, idLain := naskah(t, s, "sinta", 5, 1)
	if err := errors.Join(s.Enqueue(user, "raka", ids), s.Enqueue(lain, "sinta", idLain)); err != nil {
		t.Fatal(err)
	}
	done, failed, held := claim(t, s), claim(t, s), claim(t, s)
	if err := errors.Join(
		s.Finish(done.ID, []byte("wav"), 44100, time.Second, []string{"a"}),
		s.Fail(failed, FailedService, false),
		s.Hold(held, HeldAccount), // juga menahan bagian ke-4 dan milik sinta
	); err != nil {
		t.Fatal(err)
	}
	count(t, s, "tertahan", 3)
	used(t, s, user, 1)
	used(t, s, lain, 0)

	sisa := func() (ids []string) {
		t.Helper()
		x, err := s.Script(user, "raka")
		if err != nil {
			t.Fatal(err)
		}
		for _, g := range x.Segments {
			if g.Status != "selesai" {
				ids = append(ids, g.ID)
			}
		}
		return ids
	}
	if err := s.SetDailyLimit(user, 3); err != nil {
		t.Fatal(err)
	}
	if err := s.Enqueue(user, "raka", sisa()); !errors.Is(err, ErrQuota) { // butuh 3, sisa 2
		t.Errorf("jatah kurang: %v", err)
	}
	count(t, s, "antre", 0)
	if err := s.SetDailyLimit(user, 4); err != nil {
		t.Fatal(err)
	}
	if x := sisa(); len(x) != 3 {
		t.Errorf("sisa %v", x)
	}
	if err := s.Enqueue(user, "raka", sisa()); err != nil {
		t.Fatal(err)
	}
	used(t, s, user, 4)
	count(t, s, "selesai", 1)
	count(t, s, "antre", 3) // versi yang gagal dan tertahan dipakai lagi
	count(t, s, "gagal", 0)
	count(t, s, "tertahan", 1)
	var selected string
	s.db.QueryRow("SELECT selected_take_id FROM segments WHERE id = 'raka-0'").Scan(&selected)
	if b, err := os.ReadFile(filepath.Join(dir, "takes", selected+".wav")); selected != done.ID || string(b) != "wav" {
		t.Errorf("versi terpilih %q, berkas %q (%v)", selected, b, err)
	}
	for range 3 {
		if err := s.Finish(claim(t, s).ID, nil, 1, 0, nil); err != nil {
			t.Fatal(err)
		}
	}
	if x := sisa(); len(x) != 0 {
		t.Errorf("semua sudah jadi, tetapi sisanya %v", x)
	}
}

func TestRestartTidakMengulang(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	user, ids := naskah(t, s, "raka", 5, 2)
	if err := s.Enqueue(user, "raka", ids); err != nil {
		t.Fatal(err)
	}
	first := claim(t, s)
	s.Close()
	s = open(t, dir)
	count(t, s, "dibuat", 1) // membuka database saja, seperti admin create, tidak mengganggu server
	if err := s.Recover(); err != nil {
		t.Fatal(err)
	}
	count(t, s, "gagal", 1)
	if j := claim(t, s); j.ID == first.ID {
		t.Error("request yang terputus dikirim lagi")
	}
	if _, err := s.Claim(); !errors.Is(err, ErrNotFound) {
		t.Errorf("antrean seharusnya kosong: %v", err)
	}
	used(t, s, user, 2)
}

func TestJatahPindahHari(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := open(t, t.TempDir())
		user, ids := naskah(t, s, "raka", 3, 4)
		if err := s.Enqueue(user, "raka", ids[:3]); err != nil {
			t.Fatal(err)
		}
		time.Sleep(24 * time.Hour)
		used(t, s, user, 0)
		if err := s.Enqueue(user, "raka", ids[3:]); err != nil {
			t.Fatal(err)
		}
		claim(t, s)
		j := claim(t, s)
		if _, err := s.Claim(); !errors.Is(err, ErrNotFound) { // jatah hari ini tinggal untuk bagian ke-4
			var code string
			s.db.QueryRow("SELECT error FROM takes WHERE status = 'tertahan'").Scan(&code)
			if code != HeldUser {
				t.Errorf("alasan %q, %v", code, err)
			}
		}
		count(t, s, "tertahan", 1)
		used(t, s, user, 3)
		if err := s.Fail(j, FailedService, false); err != nil {
			t.Fatal(err)
		}
		used(t, s, user, 2)

		// Alasan "kuota habis" hanya berlaku sampai kuotanya direset.
		if err := s.Hold(j, HeldAccount); err != nil {
			t.Fatal(err)
		}
		alasan := func() string {
			x, err := s.Script(user, "raka")
			if err != nil {
				t.Fatal(err)
			}
			return x.Segments[1].Status + "/" + x.Segments[1].Error
		}
		if err := s.Enqueue(user, "raka", ids[1:2]); err != nil {
			t.Fatal(err)
		}
		if err := s.Hold(claim(t, s), HeldAccount); err != nil {
			t.Fatal(err)
		}
		if a := alasan(); a != "tertahan/kuota_akun" {
			t.Error(a)
		}
		time.Sleep(24 * time.Hour)
		if a := alasan(); a != "tertahan/" {
			t.Error(a)
		}
	})
}

func TestHapusSaatDibuat(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	user, ids := naskah(t, s, "raka", 5, 1)
	if err := s.Enqueue(user, "raka", ids); err != nil {
		t.Fatal(err)
	}
	j := claim(t, s)
	if err := s.DeleteUser(user); err != nil {
		t.Fatal(err)
	}
	if err := s.Finish(j.ID, []byte("wav"), 1, 0, nil); !errors.Is(err, ErrNotFound) {
		t.Error(err)
	}
	if e, _ := os.ReadDir(filepath.Join(dir, "takes")); len(e) != 0 {
		t.Errorf("audio milik akun terhapus masih ada: %v", e)
	}
}

func TestMigrasiVersi1(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	user, ids := naskah(t, s, "raka", 5, 1)
	if _, err := s.db.Exec(`DROP INDEX takes_segment; DROP INDEX segments_script; DROP INDEX takes_status; ALTER TABLE takes DROP COLUMN quota_day; ALTER TABLE transcript_parts DROP COLUMN quota_day;
		DROP TABLE library_voices; ALTER TABLE scripts DROP COLUMN voice; ALTER TABLE segments DROP COLUMN voice;
		ALTER TABLE segments ADD COLUMN voice_id TEXT REFERENCES voices(id) ON DELETE SET NULL; PRAGMA user_version = 1`); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s = open(t, dir)
	if err := s.Enqueue(user, "raka", ids); err != nil {
		t.Fatal(err)
	}
	used(t, s, user, 1)
	var got, want string
	const columns = "SELECT group_concat(name || type || \"notnull\" || COALESCE(dflt_value, '')) FROM pragma_table_info('transcript_parts')"
	if err := errors.Join(s.db.QueryRow(columns).Scan(&got), open(t, t.TempDir()).db.QueryRow(columns).Scan(&want)); err != nil || got != want {
		t.Errorf("kolom hasil migrasi:\n%s\ningin\n%s (%v)", got, want, err)
	}
}
