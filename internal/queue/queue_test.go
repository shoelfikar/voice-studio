package queue

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"studio-suara/internal/openrouter"
	"studio-suara/internal/store"
)

func TestMain(m *testing.M) {
	log.SetOutput(io.Discard)
	os.Exit(m.Run())
}

type env struct {
	t    *testing.T
	st   *store.Store
	db   *sql.DB
	user int64
	q    *Queue
	stop func()

	mu     sync.Mutex
	sent   []time.Duration // waktu kirim sejak awal
	active int
	peak   int
}

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// start menjalankan antrean berisi n bagian dengan waktu palsu. answer menerima urutan request, mulai 1.
func start(t *testing.T, n int, answer func(ctx context.Context, i int) (*http.Response, error)) *env {
	t.Helper()
	dir := t.TempDir()
	e := &env{t: t}
	var err error
	if e.st, err = store.Open(dir); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { e.st.Close() })
	if e.db, err = sql.Open("sqlite", filepath.Join(dir, "app.db")+"?_pragma=busy_timeout(5000)"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { e.db.Close() })
	u, err := e.st.CreateUser("raka", "x", false)
	if err != nil {
		t.Fatal(err)
	}
	e.user = u.ID
	e.exec("UPDATE users SET daily_limit = 100")
	e.exec("INSERT INTO scripts (id, user_id, title, mode, body, updated_at) VALUES ('s', ?, '', 'narasi', '', '')", u.ID)
	var ids []string
	for i := range n {
		ids = append(ids, fmt.Sprint(i))
		e.exec("INSERT INTO segments (id, script_id, position, text) VALUES (?, 's', ?, 'Halo')", ids[i], i)
	}
	if err := e.st.Enqueue(u.ID, "s", ids); err != nil {
		t.Fatal(err)
	}
	begin := time.Now()
	c := openrouter.New("k").WithTransport(transport(func(r *http.Request) (*http.Response, error) {
		e.mu.Lock()
		e.sent = append(e.sent, time.Since(begin))
		i := len(e.sent)
		e.active++
		e.peak = max(e.peak, e.active)
		e.mu.Unlock()
		defer func() {
			e.mu.Lock()
			e.active--
			e.mu.Unlock()
		}()
		return answer(r.Context(), i)
	}))
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	e.q = New(e.st, c)
	go func() {
		defer close(done)
		e.q.Run(ctx)
	}()
	e.stop = func() { cancel(); <-done }
	t.Cleanup(e.stop)
	return e
}

func (e *env) exec(q string, args ...any) {
	e.t.Helper()
	if _, err := e.db.Exec(q, args...); err != nil {
		e.t.Fatal(err)
	}
}

// want memeriksa jumlah versi per "status/alasan" dan jatah yang terpakai.
func (e *env) want(used int, want map[string]int) {
	e.t.Helper()
	rows, err := e.db.Query("SELECT rtrim(status || '/' || error, '/'), count(*) FROM takes GROUP BY 1")
	if err != nil {
		e.t.Fatal(err)
	}
	defer rows.Close()
	got := map[string]int{}
	for rows.Next() {
		var k string
		var n int
		rows.Scan(&k, &n)
		got[k] = n
	}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		e.t.Errorf("versi %v, ingin %v", got, want)
	}
	if u, _ := e.st.UserByID(e.user); u.Used != used {
		e.t.Errorf("terpakai %d, ingin %d", u.Used, used)
	}
}

// fixture menjawab dengan respons Fase 0.
func fixture(status int, file string) *http.Response {
	b, err := os.ReadFile("../openrouter/testdata/" + file)
	if err != nil {
		panic(err)
	}
	var f struct {
		Header map[string]string
		Body   json.RawMessage
	}
	if json.Unmarshal(b, &f); f.Body == nil {
		f.Body = b
	}
	r := &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(bytes.NewReader(f.Body))}
	for k, v := range f.Header {
		r.Header.Set(k, v)
	}
	return r
}

func ok() (*http.Response, error) { return fixture(200, "tts_200.json"), nil }

func minute(reset time.Duration) *http.Response {
	r := fixture(429, "429_menit.json")
	r.Header.Set("X-RateLimit-Reset", strconv.FormatInt(time.Now().Add(reset).UnixMilli(), 10))
	return r
}

func TestJedaDanBersamaan(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		e := start(t, 25, func(context.Context, int) (*http.Response, error) {
			time.Sleep(33 * time.Second)
			return ok()
		})
		time.Sleep(5 * time.Minute)
		e.want(25, map[string]int{"selesai": 25})
		if e.peak != parallel {
			t.Errorf("%d request bersamaan, ingin %d", e.peak, parallel)
		}
		for i := 1; i < len(e.sent); i++ {
			if d := e.sent[i] - e.sent[i-1]; d < gap {
				t.Errorf("request %d hanya berjarak %v", i+1, d)
			}
		}
		if e.sent[24] > 4*time.Minute {
			t.Errorf("request terakhir baru dikirim setelah %v", e.sent[24])
		}
		var rate, ms int
		var words string
		if err := e.db.QueryRow("SELECT sample_rate, duration_ms, words FROM takes LIMIT 1").Scan(&rate, &ms, &words); err != nil || rate != 44100 || ms == 0 || !json.Valid([]byte(words)) {
			t.Errorf("rate %d, %d ms, kata %s (%v)", rate, ms, words, err)
		}
	})
}

func TestBangunSaatAdaPekerjaan(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		e := start(t, 1, func(context.Context, int) (*http.Response, error) { return ok() })
		time.Sleep(time.Hour)
		if err := e.st.Enqueue(e.user, "s", []string{"0"}); err != nil {
			t.Fatal(err)
		}
		e.q.Wake()
		synctest.Wait()
		e.want(2, map[string]int{"selesai": 2})
	})
}

