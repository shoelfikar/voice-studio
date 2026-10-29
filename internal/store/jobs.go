package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"time"

	"studio-suara/internal/script"
)

// Kode alasan di takes.error. Teks untuk pengguna dibuat di antarmuka.
const (
	HeldUser    = "jatah_pribadi"
	HeldAccount = "kuota_akun"
	HeldBudget  = "batas_key"
	HeldKey     = "key_ditolak"
	HeldModel   = "model_hilang"

	FailedVoice       = "suara_hilang"      // suaranya sudah dihapus dari Fish
	FailedService     = "layanan"           // jawabannya error, rusak, atau terputus
	FailedUnreachable = "tak_terhubung"     // request tidak pernah terkirim
	FailedNoAnswer    = "tanpa_jawaban"     // terkirim, tetapi tidak dijawab sampai batas waktu
	FailedStopped     = "aplikasi_berhenti" // server mati saat request berjalan
)

var (
	ErrStale   = errors.New("bagian sudah tidak ada atau sedang dibuat")
	ErrInvalid = errors.New("bagian memuat kesalahan")
	ErrVoice   = errors.New("suara sudah dicabut admin")
)

// Job adalah satu versi audio yang sedang dikerjakan.
type Job struct {
	ID    string
	Text  string
	Voice string // kosong berarti suara bawaan
	Speed float64
}

