package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"time"

	"studio-suara/internal/script"
)

type ScriptInfo struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Mode      string `json:"mode"`
	UpdatedAt string `json:"updated_at"`
}

type Script struct {
	ScriptInfo
	script.Doc
	Speed    float64          `json:"speed"`
	Segments []Segment        `json:"segments"`
	Problems []script.Problem `json:"problems"`
}

// Status bagian selain status versi: belum punya audio, atau audionya memakai teks lama.
const (
	statusNone    = "belum"
	statusChanged = "berubah"
)

type Segment struct {
	ID         string `json:"id"`
	Text       string `json:"text"`
	Speaker    string `json:"speaker"` // kosong untuk narasi
	Status     string `json:"status"`
	Error      string `json:"error"` // kode alasan gagal atau tertahan; kosong bila kuotanya sudah direset
	Audio      string `json:"audio"` // ID versi terpilih, atau kosong
	Ready      bool   `json:"ready"` // teks versi terpilih masih sama, juga saat versi barunya sedang dibuat
	Versions   int    `json:"versions"`
	DurationMS int    `json:"duration_ms"`
	Rate       int    `json:"-"`
}

func (s *Store) Scripts(userID int64) ([]ScriptInfo, error) {
	rows, err := s.db.Query("SELECT id, title, mode, updated_at FROM scripts WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC", userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ScriptInfo{}
	for rows.Next() {
		var i ScriptInfo
		if err := rows.Scan(&i.ID, &i.Title, &i.Mode, &i.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, i)
	}
	return out, rows.Err()
}

func (s *Store) Script(userID int64, id string) (out Script, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		out, err = loadScript(tx, userID, id)
		return err
	})
	return out, err
}

func (s *Store) CreateScript(userID int64, doc script.Doc, speed float64) (Script, error) {
	id := rand.Text()
	if _, err := s.db.Exec("INSERT INTO scripts (id, user_id, title, mode, body, updated_at) VALUES (?, ?, '', 'narasi', '\"\"', '')", id, userID); err != nil {
		return Script{}, err
	}
	return s.SaveScript(userID, id, doc, speed)
}

// SaveScript menyimpan naskah dan memecahnya ulang. Audio tidak pernah hilang karena suntingan:
// bagian yang teksnya kembali, misalnya lewat undo atau potong-tempel, mendapat audionya lagi.
func (s *Store) SaveScript(userID int64, id string, doc script.Doc, speed float64) (out Script, err error) {
	var raw []byte
	if doc.Dialog != nil {
		raw, err = json.Marshal(doc.Dialog)
	} else {
		raw, err = json.Marshal(doc.Body)
	}
	if err != nil {
		return out, err
	}
	err = s.tx(func(tx *sql.Tx) error {
		r, err := tx.Exec("UPDATE scripts SET title = ?, mode = ?, body = ?, speed = ?, updated_at = ? WHERE id = ? AND user_id = ?",
			doc.AutoTitle(), doc.Kind(), string(raw), speed, stamp(time.Now()), id, userID)
		if err := oneRow(r, err); err != nil {
			return err
		}
		if err := syncSegments(tx, id, doc, script.Limit(speed)); err != nil {
			return err
		}
		out, err = loadScript(tx, userID, id)
		return err
	})
	return out, err
}

