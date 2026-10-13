package web

import (
	"errors"
	"regexp"

	"studio-suara/internal/store"
)

var usernameRE = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,31}$`)

// CreateUser membuat akun dengan password awal acak yang hanya dikembalikan sekali.
func CreateUser(st *store.Store, username string, admin bool) (store.User, string, error) {
	if !usernameRE.MatchString(username) {
		return store.User{}, "", errUsername
	}
	password, hash, err := NewPassword()
	if err != nil {
		return store.User{}, "", err
	}
	u, err := st.CreateUser(username, hash, admin)
	return u, password, err
}

var errUsername = errors.New("Username berisi 2–32 huruf kecil, angka, titik, garis bawah, atau strip.")
