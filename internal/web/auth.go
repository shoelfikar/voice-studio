package web

import (
	"crypto/rand"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"studio-suara/internal/store"
)

const (
	cookieName  = "sesi"
	minPassword = 10
	maxPassword = 200
)

type userHandler func(http.ResponseWriter, *http.Request, store.User)

// session meminta sesi yang sah, termasuk dari akun yang belum mengganti password awal.
func (s *server) session(next userHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(cookieName)
		if err != nil {
			fail(w, 401, "belum_masuk", "Masuk dulu untuk melanjutkan.")
			return
		}
		u, err := s.Store.UserBySession(c.Value)
		if errors.Is(err, store.ErrNotFound) {
			fail(w, 401, "belum_masuk", "Sesimu sudah berakhir. Masuk lagi.")
			return
		}
		if err != nil {
			failErr(w, r, err)
			return
		}
		next(w, r, u)
	}
}

func (s *server) user(next userHandler) http.HandlerFunc {
	return s.session(func(w http.ResponseWriter, r *http.Request, u store.User) {
		if u.MustChangePassword {
			fail(w, 403, "wajib_ganti_password", "Ganti password awalmu dulu.")
			return
		}
		next(w, r, u)
	})
}

func (s *server) admin(next userHandler) http.HandlerFunc {
	return s.user(func(w http.ResponseWriter, r *http.Request, u store.User) {
		if !u.IsAdmin {
			fail(w, 403, "bukan_admin", "Halaman ini hanya untuk admin.")
			return
		}
		next(w, r, u)
	})
}

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	var in struct{ Username, Password string }
	if !read(w, r, &in) {
		return
	}
	in.Username = strings.ToLower(in.Username)
	if !usernameRE.MatchString(in.Username) {
		in.Username = "" // tidak mungkin ada; juga mencegah nama raksasa mengisi memori pembatas
	}
	key := in.Username + "|" + s.clientIP(r)
	if !s.logins.take(key) {
		fail(w, 429, "terlalu_sering", "Terlalu banyak percobaan. Coba lagi 15 menit lagi.")
		return
	}
	u, err := s.Store.UserByName(in.Username)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		failErr(w, r, err)
		return
	}
	hash := u.PasswordHash
	if err != nil {
		hash = s.dummyHash
	}
	if ok := len(in.Password) <= maxPassword && checkPassword(hash, in.Password); !ok || err != nil {
		fail(w, 401, "salah", "Username atau password salah.")
		return
	}
	s.logins.reset(key)
	if u.Disabled {
		fail(w, 403, "nonaktif", "Akunmu dinonaktifkan. Hubungi admin.")
		return
	}
	s.startSession(w, r, u.ID)
}

func (s *server) startSession(w http.ResponseWriter, r *http.Request, id int64) {
	token := rand.Text()
	if err := s.Store.CreateSession(token, id); err != nil {
		failErr(w, r, err)
		return
	}
	s.setCookie(w, token, int(store.SessionTTL/time.Second))
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) setCookie(w http.ResponseWriter, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", MaxAge: maxAge, HttpOnly: true, Secure: s.SecureCookies, SameSite: http.SameSiteStrictMode})
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(cookieName); err == nil {
		if err := s.Store.DeleteSession(c.Value); err != nil {
			failErr(w, r, err)
			return
		}
	}
	s.setCookie(w, "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) me(w http.ResponseWriter, r *http.Request, u store.User) { send(w, 200, u) }

func (s *server) changePassword(w http.ResponseWriter, r *http.Request, u store.User) {
	var in struct{ Old, New string }
	if !read(w, r, &in) {
		return
	}
	// Password awal baru saja dipakai untuk masuk, jadi tidak diminta lagi.
	if !u.MustChangePassword {
		key := "ganti|" + u.Username
		if !s.logins.take(key) {
			fail(w, 429, "terlalu_sering", "Terlalu banyak percobaan. Coba lagi 15 menit lagi.")
			return
		}
		if len(in.Old) > maxPassword || !checkPassword(u.PasswordHash, in.Old) {
			fail(w, 400, "password_lama", "Password sekarang salah.")
			return
		}
		s.logins.reset(key)
	}
	if len([]rune(in.New)) < minPassword {
		fail(w, 400, "password_baru", "Password baru minimal 10 karakter.")
		return
	}
	if len(in.New) > maxPassword {
		fail(w, 400, "password_baru", "Password baru terlalu panjang.")
		return
	}
	if checkPassword(u.PasswordHash, in.New) {
		fail(w, 400, "password_baru", "Password baru harus berbeda dari yang sekarang.")
		return
	}
	hash, err := HashPassword(in.New)
	if err == nil {
		err = s.Store.SetPassword(u.ID, hash, false)
	}
	if err != nil {
		failErr(w, r, err)
		return
	}
	s.startSession(w, r, u.ID)
}

// limiter membatasi 5 percobaan gagal per kunci dalam 15 menit.
type limiter struct {
	mu sync.Mutex
	m  map[string]attempts
}

type attempts struct {
	n     int
	until time.Time
}

const (
	maxAttempts = 5
	window      = 15 * time.Minute
)

func newLimiter() *limiter { return &limiter{m: map[string]attempts{}} }

// take mencatat percobaan sebelum password diperiksa, supaya percobaan serentak ikut terhitung.
func (l *limiter) take(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.m) > 10_000 {
		for k, a := range l.m {
			if now.After(a.until) {
				delete(l.m, k)
			}
		}
	}
	a := l.m[key]
	if !now.Before(a.until) {
		a = attempts{until: now.Add(window)}
	}
	if a.n >= maxAttempts {
		return false
	}
	a.n++
	l.m[key] = a
	return true
}

func (l *limiter) reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.m, key)
}
