// Package web melayani API dan antarmuka Studio Suara.
package web

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"path"
	"strings"

	"studio-suara/internal/fish"
	"studio-suara/internal/openrouter"
	"studio-suara/internal/store"
)

type Config struct {
	Store         *store.Store
	OpenRouter    *openrouter.Client
	Fish          *fish.Client
	UI            fs.FS  // isi web/dist
	Wake          func() // memberi tahu antrean bahwa ada pekerjaan baru
	SecureCookies bool
	BehindProxy   bool // percaya X-Forwarded-For
}

type server struct {
	Config
	logins    *limiter
	dummyHash string
}

func New(c Config) (http.Handler, error) {
	// Dipakai saat username tidak ada, supaya lama jawabannya tidak membocorkan akun mana yang ada.
	dummy, err := HashPassword("")
	if err != nil {
		return nil, err
	}
	s := &server{Config: c, logins: newLimiter(), dummyHash: dummy}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("GET /api/me", s.user(s.me))
	mux.HandleFunc("POST /api/me/password", s.session(s.changePassword))
	mux.HandleFunc("GET /api/scripts", s.user(s.listScripts))
	mux.HandleFunc("POST /api/scripts", s.user(s.saveScript))
	mux.HandleFunc("GET /api/scripts/{id}", s.user(s.getScript))
	mux.HandleFunc("PUT /api/scripts/{id}", s.user(s.saveScript))
	mux.HandleFunc("DELETE /api/scripts/{id}", s.user(s.deleteScript))
	mux.HandleFunc("POST /api/scripts/{id}/generate", s.user(s.generate))
	mux.HandleFunc("GET /api/scripts/{id}/audio", s.user(s.scriptAudio))
	mux.HandleFunc("GET /api/segments/{id}/takes", s.user(s.listTakes))
	mux.HandleFunc("PUT /api/segments/{id}/selected-take", s.user(s.selectTake))
	mux.HandleFunc("GET /api/takes/{id}", s.user(s.takeDetail))
	mux.HandleFunc("GET /api/takes/{id}/audio", s.user(s.takeAudio))
	mux.HandleFunc("GET /api/transcripts", s.user(s.listTranscripts))
	mux.HandleFunc("POST /api/transcripts", s.user(s.createTranscript))
	mux.HandleFunc("GET /api/transcripts/{id}", s.user(s.getTranscript))
	mux.HandleFunc("PATCH /api/transcripts/{id}", s.user(s.editTranscript))
	mux.HandleFunc("DELETE /api/transcripts/{id}", s.user(s.deleteTranscript))
	mux.HandleFunc("POST /api/transcripts/{id}/retry", s.user(s.retryTranscript))
	mux.HandleFunc("GET /api/voices", s.user(s.listVoices))
	mux.HandleFunc("GET /api/voices/{id}/sample", s.user(s.voiceSample))
	mux.HandleFunc("GET /api/clones", s.user(s.listClones))
	mux.HandleFunc("POST /api/clones", s.user(s.createClone))
	mux.HandleFunc("PATCH /api/clones/{id}", s.user(s.renameClone))
	mux.HandleFunc("DELETE /api/clones/{id}", s.user(s.deleteClone))
	mux.HandleFunc("GET /api/clones/{id}/audio", s.user(s.cloneAudio))
	mux.HandleFunc("GET /api/admin/library", s.admin(s.searchLibrary))
	mux.HandleFunc("GET /api/admin/library/{id}/sample", s.admin(s.librarySample))
	mux.HandleFunc("POST /api/admin/voices", s.admin(s.addVoice))
	mux.HandleFunc("DELETE /api/admin/voices/{id}", s.admin(s.deleteVoice))
	mux.HandleFunc("GET /api/admin/users", s.admin(s.listUsers))
	mux.HandleFunc("POST /api/admin/users", s.admin(s.createUser))
	mux.HandleFunc("PATCH /api/admin/users/{id}", s.admin(s.updateUser))
	mux.HandleFunc("DELETE /api/admin/users/{id}", s.admin(s.deleteUser))
	mux.HandleFunc("GET /api/admin/quota", s.admin(s.accountQuota))
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { fail(w, 404, "tidak_ada", "Alamat ini tidak ada.") })
	mux.HandleFunc("/", s.ui)
	return headers(http.NewCrossOriginProtection().Handler(mux)), nil
}

func headers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "same-origin")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}

// ui mengirim berkas frontend; alamat halaman seperti /admin mendapat index.html.
func (s *server) ui(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "metode tidak didukung", http.StatusMethodNotAllowed)
		return
	}
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if fi, err := fs.Stat(s.UI, name); err != nil || fi.IsDir() {
		if strings.HasPrefix(name, "assets/") {
			http.NotFound(w, r)
			return
		}
		name = "index.html"
	}
	if strings.HasPrefix(name, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeFileFS(w, r, s.UI, name)
}

func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, code, message string) {
	send(w, status, map[string]any{"error": map[string]string{"code": code, "message": message}})
}

// failErr menjawab error dari store. Rinciannya hanya masuk log.
func failErr(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, store.ErrNotFound) {
		fail(w, 404, "tidak_ada", "Data ini tidak ditemukan. Mungkin sudah dihapus.")
		return
	}
	log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
	fail(w, 500, "server", "Server gagal memproses permintaan ini. Coba lagi.")
}

func read(w http.ResponseWriter, r *http.Request, v any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256<<10))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		fail(w, 400, "isian", "Isian tidak bisa dibaca.")
		return false
	}
	return true
}

func (s *server) clientIP(r *http.Request) string {
	if s.BehindProxy {
		// Hanya entri terakhir yang ditulis proxy kita; sisanya bisa dikarang klien.
		v := r.Header.Values("X-Forwarded-For")
		if len(v) > 0 {
			p := strings.Split(v[len(v)-1], ",")
			return strings.TrimSpace(p[len(p)-1])
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}
