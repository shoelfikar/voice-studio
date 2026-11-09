package web

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"studio-suara/internal/openrouter"
	"studio-suara/internal/store"
	ui "studio-suara/web"
)

func TestMain(m *testing.M) {
	if iterations != 600_000 {
		panic("iterasi PBKDF2 produksi berubah")
	}
	iterations = 1000
	os.Exit(m.Run())
}

type app struct {
	t *testing.T
	h http.Handler
	s *store.Store

	dir string // folder data
}

func newApp(t *testing.T, edit ...func(*Config)) *app {
	t.Helper()
	dir := t.TempDir()
	s, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	c := Config{Store: s, OpenRouter: openrouter.New(""), Wake: func() {}, UI: ui.Dist()}
	for _, f := range edit {
		f(&c)
	}
	h, err := New(c)
	if err != nil {
		t.Fatal(err)
	}
	return &app{t, h, s, dir}
}

// upstream adalah OpenRouter palsu tanpa jaringan.
type upstream struct {
	handler http.HandlerFunc
	down    bool
}

func (u *upstream) RoundTrip(r *http.Request) (*http.Response, error) {
	if u.down {
		return nil, errors.New("connection refused")
	}
	w := httptest.NewRecorder()
	u.handler(w, r)
	return w.Result(), nil
}

// do mengirim request sebagai pemilik cookie dan memeriksa statusnya.
func (a *app) do(cookie *http.Cookie, method, path, body string, want int) *httptest.ResponseRecorder {
	a.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	a.h.ServeHTTP(w, r)
	if w.Code != want {
		a.t.Fatalf("%s %s: status %d, ingin %d: %s", method, path, w.Code, want, w.Body)
	}
	return w
}

func (a *app) login(name, password string) *http.Cookie {
	a.t.Helper()
	w := a.do(nil, "POST", "/api/login", fmt.Sprintf(`{"username":%q,"password":%q}`, name, password), 204)
	return w.Result().Cookies()[0]
}

// account membuat akun, mengganti password awalnya, lalu mengembalikan ID dan sesinya.
func (a *app) account(name string, admin bool) (int64, *http.Cookie) {
	a.t.Helper()
	u, password, err := CreateUser(a.s, name, admin)
	if err != nil {
		a.t.Fatal(err)
	}
	w := a.do(a.login(name, password), "POST", "/api/me/password", `{"new":"rahasia-baru-1"}`, 204)
	return u.ID, w.Result().Cookies()[0]
}

func code(w *httptest.ResponseRecorder) string {
	var e struct{ Error struct{ Code string } }
	json.Unmarshal(w.Body.Bytes(), &e)
	return e.Error.Code
}

func TestTidakAdaPendaftaran(t *testing.T) {
	a := newApp(t)
	for _, p := range []string{"/api/register", "/api/signup", "/api/users"} {
		a.do(nil, "POST", p, `{"username":"budi"}`, 404)
	}
	a.do(nil, "POST", "/api/admin/users", `{"username":"budi"}`, 401)
	_, member := a.account("sinta", false)
	for _, x := range [][2]string{{"GET", ""}, {"POST", ""}, {"PATCH", "/1"}, {"DELETE", "/1"}} {
		if c := code(a.do(member, x[0], "/api/admin/users"+x[1], `{}`, 403)); c != "bukan_admin" {
			t.Errorf("%v: kode %q", x, c)
		}
	}
	us, _ := a.s.Users()
	if len(us) != 1 {
		t.Fatalf("ada %d akun, ingin 1", len(us))
	}
}

func TestWajibGantiPassword(t *testing.T) {
	a := newApp(t)
	_, awal, err := CreateUser(a.s, "raka", true)
	if err != nil {
		t.Fatal(err)
	}
	c := a.login("raka", awal)
	for _, x := range [][2]string{{"GET", "/api/me"}, {"GET", "/api/admin/users"}, {"POST", "/api/admin/users"}} {
		if k := code(a.do(c, x[0], x[1], `{}`, 403)); k != "wajib_ganti_password" {
			t.Errorf("%v: kode %q", x, k)
		}
	}
	a.do(c, "POST", "/api/me/password", `{"new":"pendek"}`, 400)
	a.do(c, "POST", "/api/me/password", fmt.Sprintf(`{"new":%q}`, awal), 400)
	baru := a.do(c, "POST", "/api/me/password", `{"new":"rahasia-baru-1"}`, 204).Result().Cookies()[0]
	a.do(c, "GET", "/api/me", "", 401) // sesi lama putus
	a.do(baru, "GET", "/api/admin/users", "", 200)
	a.do(nil, "POST", "/api/login", fmt.Sprintf(`{"username":"raka","password":%q}`, awal), 401)

	// Setelah itu, password sekarang wajib diisi.
	a.do(baru, "POST", "/api/me/password", `{"new":"rahasia-baru-2"}`, 400)
	a.do(baru, "POST", "/api/me/password", `{"old":"rahasia-baru-1","new":"rahasia-baru-2"}`, 204)
	a.do(a.login("raka", "rahasia-baru-2"), "POST", "/api/logout", "", 204)
}

