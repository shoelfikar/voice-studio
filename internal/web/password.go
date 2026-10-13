package web

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
)

var iterations = 600_000 // hanya tes yang menurunkannya

var b64 = base64.RawStdEncoding

// HashPassword menghasilkan pbkdf2-sha256$iterasi$salt$hash.
func HashPassword(password string) (string, error) {
	salt := make([]byte, 16)
	rand.Read(salt)
	key, err := pbkdf2.Key(sha256.New, password, salt, iterations, 32)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", iterations, b64.EncodeToString(salt), b64.EncodeToString(key)), nil
}

func checkPassword(hash, password string) bool {
	p := strings.Split(hash, "$")
	if len(p) != 4 || p[0] != "pbkdf2-sha256" {
		return false
	}
	n, err1 := strconv.Atoi(p[1])
	salt, err2 := b64.DecodeString(p[2])
	want, err3 := b64.DecodeString(p[3])
	if err1 != nil || err2 != nil || err3 != nil {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, n, len(want))
	return err == nil && subtle.ConstantTimeCompare(got, want) == 1
}

// NewPassword membuat password awal acak 80 bit dan hash-nya.
func NewPassword() (password, hash string, err error) {
	password = rand.Text()[:16]
	hash, err = HashPassword(password)
	return password, hash, err
}
