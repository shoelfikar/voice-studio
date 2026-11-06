// Package store menyimpan akun, sesi, dan data pengguna di SQLite dan disk.
package store

import (
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schema string

var (
	ErrNotFound = errors.New("tidak ditemukan")
	ErrTaken    = errors.New("username sudah dipakai")
)

type Store struct {
	db  *sql.DB
	dir string
}

// folder memetakan folder berkas ke baris yang masih membutuhkannya. Nama berkas selalu <id>.wav.
var folder = map[string]string{"voices": "voices WHERE", "takes": "takes WHERE", "uploads": "transcript_parts WHERE status <> 'selesai' AND"}

func Open(dir string) (*Store, error) {
	for _, d := range []string{"", "voices", "takes", "uploads"} {
		if err := os.MkdirAll(filepath.Join(dir, d), 0o700); err != nil {
			return nil, err
		}
	}
	path := filepath.Join(dir, "app.db")
	// Dibuat lebih dulu dengan 0600; SQLite memakai izin yang sama untuk berkas -wal dan -shm.
	f, err := os.OpenFile(path, os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	f.Close()
	q := url.Values{"_pragma": {"foreign_keys(1)", "journal_mode(WAL)", "busy_timeout(5000)"}, "_txlock": {"immediate"}}
	db, err := sql.Open("sqlite", (&url.URL{Scheme: "file", OmitHost: true, Path: path, RawQuery: q.Encode()}).String())
	if err != nil {
		return nil, err
	}
	// SQLite hanya punya satu penulis. Dengan satu koneksi, request mengantre adil di Go;
	// tanpa ini, banyak penulis serentak kehabisan busy_timeout. Jangan memanggil s.db selagi
	// rows atau tx masih terbuka.
	db.SetMaxOpenConns(1)
	s := &Store{db: db, dir: dir}
	if err := errors.Join(s.migrate(), s.cleanFiles()); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) migrate() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var v int
	if err := tx.QueryRow("PRAGMA user_version").Scan(&v); err != nil {
		return err
	}
	steps := []string{ // steps[i] membawa versi i+1 ke i+2
		`ALTER TABLE takes ADD COLUMN quota_day TEXT NOT NULL DEFAULT '';
		 ALTER TABLE transcript_parts ADD COLUMN quota_day TEXT NOT NULL DEFAULT '';
		 CREATE INDEX takes_status ON takes(status);`,
		`CREATE INDEX takes_segment ON takes(segment_id);
		 CREATE INDEX segments_script ON segments(script_id);`,
		`CREATE TABLE library_voices (id TEXT PRIMARY KEY, name TEXT NOT NULL, gender TEXT NOT NULL, created_at TEXT NOT NULL);
		 ALTER TABLE scripts ADD COLUMN voice TEXT NOT NULL DEFAULT '';
		 ALTER TABLE segments ADD COLUMN voice TEXT NOT NULL DEFAULT '';
		 ALTER TABLE segments DROP COLUMN voice_id;`, // belum pernah diisi
		// transcript_parts belum pernah diisi sebelum versi ini
		`DROP TABLE transcript_parts;
		 CREATE TABLE transcript_parts (
		   id TEXT PRIMARY KEY,
		   transcript_id TEXT NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
		   position INTEGER NOT NULL,
		   status TEXT NOT NULL CHECK (status IN ('antre','dibuat','selesai','gagal','tertahan')),
		   error TEXT NOT NULL DEFAULT '',
		   quota_day TEXT NOT NULL DEFAULT '',
		   queued_at TEXT NOT NULL DEFAULT '',
		   start_ms INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0,
		   text TEXT NOT NULL DEFAULT ''
		 );
		 CREATE INDEX transcript_parts_status ON transcript_parts(status);
		 CREATE INDEX transcript_parts_transcript ON transcript_parts(transcript_id);`,
	}
	latest := len(steps) + 1
	if v > latest {
		return fmt.Errorf("database versi %d lebih baru daripada aplikasi ini", v)
	}
	if v == 0 {
		steps, v = []string{schema}, 1
	}
	for _, q := range steps[v-1:] {
		if _, err := tx.Exec(q); err != nil {
			return fmt.Errorf("skema: %w", err)
		}
	}
	if _, err := tx.Exec(fmt.Sprintf("PRAGMA user_version = %d", latest)); err != nil {
		return err
	}
	return tx.Commit()
}

// cleanFiles menghapus berkas tanpa baris database, misalnya bila server mati
// di antara penghapusan akun dan penghapusan berkasnya.
func (s *Store) cleanFiles() error {
	for dir, rows := range folder {
		entries, err := os.ReadDir(filepath.Join(s.dir, dir))
		if err != nil {
			return err
		}
		for _, e := range entries {
			if strings.HasSuffix(e.Name(), uploading) {
				// `admin create` boleh berjalan selagi server menerima unggahan.
				if fi, err := e.Info(); err == nil && time.Since(fi.ModTime()) < time.Hour {
					continue
				}
			}
			var ok bool
			id := strings.TrimSuffix(e.Name(), ".wav")
			if err := s.db.QueryRow("SELECT EXISTS (SELECT 1 FROM "+rows+" id = ?)", id).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				if err := os.Remove(filepath.Join(s.dir, dir, e.Name())); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func removeAll(paths []string) error {
	var errs []error
	for _, p := range paths {
		if err := os.Remove(p); err != nil && !errors.Is(err, fs.ErrNotExist) {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// Waktu disimpan dengan lebar tetap dalam UTC supaya bisa dibandingkan sebagai teks.
func stamp(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05Z") }

func today() string { return time.Now().UTC().Format(time.DateOnly) }