func TestNonaktifMemutusSesi(t *testing.T) {
	a := newApp(t)
	me, admin := a.account("admin", true)
	id, member := a.account("sinta", false)
	path := fmt.Sprintf("/api/admin/users/%d", id)

	a.do(member, "GET", "/api/me", "", 200)
	a.do(admin, "PATCH", path, `{"disabled":true}`, 200)
	a.do(member, "GET", "/api/me", "", 401)
	login := `{"username":"sinta","password":"rahasia-baru-1"}`
	if k := code(a.do(nil, "POST", "/api/login", login, 403)); k != "nonaktif" {
		t.Errorf("kode %q", k)
	}
	a.do(admin, "PATCH", path, `{"disabled":false}`, 200)
	a.do(member, "GET", "/api/me", "", 401) // sesi lama tidak hidup lagi
	member = a.login("sinta", "rahasia-baru-1")

	// Reset password juga memutus sesi dan mengembalikan kewajiban ganti password.
	var out struct{ Password string }
	json.Unmarshal(a.do(admin, "PATCH", path, `{"reset_password":true}`, 200).Body.Bytes(), &out)
	a.do(member, "GET", "/api/me", "", 401)
	a.do(a.login("sinta", out.Password), "GET", "/api/me", "", 403)

	// Admin tidak bisa mengunci dirinya sendiri.
	self := fmt.Sprintf("/api/admin/users/%d", me)
	a.do(admin, "PATCH", self, `{"disabled":true}`, 400)
	a.do(admin, "PATCH", self, `{"reset_password":true}`, 400)
	a.do(admin, "DELETE", self, "", 400)
	a.do(admin, "PATCH", self, `{"daily_limit":25}`, 200)

	a.do(admin, "PATCH", path, `{"daily_limit":-1}`, 400)
	a.do(admin, "PATCH", path, `{"daily_limit":1001}`, 400)
	a.do(admin, "DELETE", path, "", 204)
	a.do(admin, "DELETE", path, "", 404)
}

func TestKuotaAkun(t *testing.T) {
	up := &upstream{handler: func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, "../openrouter/testdata/key_200.json")
	}}
	a := newApp(t, func(c *Config) { c.OpenRouter = openrouter.New("k").WithTransport(up) })
	_, admin := a.account("admin", true)
	_, member := a.account("sinta", false)
	a.do(member, "GET", "/api/admin/quota", "", 403)
	if b := a.do(admin, "GET", "/api/admin/quota", "", 200).Body.String(); b != `{"account":{"limit":1000,"used":72},"held":""}`+"\n" {
		t.Error(b)
	}
	up.down = true
	if b := a.do(admin, "GET", "/api/admin/quota", "", 200).Body.String(); b != `{"account":null,"held":""}`+"\n" {
		t.Error(b)
	}
}

func TestBuatAkun(t *testing.T) {
	a := newApp(t)
	_, admin := a.account("admin", true)
	w := a.do(admin, "POST", "/api/admin/users", `{"username":"sinta"}`, 201)
	var out struct {
		Password string
		User     store.User
	}
	json.Unmarshal(w.Body.Bytes(), &out)
	if out.User.IsAdmin || out.User.DailyLimit != 10 {
		t.Errorf("akun baru: %+v", out.User)
	}
	a.login("SINTA", out.Password) // huruf besar tetap dikenali
	a.do(admin, "POST", "/api/admin/users", `{"username":"sinta"}`, 409)
	for _, n := range []string{"", "a", "Budi", "ada spasi", "../x", strings.Repeat("a", 33)} {
		a.do(admin, "POST", "/api/admin/users", fmt.Sprintf(`{"username":%q}`, n), 400)
	}
	if b := a.do(admin, "GET", "/api/admin/users", "", 200).Body.String(); strings.Contains(b, "pbkdf2") || strings.Contains(b, out.Password) {
		t.Error("daftar akun memuat hash atau password")
	}
}

