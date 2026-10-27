package store

import "time"

// LibraryVoice adalah suara pustaka Fish yang dipilih admin untuk semua anggota.
type LibraryVoice struct {
	ID     string `json:"id"` // ID di Fish, dikirim sebagai voice
	Name   string `json:"name"`
	Gender string `json:"gender"`
}

func (s *Store) LibraryVoices() ([]LibraryVoice, error) {
	rows, err := s.db.Query("SELECT id, name, gender FROM library_voices ORDER BY name COLLATE NOCASE, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LibraryVoice{}
	for rows.Next() {
		var v LibraryVoice
		if err := rows.Scan(&v.ID, &v.Name, &v.Gender); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *Store) HasLibraryVoice(id string) (ok bool, err error) {
	err = s.db.QueryRow("SELECT EXISTS (SELECT 1 FROM library_voices WHERE id = ?)", id).Scan(&ok)
	return ok, err
}

func (s *Store) AddLibraryVoice(v LibraryVoice) error {
	_, err := s.db.Exec("INSERT INTO library_voices (id, name, gender, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING", v.ID, v.Name, v.Gender, stamp(time.Now()))
	return err
}

// DeleteLibraryVoice mencabut suara dari pilihan. Audio yang sudah dibuat dengannya tetap ada.
func (s *Store) DeleteLibraryVoice(id string) error {
	return oneRow(s.db.Exec("DELETE FROM library_voices WHERE id = ?", id))
}
