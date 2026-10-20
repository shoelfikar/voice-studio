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

// folder memetakan folder berkas ke tabel pemilik ID-nya. Nama berkas selalu <id>.wav.
var folder = map[string]string{"voices": "voices", "takes": "takes", "uploads": "transcript_parts"}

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
	switch v {
	case 0:
		if _, err := tx.Exec(schema + "PRAGMA user_version = 2;"); err != nil {
			return fmt.Errorf("skema: %w", err)
		}
	case 1:
		if _, err := tx.Exec(`ALTER TABLE takes ADD COLUMN quota_day TEXT NOT NULL DEFAULT '';
			ALTER TABLE transcript_parts ADD COLUMN quota_day TEXT NOT NULL DEFAULT '';
			CREATE INDEX takes_status ON takes(status);
			PRAGMA user_version = 2;`); err != nil {
			return fmt.Errorf("migrasi ke versi 2: %w", err)
		}
	case 2:
	default:
		return fmt.Errorf("database versi %d lebih baru daripada aplikasi ini", v)
	}
	return tx.Commit()
}

// cleanFiles menghapus berkas tanpa baris database, misalnya bila server mati
// di antara penghapusan akun dan penghapusan berkasnya.
func (s *Store) cleanFiles() error {
	for dir, table := range folder {
		entries, err := os.ReadDir(filepath.Join(s.dir, dir))
		if err != nil {
			return err
		}
		for _, e := range entries {
			var ok bool
			id := strings.TrimSuffix(e.Name(), ".wav")
			if err := s.db.QueryRow("SELECT EXISTS (SELECT 1 FROM "+table+" WHERE id = ?)", id).Scan(&ok); err != nil {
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
