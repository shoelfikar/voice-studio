package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func open(t *testing.T, dir string) *Store {
	t.Helper()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func TestHapusAkunMenghapusBerkas(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	file := func(d, id string) string { return filepath.Join(dir, d, id+".wav") }
	ids := map[string]int64{}
	for _, n := range []string{"raka", "sinta"} {
		u, err := s.CreateUser(n, "x", false)
		if err != nil {
			t.Fatal(err)
		}
		ids[n] = u.ID
		if _, err := s.db.Exec(`
			INSERT INTO voices (id, user_id, name, duration_ms, consent_text, consent_at, created_at) VALUES ('v-'||?1, ?2, 'a', 1, '', '', '');
			INSERT INTO scripts (id, user_id, title, mode, body, updated_at) VALUES ('s-'||?1, ?2, '', 'narasi', '', '');
			INSERT INTO segments (id, script_id, position, text) VALUES ('g-'||?1, 's-'||?1, 0, '');
			INSERT INTO takes (id, segment_id, text, voice_name, speed, status, created_at) VALUES ('t-'||?1, 'g-'||?1, '', '', 1, 'selesai', '');
			INSERT INTO transcripts (id, user_id, title, created_at) VALUES ('r-'||?1, ?2, '', '');
			INSERT INTO transcript_parts (id, transcript_id, position, status) VALUES ('p-'||?1, 'r-'||?1, 0, 'antre')`, n, u.ID); err != nil {
			t.Fatal(err)
		}
		for _, p := range []string{file("voices", "v-"+n), file("takes", "t-"+n), file("uploads", "p-"+n)} {
			if err := os.WriteFile(p, []byte("x"), 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := s.CreateSession("token", ids["raka"]); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteUser(ids["raka"]); err != nil {
		t.Fatal(err)
	}
	check := func(when string) {
		t.Helper()
		for _, p := range [][2]string{{"voices", "v-"}, {"takes", "t-"}, {"uploads", "p-"}} {
			if _, err := os.Stat(file(p[0], p[1]+"raka")); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("%s: berkas %s milik raka masih ada", when, p[0])
			}
			if _, err := os.Stat(file(p[0], p[1]+"sinta")); err != nil {
				t.Errorf("%s: berkas %s milik sinta hilang", when, p[0])
			}
		}
	}
	check("setelah hapus")
	for _, table := range []string{"sessions", "voices", "scripts", "segments", "takes", "transcripts", "transcript_parts"} {
		var n int
		s.db.QueryRow("SELECT count(*) FROM " + table).Scan(&n)
		if want := map[bool]int{true: 0, false: 1}[table == "sessions"]; n != want {
			t.Errorf("%s: %d baris, ingin %d", table, n, want)
		}
	}

	// Server mati sebelum berkas terhapus: sisa berkas dibersihkan saat start berikutnya.
	os.WriteFile(file("voices", "v-raka"), []byte("x"), 0o600)
	s.Close()
	open(t, dir)
	check("setelah start ulang")
}

func TestIzinBerkas(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	s := open(t, dir)
	if _, err := s.CreateUser("raka", "x", true); err != nil {
		t.Fatal(err)
	}
	for p, want := range map[string]os.FileMode{"": 0o700, "voices": 0o700, "app.db": 0o600, "app.db-wal": 0o600} {
		fi, err := os.Stat(filepath.Join(dir, p))
		if err != nil {
			t.Fatal(err)
		}
		if fi.Mode().Perm() != want {
			t.Errorf("%q: izin %o, ingin %o", p, fi.Mode().Perm(), want)
		}
	}
}