// tx menjalankan f dalam satu transaksi tulis.
func (s *Store) tx(f func(*sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := f(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// Enqueue memesan jatah lalu mengantrekan bagian-bagian satu naskah, atau tidak sama sekali.
// Versi yang gagal atau tertahan dipakai lagi; bagian lain mendapat versi baru.
func (s *Store) Enqueue(userID int64, scriptID string, segmentIDs []string) error {
	return s.tx(func(tx *sql.Tx) error {
		for _, id := range segmentIDs {
			var text, take, status string
			var voiceOK bool
			err := tx.QueryRow(`SELECT g.text, COALESCE(n.id, ''), COALESCE(n.status, ''), g.voice = '' OR EXISTS (SELECT 1 FROM library_voices WHERE id = g.voice)
				FROM segments g JOIN scripts s ON s.id = g.script_id
				LEFT JOIN takes n ON n.rowid = (SELECT max(rowid) FROM takes WHERE segment_id = g.id)
				WHERE g.id = ? AND g.position >= 0 AND s.id = ? AND s.user_id = ?`, id, scriptID, userID).Scan(&text, &take, &status, &voiceOK)
			if errors.Is(err, sql.ErrNoRows) || status == "antre" || status == "dibuat" {
				return ErrStale
			}
			if err != nil {
				return err
			}
			if len(script.Check(text, []script.Part{{Text: text, End: len(text)}})) > 0 {
				return ErrInvalid
			}
			if !voiceOK {
				return ErrVoice
			}
			if status != "gagal" && status != "tertahan" {
				take = rand.Text()
			}
			if _, err := tx.Exec(`INSERT INTO takes (id, segment_id, text, voice_id, voice_name, speed, status, quota_day, created_at)
				SELECT ?, g.id, g.text, g.voice, COALESCE(v.name, 'Suara bawaan'), s.speed, 'antre', ?, ?
				FROM segments g JOIN scripts s ON s.id = g.script_id LEFT JOIN library_voices v ON v.id = g.voice WHERE g.id = ?
				ON CONFLICT (id) DO UPDATE SET text = excluded.text, voice_id = excluded.voice_id, voice_name = excluded.voice_name,
					speed = excluded.speed, status = 'antre', error = '', quota_day = excluded.quota_day, created_at = excluded.created_at`,
				take, today(), stamp(time.Now()), id); err != nil {
				return err
			}
		}
		return reserve(tx, userID, len(segmentIDs))
	})
}

// Recover menandai gagal pekerjaan yang terputus saat server mati. Request-nya mungkin sudah
// terpakai, jadi tidak diulang dan jatahnya tetap terhitung.
func (s *Store) Recover() error {
	_, err := s.db.Exec("UPDATE takes SET status = 'gagal', error = ? WHERE status = 'dibuat'", FailedStopped)
	return err
}

// Claim mengambil pekerjaan antre paling lama, atau ErrNotFound bila antrean kosong.
func (s *Store) Claim() (j Job, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		for {
			var user int64
			var day string
			err := tx.QueryRow(`SELECT t.id, t.text, COALESCE(t.voice_id, ''), t.speed, t.quota_day, s.user_id
				FROM takes t JOIN segments g ON g.id = t.segment_id JOIN scripts s ON s.id = g.script_id
				WHERE t.status = 'antre' ORDER BY t.rowid LIMIT 1`).Scan(&j.ID, &j.Text, &j.Voice, &j.Speed, &day, &user)
			if errors.Is(err, sql.ErrNoRows) {
				j = Job{}
				return nil
			}
			if err != nil {
				return err
			}
			status, code := "dibuat", ""
			// OpenRouter menghitung request di hari pengirimannya, jadi jatahnya ikut pindah hari.
			if now := today(); day != now {
				if err := refund(tx, user, day); err != nil {
					return err
				}
				day = now
				if err := reserve(tx, user, 1); errors.Is(err, ErrQuota) {
					status, code, day = "tertahan", HeldUser, ""
				} else if err != nil {
					return err
				}
			}
			if _, err := tx.Exec("UPDATE takes SET status = ?, error = ?, quota_day = ? WHERE id = ?", status, code, day, j.ID); err != nil {
				return err
			}
			if status == "dibuat" {
				return nil
			}
		}
	})
	if err == nil && j.ID == "" {
		err = ErrNotFound
	}
	return j, err
}

// Finish menyimpan audio dan menjadikannya versi terpilih untuk bagiannya.
func (s *Store) Finish(id string, wav []byte, rate int, length time.Duration, words any) error {
	path := s.takePath(id)
	b, err := json.Marshal(words)
	if err != nil {
		return err
	}
	if err := os.WriteFile(path, wav, 0o600); err != nil {
		return err
	}
	err = s.tx(func(tx *sql.Tx) error {
		r, err := tx.Exec("UPDATE takes SET status = 'selesai', sample_rate = ?, duration_ms = ?, words = NULLIF(NULLIF(?, 'null'), '[]') WHERE id = ?",
			rate, length.Milliseconds(), string(b), id)
		if err := oneRow(r, err); err != nil {
			return err
		}
		_, err = tx.Exec("UPDATE segments SET selected_take_id = ?1 WHERE id = (SELECT segment_id FROM takes WHERE id = ?1)", id)
		return err
	})
	if err != nil { // termasuk naskah atau akun yang dihapus saat audionya dibuat
		return errors.Join(err, removeAll([]string{path}))
	}
	return nil
}

// Requeue mengembalikan pekerjaan ke antrean dengan jatah yang sama.
func (s *Store) Requeue(id string) error {
	_, err := s.db.Exec("UPDATE takes SET status = 'antre' WHERE id = ?", id)
	return err
}

// Fail menandai pekerjaan gagal. counted berarti OpenRouter mungkin sudah menghitung request-nya.
func (s *Store) Fail(id, code string, counted bool) error {
	return s.tx(func(tx *sql.Tx) error {
		if !counted {
			if err := release(tx, "t.id = ?", id); err != nil {
				return err
			}
		}
		_, err := tx.Exec("UPDATE takes SET status = 'gagal', error = ? WHERE id = ?", code, id)
		return err
	})
}

// Hold menahan pekerjaan ini dan semua yang antre, lalu mengembalikan jatahnya.
func (s *Store) Hold(id, code string) error {
	return s.tx(func(tx *sql.Tx) error {
		if err := release(tx, "t.id = ? OR t.status = 'antre'", id); err != nil {
			return err
		}
		_, err := tx.Exec("UPDATE takes SET status = 'tertahan', error = ? WHERE id = ? OR status = 'antre'", code, id)
		return err
	})
}

// release mengembalikan jatah versi yang cocok dengan where, paling banyak sekali per pesanan.
func release(tx *sql.Tx, where string, id string) error {
	if _, err := tx.Exec(`UPDATE quota_usage SET used = used - n FROM (
			SELECT s.user_id AS u, t.quota_day AS d, count(*) AS n
			FROM takes t JOIN segments g ON g.id = t.segment_id JOIN scripts s ON s.id = g.script_id
			WHERE `+where+` GROUP BY s.user_id, t.quota_day)
		WHERE user_id = u AND day = d`, id); err != nil {
		return err
	}
	_, err := tx.Exec("UPDATE takes AS t SET quota_day = '' WHERE "+where, id)
	return err
}

// AdminHold mengembalikan alasan penahanan terakhir yang hanya bisa diselesaikan admin, atau "".
func (s *Store) AdminHold() (code string, err error) {
	err = s.db.QueryRow("SELECT error FROM takes WHERE status = 'tertahan' AND error IN (?, ?, ?) ORDER BY rowid DESC LIMIT 1",
		HeldBudget, HeldKey, HeldModel).Scan(&code)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return code, err
}
