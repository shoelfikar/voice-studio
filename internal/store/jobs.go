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

// Kode alasan di takes.error dan transcript_parts.error. Teks untuk pengguna dibuat di antarmuka.
const (
	HeldUser    = "jatah_pribadi"
	HeldAccount = "kuota_akun"
	HeldBudget  = "batas_key"
	HeldKey     = "key_ditolak"
	HeldModel   = "model_hilang"

	FailedVoice       = "suara_hilang"      // suaranya sudah dihapus dari Fish atau oleh pemiliknya
	FailedService     = "layanan"           // jawabannya error, rusak, atau terputus
	FailedUnreachable = "tak_terhubung"     // request tidak pernah terkirim
	FailedNoAnswer    = "tanpa_jawaban"     // terkirim, tetapi tidak dijawab sampai batas waktu
	FailedStopped     = "aplikasi_berhenti" // server mati saat request berjalan
)

var (
	ErrStale   = errors.New("bagian sudah tidak ada atau sedang dibuat")
	ErrInvalid = errors.New("bagian memuat kesalahan")
	ErrVoice   = errors.New("suara sudah dicabut atau dihapus")
)

// Job adalah satu request ke OpenRouter: membuat satu versi audio, atau mentranskripsi satu potongan.
type Job struct {
	ID    string
	Text  string
	Voice string // kosong berarti suara bawaan
	Speed float64

	Sample     string // berkas contoh bila Voice adalah suara tiruan
	SampleText string

	Upload   string // berkas potongan rekaman; kosong berarti pekerjaan ini membuat audio
	Language string // kosong berarti dideteksi
}

// jobTable adalah tabel yang barisnya sekaligus pekerjaan. from memberi alias t untuk barisnya
// dan s untuk pemiliknya.
type jobTable struct{ name, from string }

var (
	takes    = jobTable{"takes", "takes t JOIN segments g ON g.id = t.segment_id JOIN scripts s ON s.id = g.script_id"}
	parts    = jobTable{"transcript_parts", "transcript_parts t JOIN transcripts s ON s.id = t.transcript_id"}
	allJobs  = []jobTable{takes, parts}
	jobQuery = `SELECT 'takes', t.id, t.text, COALESCE(t.voice_id, ''), t.speed, COALESCE(c.id, ''), COALESCE(c.transcript, ''), '', t.quota_day, s.user_id, t.created_at AS at, t.rowid AS nomor
		FROM ` + takes.from + ` LEFT JOIN voices c ON c.id = t.voice_id AND c.user_id = s.user_id WHERE t.status = 'antre'
		UNION ALL SELECT 'transcript_parts', t.id, '', '', 0, '', '', s.language, t.quota_day, s.user_id, t.queued_at, t.rowid
		FROM ` + parts.from + ` WHERE t.status = 'antre'
		ORDER BY at, nomor LIMIT 1`
)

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
					OR EXISTS (SELECT 1 FROM voices WHERE id = g.voice AND user_id = s.user_id)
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
				SELECT ?, g.id, g.text, g.voice, COALESCE(v.name, c.name, 'Suara bawaan'), s.speed, 'antre', ?, ?
				FROM segments g JOIN scripts s ON s.id = g.script_id LEFT JOIN library_voices v ON v.id = g.voice
					LEFT JOIN voices c ON c.id = g.voice AND c.user_id = s.user_id WHERE g.id = ?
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
	return s.tx(func(tx *sql.Tx) error {
		for _, t := range allJobs {
			if _, err := tx.Exec("UPDATE "+t.name+" SET status = 'gagal', error = ? WHERE status = 'dibuat'", FailedStopped); err != nil {
				return err
			}
		}
		return nil
	})
}

// Claim mengambil pekerjaan antre paling lama, atau ErrNotFound bila antrean kosong.
func (s *Store) Claim() (j Job, err error) {
	err = s.tx(func(tx *sql.Tx) error {
		for {
			var user, row int64
			var table, sample, day, at string
			err := tx.QueryRow(jobQuery).Scan(&table, &j.ID, &j.Text, &j.Voice, &j.Speed, &sample, &j.SampleText, &j.Language, &day, &user, &at, &row)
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
			if _, err := tx.Exec("UPDATE "+table+" SET status = ?, error = ?, quota_day = ? WHERE id = ?", status, code, day, j.ID); err != nil {
				return err
			}
			if status == "dibuat" {
				if table == parts.name {
					j.Upload = s.uploadPath(j.ID)
				}
				if sample != "" {
					j.Sample = s.clonePath(sample)
				}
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
func (s *Store) Requeue(j Job) error {
	_, err := s.db.Exec("UPDATE "+j.table().name+" SET status = 'antre' WHERE id = ?", j.ID)
	return err
}

func (j Job) table() jobTable {
	if j.Upload != "" {
		return parts
	}
	return takes
}

// Fail menandai pekerjaan gagal. counted berarti OpenRouter mungkin sudah menghitung request-nya.
func (s *Store) Fail(j Job, code string, counted bool) error {
	t := j.table()
	return s.tx(func(tx *sql.Tx) error {
		if !counted {
			if err := t.release(tx, "t.id = ?", j.ID); err != nil {
				return err
			}
		}
		_, err := tx.Exec("UPDATE "+t.name+" SET status = 'gagal', error = ? WHERE id = ?", code, j.ID)
		return err
	})
}

// Hold menahan pekerjaan ini dan semua yang antre, lalu mengembalikan jatahnya. Syarat batas
// belanja dan ketersediaan model berbeda untuk audio dan transkripsi, jadi keduanya hanya menahan
// pekerjaan sejenis.
func (s *Store) Hold(j Job, code string) error {
	tables := allJobs
	if code == HeldBudget || code == HeldModel {
		tables = []jobTable{j.table()}
	}
	return s.tx(func(tx *sql.Tx) error {
		for _, t := range tables {
			if err := t.release(tx, "t.id = ? OR t.status = 'antre'", j.ID); err != nil {
				return err
			}
			if _, err := tx.Exec("UPDATE "+t.name+" SET status = 'tertahan', error = ? WHERE id = ? OR status = 'antre'", code, j.ID); err != nil {
				return err
			}
		}
		return nil
	})
}

// release mengembalikan jatah pekerjaan yang cocok dengan where, paling banyak sekali per pesanan.
func (t jobTable) release(tx *sql.Tx, where string, id string) error {
	if _, err := tx.Exec(`UPDATE quota_usage SET used = used - n FROM (
			SELECT s.user_id AS u, t.quota_day AS d, count(*) AS n
			FROM `+t.from+` WHERE `+where+` GROUP BY s.user_id, t.quota_day)
		WHERE user_id = u AND day = d`, id); err != nil {
		return err
	}
	_, err := tx.Exec("UPDATE "+t.name+" AS t SET quota_day = '' WHERE "+where, id)
	return err
}

// AdminHold mengembalikan alasan penahanan terakhir yang hanya bisa diselesaikan admin, atau "".
func (s *Store) AdminHold() (code string, err error) {
	err = s.db.QueryRow(`SELECT error FROM (
			SELECT error, status, created_at AS at, rowid AS nomor FROM takes
			UNION ALL SELECT error, status, queued_at, rowid FROM transcript_parts)
		WHERE status = 'tertahan' AND error IN (?, ?, ?) ORDER BY at DESC, nomor DESC LIMIT 1`,
		HeldBudget, HeldKey, HeldModel).Scan(&code)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return code, err
}
