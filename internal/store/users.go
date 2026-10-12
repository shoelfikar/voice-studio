package store

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"path/filepath"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

const SessionTTL = 7 * 24 * time.Hour

type User struct {
	ID                 int64  `json:"id"`
	Username           string `json:"username"`
	IsAdmin            bool   `json:"is_admin"`
	MustChangePassword bool   `json:"must_change_password"`
	DailyLimit         int    `json:"daily_limit"`
	Disabled           bool   `json:"disabled"`
	Used               int    `json:"used"` // request hari ini (UTC)
	PasswordHash       string `json:"-"`
}

const selectUser = `SELECT u.id, u.username, u.is_admin, u.must_change_password, u.daily_limit, u.disabled,
	COALESCE((SELECT used FROM quota_usage WHERE user_id = u.id AND day = ?), 0), u.password_hash FROM users u `

func scanUser(row interface{ Scan(...any) error }) (User, error) {
	var u User
	err := row.Scan(&u.ID, &u.Username, &u.IsAdmin, &u.MustChangePassword, &u.DailyLimit, &u.Disabled, &u.Used, &u.PasswordHash)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return u, err
}

func (s *Store) CreateUser(username, hash string, admin bool) (User, error) {
	r, err := s.db.Exec("INSERT INTO users (username, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?)", username, hash, admin, stamp(time.Now()))
	if e, ok := errors.AsType[*sqlite.Error](err); ok && e.Code() == sqlite3.SQLITE_CONSTRAINT_UNIQUE {
		return User{}, ErrTaken
	}
	if err != nil {
		return User{}, err
	}
	id, err := r.LastInsertId()
	if err != nil {
		return User{}, err
	}
	return s.UserByID(id)
}

func (s *Store) UserByID(id int64) (User, error) {
	return scanUser(s.db.QueryRow(selectUser+"WHERE u.id = ?", today(), id))
}

func (s *Store) UserByName(name string) (User, error) {
	return scanUser(s.db.QueryRow(selectUser+"WHERE u.username = ?", today(), name))
}

func (s *Store) Users() ([]User, error) {
	rows, err := s.db.Query(selectUser+"ORDER BY u.username", today())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var us []User
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		us = append(us, u)
	}
	return us, rows.Err()
}

func (s *Store) SetDailyLimit(id int64, n int) error {
	r, err := s.db.Exec("UPDATE users SET daily_limit = ? WHERE id = ?", n, id)
	return oneRow(r, err)
}

// SetDisabled juga memutus semua sesi akun itu.
func (s *Store) SetDisabled(id int64, disabled bool) error {
	return s.updateAndLogout(id, "UPDATE users SET disabled = ? WHERE id = ?", disabled, id)
}

// SetPassword juga memutus semua sesi akun itu.
func (s *Store) SetPassword(id int64, hash string, mustChange bool) error {
	return s.updateAndLogout(id, "UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?", hash, mustChange, id)
}

func (s *Store) updateAndLogout(id int64, query string, args ...any) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	r, err := tx.Exec(query, args...)
	if err := oneRow(r, err); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM sessions WHERE user_id = ?", id); err != nil {
		return err
	}
	return tx.Commit()
}

// DeleteUser menghapus akun beserta seluruh data dan berkasnya.
func (s *Store) DeleteUser(id int64) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	rows, err := tx.Query(`SELECT 'voices', id FROM voices WHERE user_id = ?1
		UNION ALL SELECT 'takes', t.id FROM takes t JOIN segments g ON g.id = t.segment_id JOIN scripts s ON s.id = g.script_id WHERE s.user_id = ?1
		UNION ALL SELECT 'uploads', p.id FROM transcript_parts p JOIN transcripts t ON t.id = p.transcript_id WHERE t.user_id = ?1`, id)
	if err != nil {
		return err
	}
	defer rows.Close()
	var paths []string
	for rows.Next() {
		var dir, name string
		if err := rows.Scan(&dir, &name); err != nil {
			return err
		}
		paths = append(paths, filepath.Join(s.dir, dir, name+".wav"))
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r, err := tx.Exec("DELETE FROM users WHERE id = ?", id)
	if err := oneRow(r, err); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return removeAll(paths)
}

func (s *Store) CreateSession(token string, userID int64) error {
	now := time.Now()
	if _, err := s.db.Exec("DELETE FROM sessions WHERE expires_at <= ?", stamp(now)); err != nil {
		return err
	}
	// disabled dicek lagi di sini: akun bisa dinonaktifkan saat password sedang diperiksa.
	r, err := s.db.Exec("INSERT INTO sessions (token_hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE id = ? AND disabled = 0",
		tokenHash(token), stamp(now.Add(SessionTTL)), userID)
	return oneRow(r, err)
}

func (s *Store) UserBySession(token string) (User, error) {
	return scanUser(s.db.QueryRow(selectUser+"JOIN sessions x ON x.user_id = u.id WHERE x.token_hash = ? AND x.expires_at > ? AND u.disabled = 0",
		today(), tokenHash(token), stamp(time.Now())))
}

func (s *Store) DeleteSession(token string) error {
	_, err := s.db.Exec("DELETE FROM sessions WHERE token_hash = ?", tokenHash(token))
	return err
}

func tokenHash(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}

func oneRow(r sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrNotFound
	}
	return nil
}
