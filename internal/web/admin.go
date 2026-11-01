package web

import (
	"context"
	"errors"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"studio-suara/internal/openrouter"
	"studio-suara/internal/store"
)

var usernameRE = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,31}$`)

const maxDailyLimit = 1000 // kuota tertinggi model gratis OpenRouter per hari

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

func (s *server) listUsers(w http.ResponseWriter, r *http.Request, _ store.User) {
	us, err := s.Store.Users()
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, us)
}

func (s *server) createUser(w http.ResponseWriter, r *http.Request, _ store.User) {
	var in struct{ Username string }
	if !read(w, r, &in) {
		return
	}
	u, password, err := CreateUser(s.Store, in.Username, false)
	switch {
	case errors.Is(err, errUsername):
		fail(w, 400, "username", err.Error())
	case errors.Is(err, store.ErrTaken):
		fail(w, 409, "username", "Username ini sudah dipakai.")
	case err != nil:
		failErr(w, r, err)
	default:
		send(w, 201, map[string]any{"user": u, "password": password})
	}
}

func (s *server) updateUser(w http.ResponseWriter, r *http.Request, me store.User) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var in struct {
		DailyLimit    *int  `json:"daily_limit"`
		Disabled      *bool `json:"disabled"`
		ResetPassword bool  `json:"reset_password"`
	}
	if !read(w, r, &in) {
		return
	}
	// Admin yang memutus aksesnya sendiri hanya bisa dipulihkan dari server.
	if id == me.ID && (in.Disabled != nil || in.ResetPassword) {
		fail(w, 400, "akun_sendiri", "Kamu tidak bisa menonaktifkan atau mereset akunmu sendiri.")
		return
	}
	if in.DailyLimit != nil && (*in.DailyLimit < 0 || *in.DailyLimit > maxDailyLimit) {
		fail(w, 400, "batas", "Batas harian harus antara 0 dan 1000.")
		return
	}
	out := map[string]any{}
	var err error
	if in.DailyLimit != nil {
		err = s.Store.SetDailyLimit(id, *in.DailyLimit)
	}
	if err == nil && in.Disabled != nil {
		err = s.Store.SetDisabled(id, *in.Disabled)
	}
	if err == nil && in.ResetPassword {
		var password, hash string
		if password, hash, err = NewPassword(); err == nil {
			err = s.Store.SetPassword(id, hash, true)
			out["password"] = password
		}
	}
	if err == nil {
		out["user"], err = s.Store.UserByID(id)
	}
	if err != nil {
		failErr(w, r, err)
		return
	}
	send(w, 200, out)
}

func (s *server) deleteUser(w http.ResponseWriter, r *http.Request, me store.User) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if id == me.ID {
		fail(w, 400, "akun_sendiri", "Kamu tidak bisa menghapus akunmu sendiri.")
		return
	}
	if err := s.Store.DeleteUser(id); err != nil {
		failErr(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func pathID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		failErr(w, r, store.ErrNotFound)
		return 0, false
	}
	return id, true
}

// accountQuota melaporkan kuota seluruh akun OpenRouter. account bernilai null bila OpenRouter
// tidak bisa dihubungi, supaya halaman admin tetap bisa dipakai.
func (s *server) accountQuota(w http.ResponseWriter, r *http.Request, _ store.User) {
	held, err := s.Store.AdminHold()
	if err != nil {
		failErr(w, r, err)
		return
	}
	out := struct {
		Account *openrouter.Quota `json:"account"`
		Held    string            `json:"held"`
	}{Held: held}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	if q, err := s.OpenRouter.Quota(ctx); err != nil {
		log.Printf("kuota akun: %v", err)
	} else {
		out.Account = &q
	}
	send(w, 200, out)
}
