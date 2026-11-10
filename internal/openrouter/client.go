// Package openrouter memanggil API OpenRouter lewat HTTP, hanya untuk model gratis.
package openrouter

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	speechModel     = "fish-audio/s3-pro:free"
	transcribeModel = "fish-audio/transcribe-2-pro:free"
	// Respons dengan timestamp dibatasi OpenRouter 10 MiB; sisanya ruang untuk JSON-nya.
	maxResponse = 16 << 20
)

var errPaid = errors.New("model berbayar ditolak")

type Client struct {
	key  string
	url  string
	http *http.Client
}

func New(key string) *Client {
	return &Client{key: key, url: "https://openrouter.ai/api/v1", http: &http.Client{Timeout: 2 * time.Minute}}
}

// WithTransport mengganti jaringan, untuk tes.
func (c *Client) WithTransport(rt http.RoundTripper) *Client {
	return &Client{key: c.key, url: c.url, http: &http.Client{Timeout: c.http.Timeout, Transport: rt}}
}

// Error adalah jawaban OpenRouter selain 200. Request seperti ini tidak memotong kuota harian.
type Error struct {
	Status  int
	Message string    // hanya untuk log
	Minute  bool      // batas per menit, bukan harian
	NoVoice bool      // suaranya sudah tidak ada di Fish
	Reset   time.Time // kosong bila OpenRouter tidak mengirimnya
}

func (e *Error) Error() string { return fmt.Sprintf("openrouter %d: %s", e.Status, e.Message) }

type Word struct {
	Text  string  `json:"text"`
	Start float64 `json:"start"`
	End   float64 `json:"end"`
}

type Speech struct {
	PCM   []byte // 16-bit little-endian, mono
	Rate  int
	Words []Word
}

// Voice adalah suara pustaka Fish (ID), atau tiruan dari satu contoh WAV. Kosong berarti suara bawaan.
type Voice struct {
	ID         string
	Sample     []byte
	Transcript string // isi Sample, boleh kosong
}

// Speak membuat audio.
func (c *Client) Speak(ctx context.Context, text string, voice Voice, speed float64) (Speech, error) {
	return c.speak(ctx, speechModel, text, voice, speed)
}

func (c *Client) speak(ctx context.Context, model, text string, voice Voice, speed float64) (Speech, error) {
	if !strings.HasSuffix(model, ":free") {
		return Speech{}, fmt.Errorf("%w: %s", errPaid, model)
	}
	in := map[string]any{
		"model": model, "input": text, "speed": speed,
		"response_format": "pcm", "timestamp_granularities": []string{"word"},
	}
	if voice.Sample != nil {
		ref := []any{map[string]any{"type": "input_audio", "input_audio": map[string]string{"data": "data:audio/wav;base64," + base64.StdEncoding.EncodeToString(voice.Sample)}}}
		if voice.Transcript != "" {
			ref = append(ref, map[string]string{"type": "text", "text": voice.Transcript})
		}
		in["input_references"] = ref
	} else if voice.ID != "" {
		in["voice"] = voice.ID
	}
	body, err := json.Marshal(in)
	if err != nil {
		return Speech{}, err
	}
	var out struct {
		Audio     string `json:"audio"`
		MediaType string `json:"media_type"`
		Words     []Word `json:"words"`
	}
	if err := c.do(ctx, http.MethodPost, "/audio/speech", "application/json", body, &out); err != nil {
		return Speech{}, err
	}
	kind, p, err := mime.ParseMediaType(out.MediaType)
	rate, _ := strconv.Atoi(p["rate"])
	if err != nil || kind != "audio/pcm" || rate <= 0 || p["channels"] != "1" {
		return Speech{}, fmt.Errorf("format audio tidak dikenal: %q", out.MediaType)
	}
	pcm, err := base64.StdEncoding.DecodeString(out.Audio)
	if err != nil {
		return Speech{}, fmt.Errorf("audio: %w", err)
	}
	if len(pcm) == 0 || len(pcm)%2 != 0 {
		return Speech{}, fmt.Errorf("audio kosong atau terpotong: %d byte", len(pcm))
	}
	return Speech{pcm, rate, out.Words}, nil
}