func Test429MenitMenunggu(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		e := start(t, 2, func(_ context.Context, i int) (*http.Response, error) {
			if i == 1 {
				return minute(40 * time.Second), nil
			}
			return ok()
		})
		time.Sleep(39 * time.Second)
		e.want(2, map[string]int{"antre": 2})
		time.Sleep(10 * time.Second)
		e.want(2, map[string]int{"selesai": 2})
		if len(e.sent) != 3 || e.sent[1] < 40*time.Second {
			t.Errorf("waktu kirim %v", e.sent)
		}
	})
	synctest.Test(t, func(t *testing.T) { // terus ditolak: menyerah setelah 3 kali, tanpa memotong jatah
		e := start(t, 1, func(context.Context, int) (*http.Response, error) { return minute(-time.Hour), nil })
		time.Sleep(time.Hour)
		e.want(0, map[string]int{"gagal/layanan": 1})
		if len(e.sent) != 3 || e.sent[1] < time.Minute {
			t.Errorf("waktu kirim %v", e.sent)
		}
	})
}

// Satu request berhasil, lalu OpenRouter menolak. Sisanya tidak boleh dikirim.
func testHold(t *testing.T, status int, file, code string) {
	t.Helper()
	synctest.Test(t, func(t *testing.T) {
		e := start(t, 10, func(_ context.Context, i int) (*http.Response, error) {
			if i == 1 {
				return ok()
			}
			return fixture(status, file), nil
		})
		time.Sleep(time.Hour)
		e.want(1, map[string]int{"selesai": 1, "tertahan/" + code: 9})
		if len(e.sent) != 2 {
			t.Errorf("%d request dikirim, ingin 2", len(e.sent))
		}
		held, err := e.st.AdminHold()
		if err != nil || (code == store.HeldAccount) != (held == "") || held != "" && held != code {
			t.Errorf("alasan untuk admin %q (%v)", held, err)
		}
	})
}

func Test429HarianMenahan(t *testing.T) {
	testHold(t, 429, "429_harian_BUATAN.json", store.HeldAccount)
}

func Test402Menahan(t *testing.T) {
	testHold(t, 402, "402_batas_key.json", store.HeldBudget)
}

func TestKeyAtauModelDitolakMenahan(t *testing.T) {
	testHold(t, 401, "504_tts.json", store.HeldKey)
	testHold(t, 404, "504_tts.json", store.HeldModel)
}

func TestKegagalan(t *testing.T) {
	for _, x := range []struct {
		code   string
		used   int
		answer func(context.Context, int) (*http.Response, error)
	}{
		{store.FailedService, 0, func(context.Context, int) (*http.Response, error) { return fixture(504, "504_tts.json"), nil }},
		{store.FailedService, 0, func(context.Context, int) (*http.Response, error) {
			return fixture(400, "400_audio_terlalu_besar.json"), nil
		}},
		{store.FailedVoice, 0, func(context.Context, int) (*http.Response, error) { return fixture(400, "400_suara_hilang.json"), nil }},
		{store.FailedService, 2, func(context.Context, int) (*http.Response, error) { return fixture(200, "504_tts.json"), nil }},
		{store.FailedService, 2, func(context.Context, int) (*http.Response, error) { return nil, errors.New("connection reset") }},
		{store.FailedNoAnswer, 2, func(ctx context.Context, _ int) (*http.Response, error) {
			<-ctx.Done()
			return nil, ctx.Err()
		}},
		{store.FailedUnreachable, 0, func(context.Context, int) (*http.Response, error) {
			return nil, &net.OpError{Op: "dial", Net: "tcp", Err: &net.DNSError{Name: "openrouter.ai"}}
		}},
	} {
		synctest.Test(t, func(t *testing.T) {
			e := start(t, 2, x.answer)
			time.Sleep(5 * time.Minute)
			e.want(x.used, map[string]int{"gagal/" + x.code: 2}) // tanpa percobaan ulang
			if len(e.sent) != 2 {
				t.Errorf("%s: %d request, ingin 2", x.code, len(e.sent))
			}
		})
	}
}

func TestSuaraDikirim(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var body []byte
		e := start(t, 0, nil)
		e.stop()
		if err := e.st.AddLibraryVoice(store.LibraryVoice{ID: "fish-1", Name: "Wanita"}); err != nil {
			t.Fatal(err)
		}
		e.exec("INSERT INTO segments (id, script_id, position, text, voice) VALUES ('x', 's', 0, 'Halo', 'fish-1')")
		if err := e.st.Enqueue(e.user, "s", []string{"x"}); err != nil {
			t.Fatal(err)
		}
		q := New(e.st, openrouter.New("k").WithTransport(transport(func(r *http.Request) (*http.Response, error) {
			body, _ = io.ReadAll(r.Body)
			return ok()
		})))
		ctx, cancel := context.WithCancel(t.Context())
		go q.Run(ctx)
		time.Sleep(time.Minute)
		cancel()
		synctest.Wait()
		if !bytes.Contains(body, []byte(`"voice":"fish-1"`)) {
			t.Errorf("isi request: %s", body)
		}
	})
}

func TestBerhentiSaatDibuat(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		e := start(t, 2, func(ctx context.Context, _ int) (*http.Response, error) {
			<-ctx.Done()
			return nil, ctx.Err()
		})
		time.Sleep(time.Second)
		e.stop()
		e.want(2, map[string]int{"dibuat": 1, "antre": 1})
		if err := e.st.Recover(); err != nil {
			t.Fatal(err)
		}
		e.want(2, map[string]int{"gagal/" + store.FailedStopped: 1, "antre": 1})
	})
}
