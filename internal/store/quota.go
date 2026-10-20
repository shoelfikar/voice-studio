package store

import (
	"database/sql"
	"errors"
)

var ErrQuota = errors.New("jatah harian tidak cukup")

// reserve memesan n request untuk hari ini, atau tidak sama sekali.
func reserve(tx *sql.Tx, userID int64, n int) error {
	r, err := tx.Exec(`INSERT INTO quota_usage (user_id, day, used) SELECT id, ?2, ?3 FROM users WHERE id = ?1 AND ?3 <= daily_limit
		ON CONFLICT (user_id, day) DO UPDATE SET used = used + excluded.used
		WHERE used + excluded.used <= (SELECT daily_limit FROM users WHERE id = ?1)`, userID, today(), n)
	if err := oneRow(r, err); errors.Is(err, ErrNotFound) {
		return ErrQuota
	} else {
		return err
	}
}

// refund mengembalikan satu jatah ke hari pemesanannya.
func refund(tx *sql.Tx, userID int64, day string) error {
	_, err := tx.Exec("UPDATE quota_usage SET used = used - 1 WHERE user_id = ? AND day = ?", userID, day)
	return err
}