// markerRE cocok dengan penanda yang disisipkan model, misalnya <|speaker:0|>.
var markerRE = regexp.MustCompile(`\s*<\|[^|]*\|>\s*`)

// Transcribe mengubah satu berkas WAV menjadi teks. language kosong berarti dideteksi model.
func (c *Client) Transcribe(ctx context.Context, wav []byte, language string) (string, error) {
	return c.transcribe(ctx, transcribeModel, wav, language)
}

func (c *Client) transcribe(ctx context.Context, model string, wav []byte, language string) (string, error) {
	if !strings.HasSuffix(model, ":free") {
		return "", fmt.Errorf("%w: %s", errPaid, model)
	}
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	err := w.WriteField("model", model)
	if language != "" {
		err = errors.Join(err, w.WriteField("language", language))
	}
	f, ferr := w.CreateFormFile("file", "rekaman.wav")
	if err = errors.Join(err, ferr); err != nil {
		return "", err
	}
	_, err = f.Write(wav)
	if err = errors.Join(err, w.Close()); err != nil {
		return "", err
	}
	var out struct {
		Text *string `json:"text"`
	}
	if err := c.do(ctx, http.MethodPost, "/audio/transcriptions", w.FormDataContentType(), body.Bytes(), &out); err != nil {
		return "", err
	}
	if out.Text == nil {
		return "", errors.New("jawaban transkripsi tidak memuat teks")
	}
	return strings.TrimSpace(markerRE.ReplaceAllString(*out.Text, " ")), nil
}

// Quota adalah kuota harian model gratis untuk seluruh akun. Angkanya terlambat beberapa menit.
type Quota struct {
	Limit int `json:"limit"`
	Used  int `json:"used"`
}

func (c *Client) Quota(ctx context.Context) (Quota, error) {
	var out struct {
		Data struct {
			Daily *Quota `json:"free_model_daily_requests"`
		}
	}
	if err := c.do(ctx, http.MethodGet, "/key", "application/json", nil, &out); err != nil {
		return Quota{}, err
	}
	if out.Data.Daily == nil {
		return Quota{}, errors.New("jawaban /key tidak memuat kuota harian")
	}
	return *out.Data.Daily, nil
}

func (c *Client) do(ctx context.Context, method, path, contentType string, body []byte, out any) error {
	if c.key == "" {
		return &Error{Status: http.StatusUnauthorized, Message: "OPENROUTER_API_KEY belum diisi"}
	}
	r, err := http.NewRequestWithContext(ctx, method, c.url+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	r.Header.Set("Authorization", "Bearer "+c.key)
	r.Header.Set("Content-Type", contentType)
	res, err := c.http.Do(r)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, maxResponse))
	if res.StatusCode != http.StatusOK {
		return readError(res, b)
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func readError(res *http.Response, body []byte) *Error {
	var in struct {
		Error struct {
			Message  string
			Metadata struct {
				LimitSource string `json:"limit_source"`
			}
		}
	}
	json.Unmarshal(body, &in) // badan yang bukan JSON tetap menjadi Error berstatus
	e := &Error{Status: res.StatusCode, Message: in.Error.Message}
	e.Minute = e.Status == http.StatusTooManyRequests && in.Error.Metadata.LimitSource == "openrouter_free_tier_per_minute"
	e.NoVoice = e.Status == http.StatusBadRequest && strings.Contains(e.Message, "Reference not found")
	if ms, err := strconv.ParseInt(res.Header.Get("X-RateLimit-Reset"), 10, 64); err == nil {
		e.Reset = time.UnixMilli(ms)
	}
	return e
}
