package store

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"time"
)

// Clone adalah suara tiruan milik satu pengguna. Contohnya dikirim ulang di setiap pembuatan audio.
type Clone struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Transcript string `json:"transcript"` // isi contohnya, boleh kosong
	DurationMS int64  `json:"duration_ms"`
	CreatedAt  string `json:"created_at"`
}

const cloneColumns = "id, name, transcript, duration_ms, created_at"

func (c *Clone) fields() []any {
	return []any{&c.ID, &c.Name, &c.Transcript, &c.DurationMS, &c.CreatedAt}
}

func (s *Store) clonePath(id string) string { return filepath.Join(s.dir, "voices", id+".wav") }

// CreateClone menyimpan contoh suara beserta bunyi dan waktu pernyataan izin pemiliknya.
func (s *Store) CreateClone(userID int64, name, transcript, consent string, wav []byte, length time.Duration) (Clone, error) {
	c := Clone{ID: rand.Text(), Name: name, Transcript: transcript, DurationMS: length.Milliseconds(), CreatedAt: stamp(time.Now())}
	path := s.clonePath(c.ID)
	err := os.WriteFile(path, wav, 0o600)
	if err == nil {
		_, err = s.db.Exec("INSERT INTO voices (id, user_id, name, transcript, duration_ms, consent_text, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
			c.ID, userID, c.Name, c.Transcript, c.DurationMS, consent, c.CreatedAt, c.CreatedAt)
	}
	if err != nil {
		return Clone{}, errors.Join(err, removeAll([]string{path}))
	}
	return c, nil
}

func (s *Store) Clones(userID int64) ([]Clone, error) {
	rows, err := s.db.Query("SELECT "+cloneColumns+" FROM voices WHERE user_id = ? ORDER BY name COLLATE NOCASE, id", userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Clone{}
	for rows.Next() {
		var c Clone
		if err := rows.Scan(c.fields()...); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) RenameClone(userID int64, id, name string) (c Clone, err error) {
	err = s.db.QueryRow("UPDATE voices SET name = ? WHERE id = ? AND user_id = ? RETURNING "+cloneColumns, name, id, userID).Scan(c.fields()...)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return c, err
}

func (s *Store) CloneFile(userID int64, id string) (string, error) {
	var ok bool
	err := s.db.QueryRow("SELECT EXISTS (SELECT 1 FROM voices WHERE id = ? AND user_id = ?)", id, userID).Scan(&ok)
	if err == nil && !ok {
		err = ErrNotFound
	}
	return s.clonePath(id), err
}

// DeleteClone menghapus suara beserta contohnya. Bagian yang masih antre dengan suara itu gagal
// dan jatahnya kembali; audio yang sudah dibuat tetap ada.
func (s *Store) DeleteClone(userID int64, id string) error {
	err := s.tx(func(tx *sql.Tx) error {
		if err := oneRow(tx.Exec("DELETE FROM voices WHERE id = ? AND user_id = ?", id, userID)); err != nil {
			return err
		}
		const queued = "t.status = 'antre' AND t.voice_id = ?"
		if err := takes.release(tx, queued, id); err != nil {
			return err
		}
		_, err := tx.Exec("UPDATE takes AS t SET status = 'gagal', error = ? WHERE "+queued, FailedVoice, id)
		return err
	})
	if err != nil {
		return err
	}
	return removeAll([]string{s.clonePath(id)})
}
