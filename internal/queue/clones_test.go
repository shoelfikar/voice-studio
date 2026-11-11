package queue

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"studio-suara/internal/openrouter"
	"studio-suara/internal/store"
)

// tiruan mengirim satu bagian dengan suara tiruan, lalu mengembalikan isi request dan baris takes-nya.
func tiruan(t *testing.T, sebelum func(e *env, contoh string)) (sent []map[string]any, status, code, day string) {
	t.Helper()
	e := start(t, 0, nil)
	e.stop()
	v, err := e.st.CreateClone(e.user, "Raka", "Halo semua", "izin", []byte("RIFFcontoh"), 10*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	e.exec("INSERT INTO segments (id, script_id, position, text, voice) VALUES ('g', 's', 0, 'Halo', ?)", v.ID)
	if err := e.st.Enqueue(e.user, "s", []string{"g"}); err != nil {
		t.Fatal(err)
	}
	path, err := e.st.CloneFile(e.user, v.ID)
	if err != nil {
		t.Fatal(err)
	}
	sebelum(e, path)
	q := New(e.st, openrouter.New("k").WithTransport(transport(func(r *http.Request) (*http.Response, error) {
		var in map[string]any
		json.NewDecoder(r.Body).Decode(&in)
		sent = append(sent, in)
		return fixture(200, "tts_200.json"), nil
	})))
	ctx, cancel := context.WithCancel(t.Context())
	go q.Run(ctx)
	time.Sleep(time.Minute)
	cancel()
	synctest.Wait()
	if err := e.db.QueryRow("SELECT status, error, quota_day FROM takes").Scan(&status, &code, &day); err != nil {
		t.Fatal(err)
	}
	return sent, status, code, day
}

func TestContohSuaraTerkirim(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sent, status, code, _ := tiruan(t, func(*env, string) {})
		if len(sent) != 1 || status != "selesai" {
			t.Fatalf("%d request, %s %s", len(sent), status, code)
		}
		const want = `[{"input_audio":{"data":"data:audio/wav;base64,UklGRmNvbnRvaA=="},"type":"input_audio"},{"text":"Halo semua","type":"text"}]`
		if b, _ := json.Marshal(sent[0]["input_references"]); string(b) != want || sent[0]["voice"] != nil {
			t.Errorf("%s, voice %v", b, sent[0]["voice"])
		}
	})
}

// Contohnya bisa terhapus tepat setelah pekerjaannya diambil.
func TestContohSuaraHilang(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		sent, status, code, day := tiruan(t, func(_ *env, contoh string) {
			if filepath.Ext(contoh) != ".wav" || os.Remove(contoh) != nil {
				t.Fatal(contoh)
			}
		})
		if len(sent) != 0 || status != "gagal" || code != store.FailedVoice || day != "" {
			t.Errorf("%d request, %s %s, jatah %q", len(sent), status, code, day)
		}
	})
}
