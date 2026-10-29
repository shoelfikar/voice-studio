package fish

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type jawab map[string]string // awal alamat -> isi

func (j jawab) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.Header.Get("Authorization") != "" {
		return nil, errors.New("key terkirim ke Fish")
	}
	for k, v := range j {
		if strings.HasPrefix(r.URL.String(), k) {
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(v))}, nil
		}
	}
	return &http.Response{StatusCode: 404, Body: http.NoBody}, nil
}

const id = "8a62f569b9e54dda88dad8560635a4ad"

func suara(ubah ...string) string {
	return strings.NewReplacer(ubah...).Replace(`{"_id":"` + id + `","title":" Wanita  Indonesia","description":"","state":"trained","visibility":"public",
		"tags":["young","female"],"samples":[{"audio":"https://platform.r2.fish.audio/a.mp3"}]}`)
}

func TestCari(t *testing.T) {
	c := New().WithTransport(jawab{"https://api.fish.audio/model?language=id&page_number=2&page_size=20&sort_by=task_count&tag=female&title=ibu+muda": `{"has_more":true,"items":[` + suara() + `,` + suara("trained", "training") + `]}`})
	got, more, err := c.Search(t.Context(), "ibu muda", "female", 2)
	if err != nil || !more || len(got) != 1 || got[0].ID != id || got[0].Name != "Wanita Indonesia" || got[0].Gender != "female" {
		t.Errorf("%+v %v %v", got, more, err)
	}
}

func TestContoh(t *testing.T) {
	const model, audio = "https://api.fish.audio/model/" + id, "https://platform.r2.fish.audio/a.mp3"
	for nama, x := range map[string]struct {
		id   string
		j    jawab
		want error
	}{
		"ada":            {id, jawab{model: suara(), audio: "mp3"}, nil},
		"contoh kosong":  {id, jawab{model: suara(), audio: ""}, ErrNoSample},
		"contoh hilang":  {id, jawab{model: suara()}, ErrNoSample},
		"tanpa contoh":   {id, jawab{model: suara(`{"audio":"https://platform.r2.fish.audio/a.mp3"}`, "")}, ErrNoSample},
		"dihapus":        {id, jawab{}, ErrNotFound},
		"tidak publik":   {id, jawab{model: suara("public", "private"), audio: "mp3"}, ErrNotFound},
		"ID aneh":        {"../model", jawab{"https://": suara()}, ErrNotFound},
		"host lain":      {id, jawab{model: suara("platform.r2.fish.audio", "169.254.169.254"), "https://169": "x"}, errAny},
		"host mirip":     {id, jawab{model: suara("platform.r2.fish.audio", "jahatfish.audio"), "https://jahat": "x"}, errAny},
		"tanpa enkripsi": {id, jawab{model: suara("https://", "http://"), "http://": "x"}, errAny},
	} {
		b, err := New().WithTransport(x.j).Sample(t.Context(), x.id)
		if x.want == errAny && err == nil || x.want != errAny && !errors.Is(err, x.want) || err == nil && string(b) != "mp3" {
			t.Errorf("%s: %q %v", nama, b, err)
		}
	}
}

var errAny = errors.New("error apa pun")
