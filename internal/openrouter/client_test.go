package openrouter

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"testing"
	"time"
)

// server memutar ulang satu fixture dan mencatat request terakhir.
func server(t *testing.T, status int, file string) (*Client, *http.Request, *map[string]any) {
	t.Helper()
	b, err := os.ReadFile("testdata/" + file)
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Header map[string]string
		Body   json.RawMessage
	}
	if json.Unmarshal(b, &f); f.Body == nil {
		f.Body = b
	}
	got, sent := new(http.Request), new(map[string]any)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*got = *r
		in, _ := io.ReadAll(r.Body)
		json.Unmarshal(in, sent)
		for k, v := range f.Header {
			w.Header().Set(k, v)
		}
		w.WriteHeader(status)
		w.Write(f.Body)
	}))
	t.Cleanup(s.Close)
	c := New("kunci-uji")
	c.url = s.URL
	return c, got, sent
}

func TestSpeak(t *testing.T) {
	c, r, sent := server(t, 200, "tts_200.json")
	a, err := c.Speak(t.Context(), "<slow>Halo</slow>", Voice{}, 1.2)
	if err != nil {
		t.Fatal(err)
	}
	if a.Rate != 44100 || len(a.PCM) == 0 || len(a.Words) != 8 || a.Words[7].Text != "besok" || a.Words[7].End != 4.96 {
		t.Errorf("rate %d, %d byte, kata %v", a.Rate, len(a.PCM), a.Words)
	}
	if r.Method != "POST" || r.URL.Path != "/audio/speech" || r.Header.Get("Authorization") != "Bearer kunci-uji" {
		t.Errorf("request: %s %s", r.Method, r.URL)
	}
	want := `{"input":"\u003cslow\u003eHalo\u003c/slow\u003e","model":"fish-audio/s3-pro:free","response_format":"pcm","speed":1.2,"timestamp_granularities":["word"]}`
	if b, _ := json.Marshal(sent); string(b) != want {
		t.Errorf("isi request:\n%s\ningin\n%s", b, want)
	}
	if _, err := c.Speak(t.Context(), "Halo", Voice{ID: "8a62f569"}, 1); err != nil || (*sent)["voice"] != "8a62f569" {
		t.Errorf("voice %v (%v)", (*sent)["voice"], err)
	}

	delete(*sent, "voice")
	for text, want := range map[string]string{
		"":     `[{"input_audio":{"data":"data:audio/wav;base64,UklGRg=="},"type":"input_audio"}]`,
		"Halo": `[{"input_audio":{"data":"data:audio/wav;base64,UklGRg=="},"type":"input_audio"},{"text":"Halo","type":"text"}]`,
	} {
		if _, err := c.Speak(t.Context(), "Halo", Voice{ID: "TIRUAN", Sample: []byte("RIFF"), Transcript: text}, 1); err != nil {
			t.Fatal(err)
		}
		if b, _ := json.Marshal((*sent)["input_references"]); string(b) != want || (*sent)["voice"] != nil {
			t.Errorf("contoh suara: %s, voice %v", b, (*sent)["voice"])
		}
	}
}

func TestQuota(t *testing.T) {
	c, r, _ := server(t, 200, "key_200.json")
	q, err := c.Quota(t.Context())
	if err != nil || q != (Quota{Limit: 1000, Used: 72}) || r.URL.Path != "/key" {
		t.Errorf("%+v %v %s", q, err, r.URL)
	}
}

func TestJawabanError(t *testing.T) {
	for _, x := range []struct {
		file   string
		status int
		minute bool
		reset  int64
	}{
		{"400_audio_terlalu_besar.json", 400, false, 0},
		{"400_suara_hilang.json", 400, false, 0},
		{"402_batas_key.json", 402, false, 0},
		{"429_menit.json", 429, true, 1798100580000},
		{"429_harian_BUATAN.json", 429, false, 0},
		{"504_tts.json", 504, false, 0},
	} {
		c, _, _ := server(t, x.status, x.file)
		_, err := c.Speak(t.Context(), "Halo", Voice{ID: "abc"}, 1)
		e, ok := errors.AsType[*Error](err)
		if !ok {
			t.Errorf("%s: %v", x.file, err)
			continue
		}
		if e.Status != x.status || e.NoVoice != (x.file == "400_suara_hilang.json") || e.Minute != x.minute || e.Message == "" || (x.reset == 0) != e.Reset.IsZero() || x.reset != 0 && !e.Reset.Equal(time.UnixMilli(x.reset)) {
			t.Errorf("%s: %+v", x.file, e)
		}
	}
}

