// Package fish membaca pustaka suara publik Fish Audio. Tidak ada key atau data akun yang dikirim.
package fish

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	pageSize  = 20
	maxJSON   = 4 << 20
	maxSample = 8 << 20
)

var (
	ErrNotFound = errors.New("suara tidak ada di pustaka")
	ErrNoSample = errors.New("suara tidak punya contoh")
	idRE        = regexp.MustCompile(`^[0-9a-f]{32}$`)
)

type Client struct {
	url  string
	http *http.Client
}

func New() *Client {
	return &Client{url: "https://api.fish.audio", http: &http.Client{Timeout: 20 * time.Second}}
}

// WithTransport mengganti jaringan, untuk tes.
func (c *Client) WithTransport(rt http.RoundTripper) *Client {
	return &Client{url: c.url, http: &http.Client{Timeout: c.http.Timeout, Transport: rt}}
}

type Voice struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Gender      string `json:"gender"` // female, male, atau kosong
	sample      string
}

type raw struct {
	ID          string `json:"_id"`
	Title       string
	Description string
	State       string
	Visibility  string
	Tags        []string
	Samples     []struct{ Audio string }
}

func (r raw) voice() Voice {
	v := Voice{ID: r.ID, Name: strings.Join(strings.Fields(r.Title), " "), Description: strings.Join(strings.Fields(r.Description), " ")}
	for _, g := range []string{"female", "male"} {
		if slices.Contains(r.Tags, g) {
			v.Gender = g
			break
		}
	}
	if len(r.Samples) > 0 {
		v.sample = r.Samples[0].Audio
	}
	return v
}

// Search mencari suara berbahasa Indonesia, dari yang paling sering dipakai. page mulai dari 1.
func (c *Client) Search(ctx context.Context, title, gender string, page int) (out []Voice, more bool, err error) {
	q := url.Values{"language": {"id"}, "sort_by": {"task_count"}, "page_size": {strconv.Itoa(pageSize)}, "page_number": {strconv.Itoa(page)}}
	if title != "" {
		q.Set("title", title)
	}
	if gender != "" {
		q.Set("tag", gender)
	}
	var in struct {
		Items   []raw
		HasMore bool `json:"has_more"`
	}
	if err := c.get(ctx, "/model?"+q.Encode(), &in); err != nil {
		return nil, false, err
	}
	out = []Voice{}
	for _, r := range in.Items {
		if r.State == "trained" {
			out = append(out, r.voice())
		}
	}
	return out, in.HasMore, nil
}

func (c *Client) Voice(ctx context.Context, id string) (Voice, error) {
	if !idRE.MatchString(id) {
		return Voice{}, ErrNotFound
	}
	var r raw
	if err := c.get(ctx, "/model/"+id, &r); err != nil {
		return Voice{}, err
	}
	if r.ID != id || r.State != "trained" || r.Visibility != "public" {
		return Voice{}, ErrNotFound
	}
	return r.voice(), nil
}

// Sample mengambil contoh audio (MP3) satu suara.
func (c *Client) Sample(ctx context.Context, id string) ([]byte, error) {
	v, err := c.Voice(ctx, id)
	if err != nil {
		return nil, err
	}
	u, err := url.Parse(v.sample)
	if err != nil || v.sample == "" {
		return nil, ErrNoSample
	}
	// Alamatnya berasal dari jawaban API, jadi server hanya mau membuka host milik Fish.
	if u.Scheme != "https" || !strings.HasSuffix(u.Hostname(), ".fish.audio") {
		return nil, fmt.Errorf("alamat contoh tidak dikenal: %s", u.Host)
	}
	b, err := c.fetch(ctx, u.String(), maxSample)
	if err == nil && len(b) == 0 || errors.Is(err, ErrNotFound) { // sebagian suara lama contohnya kosong
		err = ErrNoSample
	}
	return b, err
}

func (c *Client) get(ctx context.Context, path string, out any) error {
	b, err := c.fetch(ctx, c.url+path, maxJSON)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (c *Client) fetch(ctx context.Context, u string, limit int64) ([]byte, error) {
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.http.Do(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return nil, ErrNotFound
	default:
		return nil, fmt.Errorf("fish %d", res.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err == nil && int64(len(b)) > limit {
		err = errors.New("jawaban fish terlalu besar")
	}
	return b, err
}