// DeleteScript menghapus naskah beserta audionya, dan mengembalikan jatah bagian yang masih antre.
func (s *Store) DeleteScript(userID int64, id string) error {
	var paths []string
	err := s.tx(func(tx *sql.Tx) error {
		rows, err := tx.Query("SELECT t.id FROM takes t JOIN segments g ON g.id = t.segment_id JOIN scripts s ON s.id = g.script_id WHERE s.id = ? AND s.user_id = ?", id, userID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var take string
			if err := rows.Scan(&take); err != nil {
				return err
			}
			paths = append(paths, s.takePath(take))
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if err := release(tx, "t.status = 'antre' AND t.segment_id IN (SELECT id FROM segments WHERE script_id = ?)", id); err != nil {
			return err
		}
		return oneRow(tx.Exec("DELETE FROM scripts WHERE id = ? AND user_id = ?", id, userID))
	})
	if err != nil {
		return err
	}
	return removeAll(paths)
}

type oldSegment struct {
	id, text, audio string // audio: teks versi terpilih
	active, takes   bool   // active: masih ada di naskah
	used            bool
}

func syncSegments(tx *sql.Tx, scriptID string, doc script.Doc, limit int) error {
	old, err := oldSegments(tx, scriptID)
	if err != nil {
		return err
	}
	var keep []string
	for _, o := range old {
		if o.takes {
			keep = append(keep, o.text, o.audio)
		}
	}
	parts := doc.Split(limit, keep)

	// Bagian yang teksnya sama mempertahankan ID-nya. Sisanya dipasangkan dengan bagian lama
	// di posisi yang sama, supaya suntingan tampil sebagai "Teks berubah".
	match := make([]*oldSegment, len(parts))
	for i, p := range parts {
		for j := range old {
			if o := &old[j]; !o.used && (o.text == p.Text || o.audio == p.Text) {
				o.used, match[i] = true, o
				break
			}
		}
	}
	after := 0 // indeks bagian lama setelah pasangan terakhir
	for i := range parts {
		if match[i] == nil && after < len(old) && old[after].active && !old[after].used {
			old[after].used, match[i] = true, &old[after]
		}
		for j := range old {
			if match[i] == &old[j] && old[j].active {
				after = j + 1
			}
		}
	}
	for i, p := range parts {
		if o := match[i]; o != nil {
			_, err = tx.Exec("UPDATE segments SET position = ?, text = ? WHERE id = ?", i, p.Text, o.id)
		} else {
			_, err = tx.Exec("INSERT INTO segments (id, script_id, position, text) VALUES (?, ?, ?, ?)", rand.Text(), scriptID, i, p.Text)
		}
		if err != nil {
			return err
		}
	}
	for _, o := range old {
		if o.used {
			continue
		}
		q := "DELETE FROM segments WHERE id = ?"
		if o.takes {
			q = "UPDATE segments SET position = -1 WHERE id = ?"
		}
		if _, err := tx.Exec(q, o.id); err != nil {
			return err
		}
	}
	return nil
}

func oldSegments(tx *sql.Tx, scriptID string) ([]oldSegment, error) {
	rows, err := tx.Query(`SELECT g.id, g.text, COALESCE(t.text, ''), g.position >= 0, EXISTS (SELECT 1 FROM takes WHERE segment_id = g.id)
		FROM segments g LEFT JOIN takes t ON t.id = g.selected_take_id WHERE g.script_id = ? ORDER BY g.position < 0, g.position, g.rowid`, scriptID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []oldSegment
	for rows.Next() {
		var o oldSegment
		if err := rows.Scan(&o.id, &o.text, &o.audio, &o.active, &o.takes); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func loadScript(tx *sql.Tx, userID int64, id string) (Script, error) {
	out := Script{Segments: []Segment{}}
	var raw string
	err := tx.QueryRow("SELECT id, title, mode, updated_at, body, speed FROM scripts WHERE id = ? AND user_id = ?", id, userID).
		Scan(&out.ID, &out.Title, &out.Mode, &out.UpdatedAt, &raw, &out.Speed)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err == nil && out.Mode == "dialog" {
		err = json.Unmarshal([]byte(raw), &out.Dialog)
	} else if err == nil {
		err = json.Unmarshal([]byte(raw), &out.Body)
	}
	if err != nil {
		return out, err
	}
	rows, err := tx.Query(`SELECT g.id, g.text, COALESCE(n.status, ''), COALESCE(n.error, ''), COALESCE(n.text, ''), COALESCE(n.created_at, ''),
			COALESCE(a.id, ''), COALESCE(a.text, ''), COALESCE(a.duration_ms, 0), COALESCE(a.sample_rate, 0),
			(SELECT count(*) FROM takes WHERE segment_id = g.id AND status = 'selesai')
		FROM segments g
		LEFT JOIN takes n ON n.rowid = (SELECT max(rowid) FROM takes WHERE segment_id = g.id)
		LEFT JOIN takes a ON a.id = g.selected_take_id
		WHERE g.script_id = ? AND g.position >= 0 ORDER BY g.position`, id)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	var texts []string
	for rows.Next() {
		var g Segment
		var tried, at, audio string // teks dan waktu versi terbaru, lalu teks versi terpilih
		if err := rows.Scan(&g.ID, &g.Text, &g.Status, &g.Error, &tried, &at, &g.Audio, &audio, &g.DurationMS, &g.Rate, &g.Versions); err != nil {
			return out, err
		}
		g.Ready = g.Audio != "" && audio == g.Text
		switch {
		case g.Status == "antre" || g.Status == "dibuat":
		case (g.Status == "gagal" || g.Status == "tertahan") && (tried == g.Text || !g.Ready):
		case g.Ready:
			g.Status, g.Error = "selesai", ""
		case g.Audio != "":
			g.Status, g.Error = statusChanged, ""
		default:
			g.Status, g.Error = statusNone, ""
		}
		if (g.Error == HeldUser || g.Error == HeldAccount) && at < today() {
			g.Error = "" // kuotanya sudah direset, jadi tinggal dilanjutkan
		}
		texts = append(texts, g.Text)
		out.Segments = append(out.Segments, g)
	}
	parts := out.Split(script.Limit(out.Speed), texts)
	for i := range min(len(parts), len(out.Segments)) {
		out.Segments[i].Speaker = out.Speaker(parts[i].Turn)
	}
	out.Problems = out.Check(parts)
	return out, rows.Err()
}

// Take adalah satu versi audio yang sudah selesai.
type Take struct {
	ID         string  `json:"id"`
	Text       string  `json:"text"`
	VoiceName  string  `json:"voice_name"`
	Speed      float64 `json:"speed"`
	DurationMS int     `json:"duration_ms"`
}

// Takes mengembalikan versi satu bagian yang sudah selesai, dari yang paling lama.
func (s *Store) Takes(userID int64, segmentID string) ([]Take, error) {
	rows, err := s.db.Query(`SELECT t.id, t.text, t.voice_name, t.speed, t.duration_ms
		FROM takes t JOIN segments g ON g.id = t.segment_id JOIN scripts s ON s.id = g.script_id
		WHERE g.id = ? AND s.user_id = ? AND t.status = 'selesai' ORDER BY t.rowid`, segmentID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Take
	for rows.Next() {
		var t Take
		if err := rows.Scan(&t.ID, &t.Text, &t.VoiceName, &t.Speed, &t.DurationMS); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if out == nil {
		return nil, ErrNotFound
	}
	return out, nil
}

// SelectTake memilih versi yang dipakai di hasil gabungan.
func (s *Store) SelectTake(userID int64, segmentID, takeID string) (out Script, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		var id string
		err := tx.QueryRow(`UPDATE segments SET selected_take_id = ?1 WHERE id = ?2
			AND script_id IN (SELECT id FROM scripts WHERE user_id = ?3)
			AND id = (SELECT segment_id FROM takes WHERE id = ?1 AND status = 'selesai') RETURNING script_id`, takeID, segmentID, userID).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		out, err = loadScript(tx, userID, id)
		return err
	})
	return out, err
}

// TakeFile mengembalikan lokasi audio yang sudah selesai dan waktu tiap katanya (JSON, atau "null").
func (s *Store) TakeFile(userID int64, id string) (path string, words json.RawMessage, err error) {
	var w string
	err = s.db.QueryRow(`SELECT COALESCE(t.words, 'null') FROM takes t JOIN segments g ON g.id = t.segment_id JOIN scripts s ON s.id = g.script_id
		WHERE t.id = ? AND s.user_id = ? AND t.status = 'selesai'`, id, userID).Scan(&w)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return s.takePath(id), json.RawMessage(w), err
}

// AudioFiles mengembalikan lokasi versi terpilih tiap bagian. Semua bagian harus sudah Ready.
func (s *Store) AudioFiles(x Script) (paths []string) {
	for _, g := range x.Segments {
		paths = append(paths, s.takePath(g.Audio))
	}
	return paths
}

func (s *Store) takePath(id string) string { return filepath.Join(s.dir, "takes", id+".wav") }
