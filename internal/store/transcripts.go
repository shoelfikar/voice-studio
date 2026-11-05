package store

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type TranscriptInfo struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	CreatedAt string `json:"created_at"`
	Parts     int    `json:"part_count"`
	Done      int    `json:"done_count"`
	Active    int    `json:"active"` // antre atau sedang dikerjakan
}

type Transcript struct {
	ID        string           `json:"id"`
	Title     string           `json:"title"`
	Language  string           `json:"language"`
	CreatedAt string           `json:"created_at"`
	Text      string           `json:"text"` // hasil suntingan, atau gabungan potongan yang sudah selesai
	Parts     []TranscriptPart `json:"parts"`
}

type TranscriptPart struct {
	ID         string `json:"id"`
	Status     string `json:"status"`
	Error      string `json:"error"` // kode alasan gagal atau tertahan; kosong bila kuotanya sudah direset
	Text       string `json:"text"`
	StartMS    int64  `json:"start_ms"`
	DurationMS int64  `json:"duration_ms"`
}

// Upload adalah satu potongan rekaman yang sudah ada di disk, tetapi belum punya baris database.
type Upload struct {
	ID       string
	Duration time.Duration
}

const uploading = ".tmp" // akhiran berkas yang belum selesai diterima

func (s *Store) uploadPath(id string) string { return filepath.Join(s.dir, "uploads", id+".wav") }