func TestTolakJawabanRusak(t *testing.T) {
	for name, body := range map[string]string{
		"audio kosong":  `{"audio":"","media_type":"audio/pcm;rate=44100;channels=1"}`,
		"byte ganjil":   `{"audio":"AAAA","media_type":"audio/pcm;rate=44100;channels=1"}`,
		"bukan base64":  `{"audio":"??","media_type":"audio/pcm;rate=44100;channels=1"}`,
		"format lain":   `{"audio":"AAA=","media_type":"audio/mpeg"}`,
		"stereo":        `{"audio":"AAA=","media_type":"audio/pcm;rate=44100;channels=2"}`,
		"JSON terputus": `{"audio":"AAA`,
	} {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { io.WriteString(w, body) }))
		c := New("k")
		c.url = s.URL
		if _, err := c.Speak(t.Context(), "Halo", Voice{ID: "abc"}, 1); err == nil {
			t.Errorf("%s diterima", name)
		} else if _, ok := errors.AsType[*Error](err); ok {
			t.Errorf("%s: jawaban 200 yang rusak tetap memotong kuota, jadi bukan Error: %v", name, err)
		}
		s.Close()
	}
}

func TestTolakModelBerbayar(t *testing.T) {
	c, r, _ := server(t, 200, "tts_200.json")
	for _, m := range []string{"fish-audio/s3-pro", "fish-audio/s3-pro:free:nitro", ""} {
		if _, err := c.speak(t.Context(), m, "Halo", Voice{}, 1); !errors.Is(err, errPaid) {
			t.Errorf("%q: %v", m, err)
		}
	}
	if r.URL != nil {
		t.Error("request tetap terkirim")
	}
	if _, err := New("").Speak(t.Context(), "Halo", Voice{}, 1); err == nil {
		t.Error("key kosong diterima")
	}
}

func TestTranscribe(t *testing.T) {
	c, r, _ := server(t, 200, "stt_200.json")
	form := map[string]string{}
	c.http.Transport = capture(func(req *http.Request) {
		b, _ := io.ReadAll(req.Body)
		req.Body = io.NopCloser(bytes.NewReader(b))
		in := &http.Request{Method: "POST", Header: req.Header, Body: io.NopCloser(bytes.NewReader(b))}
		if err := in.ParseMultipartForm(1 << 20); err != nil {
			t.Error(err)
			return
		}
		clear(form)
		for k, v := range in.MultipartForm.Value {
			form[k] = v[0]
		}
		f, _, _ := in.FormFile("file")
		w, _ := io.ReadAll(f)
		form["file"] = string(w)
	})
	text, err := c.Transcribe(t.Context(), []byte("RIFF"), "id")
	if err != nil {
		t.Fatal(err)
	}
	if want := "Selamat pagi, semuanya. Hari ini kita membuka cerita lama dari pesisir utara. Kapal terakhir belum juga pulang, dan lampu mercusuar berputar pelan."; text != want {
		t.Errorf("teks %q", text)
	}
	if r.URL.Path != "/audio/transcriptions" || !reflect.DeepEqual(form, map[string]string{"model": transcribeModel, "language": "id", "file": "RIFF"}) {
		t.Errorf("%s %v", r.URL, form)
	}
	if _, err := c.Transcribe(t.Context(), []byte("RIFF"), ""); err != nil || form["language"] != "" {
		t.Errorf("bahasa otomatis: %v (%v)", form, err)
	}
	if _, err := c.transcribe(t.Context(), "fish-audio/transcribe-2-pro", nil, ""); !errors.Is(err, errPaid) {
		t.Error(err)
	}
	c, _, _ = server(t, 200, "key_200.json")
	if _, err := c.Transcribe(t.Context(), nil, ""); err == nil {
		t.Error("jawaban tanpa teks diterima")
	}
}

type capture func(*http.Request)

func (f capture) RoundTrip(r *http.Request) (*http.Response, error) {
	f(r)
	return http.DefaultTransport.RoundTrip(r)
}