func TestPembatasLogin(t *testing.T) {
	a := newApp(t)
	a.account("sinta", false)
	var salah, ditolak atomic.Int32
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			w := httptest.NewRecorder()
			a.h.ServeHTTP(w, httptest.NewRequest("POST", "/api/login", strings.NewReader(`{"username":"sinta","password":"salah"}`)))
			switch w.Code {
			case 401:
				salah.Add(1)
			case 429:
				ditolak.Add(1)
			}
		})
	}
	wg.Wait()
	if salah.Load() != 5 || ditolak.Load() != 7 {
		t.Fatalf("diperiksa %d, ditolak %d; ingin 5 dan 7", salah.Load(), ditolak.Load())
	}
	a.do(nil, "POST", "/api/login", `{"username":"sinta","password":"rahasia-baru-1"}`, 429)
	a.do(nil, "POST", "/api/login", `{"username":"lain","password":"x"}`, 401)

	synctest.Test(t, func(t *testing.T) {
		l := newLimiter()
		for range maxAttempts {
			l.take("k")
		}
		time.Sleep(window - time.Second)
		if l.take("k") {
			t.Error("terbuka sebelum 15 menit")
		}
		time.Sleep(time.Second)
		if !l.take("k") {
			t.Error("masih tertutup setelah 15 menit")
		}
	})
}

func TestAlamatKlien(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.1:55"
	r.Header.Set("X-Forwarded-For", "1.1.1.1, 2.2.2.2")
	for proxy, want := range map[bool]string{false: "10.0.0.1", true: "2.2.2.2"} {
		if got := (&server{Config: Config{BehindProxy: proxy}}).clientIP(r); got != want {
			t.Errorf("proxy=%v: %s, ingin %s", proxy, got, want)
		}
	}
}

func TestCookieDanCSRF(t *testing.T) {
	a := newApp(t, func(c *Config) { c.SecureCookies = true })
	_, c := a.account("raka", true)
	if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteStrictMode {
		t.Errorf("cookie tidak aman: %+v", c)
	}
	r := httptest.NewRequest("POST", "/api/admin/users", strings.NewReader(`{"username":"budi"}`))
	r.AddCookie(c)
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	w := httptest.NewRecorder()
	a.h.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Errorf("request lintas situs: status %d", w.Code)
	}
}

func TestHalaman(t *testing.T) {
	a := newApp(t)
	for _, p := range []string{"/", "/admin"} {
		if w := a.do(nil, "GET", p, "", 200); !strings.Contains(w.Body.String(), "<!doctype html>") || w.Header().Get("Content-Security-Policy") == "" {
			t.Errorf("%s: %s", p, w.Body)
		}
	}
	a.do(nil, "GET", "/assets/tidak-ada.js", "", 404)
	a.do(nil, "GET", "/api/tidak-ada", "", 404)
}

func TestKeyTidakBocor(t *testing.T) {
	const canary = "sk-or-v1-kenari-tidak-boleh-terlihat"
	var out bytes.Buffer
	log.SetOutput(&out)
	defer log.SetOutput(os.Stderr)

	// OpenRouter palsu yang selalu gagal, supaya pesan error-nya masuk log.
	up := &upstream{handler: func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+canary {
			t.Error("key tidak sampai ke OpenRouter")
		}
		w.WriteHeader(500)
	}}
	a := newApp(t, func(c *Config) { c.OpenRouter = openrouter.New(canary).WithTransport(up) })
	id, admin := a.account("admin", true)
	reqs := [][3]string{{"GET", "/", ""}, {"GET", "/api/me", ""}, {"GET", "/api/admin/users", ""}, {"GET", "/api/admin/quota", ""}, {"POST", "/api/admin/users", "{"}, {"PATCH", fmt.Sprintf("/api/admin/users/%d", id), `{"daily_limit":5}`}, {"GET", "/api/x", ""}}
	send := func() {
		for _, x := range reqs {
			r := httptest.NewRequest(x[0], x[1], strings.NewReader(x[2]))
			r.AddCookie(admin)
			w := httptest.NewRecorder()
			a.h.ServeHTTP(w, r)
			fmt.Fprintln(&out, w.Header(), w.Body)
		}
	}
	send()
	up.down = true // juga jalur error jaringan
	send()
	if !strings.Contains(out.String(), "openrouter 500") {
		t.Error("jalur error OpenRouter tidak terpicu")
	}
	a.s.Close() // memaksa jalur error 500 dan log-nya
	send()
	if !strings.Contains(out.String(), "database is closed") {
		t.Error("jalur error tidak terpicu")
	}
	if strings.Contains(out.String(), canary) {
		t.Error("key muncul di respons atau log")
	}
	err := fs.WalkDir(ui.Dist(), ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := fs.ReadFile(ui.Dist(), p)
		if bytes.Contains(b, []byte("sk-or-")) || bytes.Contains(b, []byte("OPENROUTER_API_KEY")) {
			t.Errorf("%s memuat key atau namanya", p)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
}