// SaveUpload menulis potongan ke disk. Potongan yang tidak jadi dipakai dibuang dengan DropUploads.
func (s *Store) SaveUpload(r io.Reader) (id string, err error) {
	id = rand.Text()
	path := s.uploadPath(id)
	f, err := os.OpenFile(path+uploading, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	_, err = io.Copy(f, r)
	if err = errors.Join(err, f.Close()); err != nil {
		return "", errors.Join(err, removeAll([]string{path + uploading}))
	}
	return id, nil
}

func (s *Store) DropUploads(uploads []Upload) error {
	var paths []string
	for _, u := range uploads {
		paths = append(paths, s.uploadPath(u.ID), s.uploadPath(u.ID)+uploading)
	}
	return removeAll(paths)
}

// CreateTranscript menyimpan semua potongan, lalu memesan jatah dan mengantrekan yang pertama
// sebanyak queued. Sisanya ditahan sampai dilanjutkan, supaya rekaman tidak hilang saat jatah
// kurang. Potongannya menjadi milik store, juga saat gagal.
func (s *Store) CreateTranscript(userID int64, title, language string, uploads []Upload, queued int) (out Transcript, err error) {
	defer func() {
		if err != nil {
			err = errors.Join(err, s.DropUploads(uploads))
		}
	}()
	for _, u := range uploads {
		if err := os.Rename(s.uploadPath(u.ID)+uploading, s.uploadPath(u.ID)); err != nil {
			return out, err
		}
	}
	err = s.tx(func(tx *sql.Tx) error {
		id, now := rand.Text(), stamp(time.Now())
		if _, err := tx.Exec("INSERT INTO transcripts (id, user_id, title, language, created_at) VALUES (?, ?, ?, ?, ?)", id, userID, title, language, now); err != nil {
			return err
		}
		var start time.Duration
		for i, u := range uploads {
			status, code, day := "antre", "", today()
			if i >= queued {
				status, code, day = "tertahan", HeldUser, ""
			}
			if _, err := tx.Exec(`INSERT INTO transcript_parts (id, transcript_id, position, status, error, quota_day, queued_at, start_ms, duration_ms)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, u.ID, id, i, status, code, day, now, start.Milliseconds(), u.Duration.Milliseconds()); err != nil {
				return err
			}
			start += u.Duration
		}
		if err := reserve(tx, userID, queued); err != nil {
			return err
		}
		out, err = loadTranscript(tx, userID, id)
		return err
	})
	return out, err
}

func (s *Store) Transcripts(userID int64) ([]TranscriptInfo, error) {
	rows, err := s.db.Query(`SELECT t.id, t.title, t.created_at, count(p.id), COALESCE(sum(p.status = 'selesai'), 0),
			COALESCE(sum(p.status IN ('antre', 'dibuat')), 0)
		FROM transcripts t LEFT JOIN transcript_parts p ON p.transcript_id = t.id
		WHERE t.user_id = ? GROUP BY t.id ORDER BY t.created_at DESC, t.rowid DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TranscriptInfo{}
	for rows.Next() {
		var i TranscriptInfo
		if err := rows.Scan(&i.ID, &i.Title, &i.CreatedAt, &i.Parts, &i.Done, &i.Active); err != nil {
			return nil, err
		}
		out = append(out, i)
	}
	return out, rows.Err()
}

func (s *Store) Transcript(userID int64, id string) (out Transcript, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		out, err = loadTranscript(tx, userID, id)
		return err
	})
	return out, err
}

func loadTranscript(tx *sql.Tx, userID int64, id string) (Transcript, error) {
	out := Transcript{Parts: []TranscriptPart{}}
	var edited sql.NullString
	err := tx.QueryRow("SELECT id, title, language, created_at, edited_text FROM transcripts WHERE id = ? AND user_id = ?", id, userID).
		Scan(&out.ID, &out.Title, &out.Language, &out.CreatedAt, &edited)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	rows, err := tx.Query("SELECT id, status, error, text, start_ms, duration_ms, queued_at FROM transcript_parts WHERE transcript_id = ? ORDER BY position", id)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	var texts []string
	for rows.Next() {
		var p TranscriptPart
		var at string
		if err := rows.Scan(&p.ID, &p.Status, &p.Error, &p.Text, &p.StartMS, &p.DurationMS, &at); err != nil {
			return out, err
		}
		if (p.Error == HeldUser || p.Error == HeldAccount) && at < today() {
			p.Error = "" // kuotanya sudah direset, jadi tinggal dilanjutkan
		}
		if p.Text != "" {
			texts = append(texts, p.Text)
		}
		out.Parts = append(out.Parts, p)
	}
	out.Text = strings.Join(texts, " ")
	if edited.Valid {
		out.Text = edited.String
	}
	return out, rows.Err()
}

// RetryParts memesan jatah lalu mengantrekan lagi potongan yang gagal atau tertahan, atau tidak sama sekali.
func (s *Store) RetryParts(userID int64, id string, partIDs []string) (out Transcript, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		for _, p := range partIDs {
			err := oneRow(tx.Exec(`UPDATE transcript_parts SET status = 'antre', error = '', quota_day = ?, queued_at = ?
				WHERE id = ? AND status IN ('gagal', 'tertahan') AND transcript_id = (SELECT id FROM transcripts WHERE id = ? AND user_id = ?)`,
				today(), stamp(time.Now()), p, id, userID))
			if errors.Is(err, ErrNotFound) {
				return ErrStale
			}
			if err != nil {
				return err
			}
		}
		if err := reserve(tx, userID, len(partIDs)); err != nil {
			return err
		}
		out, err = loadTranscript(tx, userID, id)
		return err
	})
	return out, err
}

// EditTranscript menyimpan suntingan. Selama ada potongan yang belum selesai jawabannya ErrStale,
// karena teks potongan itu tidak akan ikut masuk ke hasil suntingan.
func (s *Store) EditTranscript(userID int64, id, text string) (out Transcript, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		if out, err = loadTranscript(tx, userID, id); err != nil {
			return err
		}
		for _, p := range out.Parts {
			if p.Status != "selesai" {
				return ErrStale
			}
		}
		out.Text = text
		_, err := tx.Exec("UPDATE transcripts SET edited_text = ? WHERE id = ?", text, id)
		return err
	})
	return out, err
}

// FinishPart menyimpan teks potongan, lalu menghapus rekamannya.
func (s *Store) FinishPart(id, text string) error {
	err := oneRow(s.db.Exec("UPDATE transcript_parts SET status = 'selesai', text = ? WHERE id = ?", text, id))
	return errors.Join(err, removeAll([]string{s.uploadPath(id)}))
}

// DeleteTranscript menghapus transkrip beserta rekaman yang tersisa, dan mengembalikan jatah potongan yang masih antre.
func (s *Store) DeleteTranscript(userID int64, id string) error {
	var left []Upload
	err := s.tx(func(tx *sql.Tx) error {
		t, err := loadTranscript(tx, userID, id)
		if err != nil {
			return err
		}
		for _, p := range t.Parts {
			left = append(left, Upload{ID: p.ID})
		}
		if err := parts.release(tx, "t.status = 'antre' AND t.transcript_id = ?", id); err != nil {
			return err
		}
		return oneRow(tx.Exec("DELETE FROM transcripts WHERE id = ? AND user_id = ?", id, userID))
	})
	if err != nil {
		return err
	}
	return s.DropUploads(left)
}
