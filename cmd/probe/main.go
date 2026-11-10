// Command probe menjalankan eksperimen Fase 0 terhadap OpenRouter.
// Pemakaian: go run ./cmd/probe kunci|e4|e5|e6|e6c|e7|e9s|e10|e10b|e10c|e8|e12 ...
// Bahan uji dibuat dengan say dan ffmpeg, jadi alat ini hanya untuk komputer pengembang.
package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	api  = "https://openrouter.ai/api/v1"
	tts  = "fish-audio/s3-pro:free"
	stt  = "fish-audio/transcribe-2-pro:free"
	dir  = "hasil"
	jeda = 3100 * time.Millisecond // di bawah 20 request per menit
)

var (
	key    string
	klien  = &http.Client{Timeout: 120 * time.Second}
	kirim  time.Time
	header = []string{"Content-Type", "Retry-After", "X-Generation-Id", "X-Ratelimit-Limit", "X-Ratelimit-Remaining", "X-Ratelimit-Reset"}
)

type hasil struct {
	Nama   string            `json:"nama"`
	Status int               `json:"status"`
	Detik  float64           `json:"detik"`
	Awal   float64           `json:"detik_sampai_header"`
	Header map[string]string `json:"header"`
	Galat  string            `json:"galat,omitempty"`
	body   []byte
}

type audio struct {
	Audio     string `json:"audio"`
	MediaType string `json:"media_type"`
	Words     []struct {
		Text  string  `json:"text"`
		Start float64 `json:"start"`
		End   float64 `json:"end"`
	} `json:"words"`
}

func main() {
	var err error
	if key, err = bacaKunci(); err != nil {
		mati(err)
	}
	if err = os.MkdirAll(filepath.Join(dir, "bahan"), 0o755); err != nil {
		mati(err)
	}
	uji := map[string]func(){"kunci": kunci, "e4": e4, "e5": e5, "e6": e6, "e6c": e6c, "e7": e7, "e9s": e9s, "e10": e10, "e10b": e10b, "e10c": e10c, "e8": e8, "e12": e12}
	for _, a := range os.Args[1:] {
		f, ok := uji[a]
		if !ok {
			mati(fmt.Errorf("uji tidak dikenal: %s", a))
		}
		fmt.Println("==", a)
		f()
	}
}

func mati(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}

func bacaKunci() (string, error) {
	const nama = "OPENROUTER_API_KEY"
	if v := os.Getenv(nama); v != "" {
		return v, nil
	}
	b, err := os.ReadFile(".env")
	if err != nil {
		return "", errors.New(nama + " tidak ada di environment maupun .env")
	}
	for _, l := range strings.Split(string(b), "\n") {
		k, v, _ := strings.Cut(strings.TrimPrefix(strings.TrimSpace(l), "export "), "=")
		if strings.TrimSpace(k) == nama {
			if v = strings.Trim(strings.TrimSpace(v), `"'`); v != "" {
				return v, nil
			}
		}
	}
	return "", errors.New(".env ada, tetapi tidak memuat " + nama)
}

func minta(nama, metode, jalur, ctype string, isi []byte) hasil {
	r, err := http.NewRequest(metode, api+jalur, bytes.NewReader(isi))
	if err != nil {
		mati(err)
	}
	r.Header.Set("Authorization", "Bearer "+key)
	if ctype != "" {
		r.Header.Set("Content-Type", ctype)
	}
	h := hasil{Nama: nama, Header: map[string]string{}}
	t := time.Now()
	res, err := klien.Do(r)
	if err != nil {
		h.Galat = err.Error()
	} else {
		defer res.Body.Close()
		h.Awal = time.Since(t).Seconds()
		h.Status = res.StatusCode
		if h.body, err = io.ReadAll(io.LimitReader(res.Body, 64<<20)); err != nil {
			h.Galat = err.Error()
		}
		for _, k := range header {
			if v := res.Header.Get(k); v != "" {
				h.Header[k] = v
			}
		}
	}
	h.Detik = time.Since(t).Seconds()
	if h.Status != 200 && h.Galat == "" {
		h.Galat = potong(string(h.body), 600)
	}
	m, _ := json.MarshalIndent(h, "", " ")
	tulis(nama+".meta.json", m)
	return h
}

func atur() {
	if d := jeda - time.Since(kirim); d > 0 {
		time.Sleep(d)
	}
	kirim = time.Now()
}

func suara(nama, teks, format string, speed float64) (audio, hasil) {
	return suaraPustaka(nama, teks, format, speed, "")
}

// suaraClone mengirim contoh suara bersama teksnya; transkrip boleh kosong.
func suaraClone(nama, teks, format, contoh, transkrip string) (audio, hasil) {
	b, err := os.ReadFile(contoh)
	if err != nil {
		mati(err)
	}
	ref := []any{map[string]any{"type": "input_audio", "input_audio": map[string]string{"data": "data:audio/wav;base64," + base64.StdEncoding.EncodeToString(b)}}}
	if transkrip != "" {
		ref = append(ref, map[string]string{"type": "text", "text": transkrip})
	}
	return ucap(nama, format, map[string]any{"input": teks, "speed": 1, "input_references": ref})
}

func suaraPustaka(nama, teks, format string, speed float64, voice string) (audio, hasil) {
	isi := map[string]any{"input": teks, "speed": speed}
	if voice != "" {
		isi["voice"] = voice
	}
	return ucap(nama, format, isi)
}

func ucap(nama, format string, isi map[string]any) (audio, hasil) {
	var a audio
	isi["model"], isi["response_format"], isi["timestamp_granularities"] = gratis(tts), format, []string{"word"}
	b, _ := json.Marshal(isi)
	h := minta(nama, "POST", "/audio/speech", "application/json", b)
	if h.Status == 200 {
		tulis(nama+".json", h.body)
		if err := json.Unmarshal(h.body, &a); err != nil {
			h.Galat = "bukan JSON: " + err.Error()
			return a, h
		}
		raw, err := base64.StdEncoding.DecodeString(a.Audio)
		if err != nil {
			h.Galat = err.Error()
		}
		tulis(nama+"."+format, raw)
	}
	n := len(a.Words)
	fmt.Printf("%-23s %d header=%.1fs total=%.1fs %s %d kata", nama, h.Status, h.Awal, h.Detik, a.MediaType, n)
	if n > 0 {
		fmt.Printf(" akhir=%.2fs %q", a.Words[n-1].End, a.Words[n-1].Text)
	}
	if fi, err := os.Stat(filepath.Join(dir, nama+"."+format)); err == nil && h.Status == 200 {
		fmt.Printf(" %d byte", fi.Size())
	}
	fmt.Println(" ", h.Galat)
	return a, h
}

func teks(nama, berkas string, bidang map[string][]string) hasil {
	isi, err := os.ReadFile(berkas)
	if err != nil {
		mati(err)
	}
	var b bytes.Buffer
	w := multipart.NewWriter(&b)
	p, _ := w.CreateFormFile("file", filepath.Base(berkas))
	p.Write(isi)
	w.WriteField("model", gratis(stt))
	for k, v := range bidang {
		for _, x := range v {
			w.WriteField(k, x)
		}
	}
	w.Close()
	h := minta(nama, "POST", "/audio/transcriptions", w.FormDataContentType(), b.Bytes())
	if h.Status == 200 {
		tulis(nama+".json", h.body)
	}
	fmt.Printf("%-14s %d %5.1fs %s %s\n", nama, h.Status, h.Detik, potong(string(h.body), 260), h.Galat)
	return h
}

func gratis(m string) string {
	if !strings.HasSuffix(m, ":free") {
		mati(errors.New("model berbayar ditolak: " + m))
	}
	return m
}

func kunci() {
	h := minta("kunci-"+time.Now().Format("150405"), "GET", "/key", "", nil)
	var d struct{ Data map[string]any }
	json.Unmarshal(h.body, &d)
	delete(d.Data, "label") // memuat potongan key
	b, _ := json.MarshalIndent(d.Data, "", " ")
	fmt.Println(h.Status, h.Galat, string(b))
}

const cerita = "Selamat pagi, semuanya. Hari ini kita membuka cerita lama dari pesisir utara. Kapal terakhir belum juga pulang, dan lampu mercusuar berputar pelan."

func e4() {
	wav := ucapkan("cerita", cerita)
	for _, f := range [][]string{{"wav"}, {"webm", "libopus"}, {"ogg", "libopus"}, {"mp4", "aac"}} {
		p := wav
		if f[0] != "wav" {
			p = filepath.Join(dir, "bahan", "cerita."+f[0])
			jalan("ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", f[1], p)
		}
		atur()
		teks("e4-"+f[0], p, map[string][]string{"language": {"id"}})
	}
}

func e5() {
	atur()
	teks("e5-verbose", ucapkan("cerita", cerita), map[string][]string{"language": {"id"}, "response_format": {"verbose_json"}, "timestamp_granularities[]": {"word"}})
	panjang := filepath.Join(dir, "bahan", "lima-menit.wav")
	jalan("ffmpeg", "-y", "-loglevel", "error", "-i", ucapkan("panjang", naskah(5200)), "-t", "300", panjang)
	atur()
	teks("e5-lima-menit", panjang, map[string][]string{"language": {"id"}})
}

// e9s hanya mengirim suara sintetis; rekaman orang di folder yang sama tidak disentuh.
func e9s() {
	for i := 1; i <= 5; i++ {
		nama := fmt.Sprintf("e9-sintetis-%d", i)
		wav := filepath.Join(dir, "bahan", nama+".wav")
		jalan("ffmpeg", "-y", "-loglevel", "error", "-i", filepath.Join(dir, "e9", fmt.Sprintf("sintetis-%d.wav", i)), "-ac", "1", "-ar", "16000", wav)
		atur()
		teks(nama, wav, map[string][]string{"language": {"id"}})
	}
}

const bertag = "[ceria] Selamat pagi. <whisper>Ini rahasia.</whisper> [sedih] Aku harus pergi besok."

func e6() {
	for _, f := range []string{"pcm", "mp3"} {
		atur()
		suara("e6-"+f, bertag, f, 1)
	}
}

// e7 berurutan: unduhan serentak saling berebut koneksi dan mengacaukan ukuran waktunya.
// Kasus "lambat" membungkus seluruh teks dengan <slow>, yaitu audio terpanjang yang bisa diminta pengguna.
// e6c mengulang e6 dengan suara clone. Contohnya suara sintetis: 20 detik dan 60 detik, 44,1 kHz mono.
func e6c() {
	const transkrip = "Selamat pagi. Hari ini saya ingin bercerita tentang sebuah kota kecil di tepi laut. Setiap pagi para nelayan pulang membawa ikan, dan pasar mulai ramai sebelum matahari naik."
	contoh := func(nama string, detik int) string {
		b := filepath.Join(dir, "bahan", nama+".wav")
		jalan("ffmpeg", "-y", "-loglevel", "error", "-stream_loop", "-1", "-i", ucapkan(nama+"-asli", transkrip), "-t", fmt.Sprint(detik), "-ar", "44100", "-ac", "1", "-bitexact", b)
		return b
	}
	pendek, panjang := contoh("clone-pendek", 12), contoh("clone-panjang", 60)
	atur()
	suaraClone("e6c-pcm", bertag, "pcm", pendek, transkrip)
	atur()
	suaraClone("e6c-mp3", bertag, "mp3", pendek, "")
	atur()
	suaraClone("e6c-panjang", bertag, "pcm", panjang, "")
	atur()
	suaraClone("e6c-400", naskah(400), "pcm", pendek, transkrip)
}
func e7() {
	for _, u := range []struct {
		nama   string
		n      int
		s      float64
		f      string
		lambat bool
	}{
		{"e7-800-biasa", 800, 1, "pcm", false},
		{"e7-800-lambat", 800, 1, "pcm", true},
		{"e7-400-setengah-lambat", 400, 0.5, "pcm", true},
		{"e7-2000-mp3", 2000, 1, "mp3", false},
		{"e7-4000-mp3", 4000, 1, "mp3", false},
	} {
		t := naskah(u.n)
		if u.lambat {
			t = "<slow>" + t + "</slow>"
		}
		atur()
		suara(u.nama, t, u.f, u.s)
	}
}

func e10() {
	arahan := []string{
		"[ceria] Kita berhasil sampai di puncak. [berbisik] Jangan sampai mereka dengar.",
		"[sedih] Rumah itu sudah kosong. [marah] Siapa yang mengambil surat itu?",
	}
	for i, t := range arahan {
		n := fmt.Sprintf("e10-arahan%d", i+1)
		atur()
		if _, h := suara(n, t, "mp3", 1); h.Status == 200 {
			atur()
			teks(n+"-stt", filepath.Join(dir, n+".mp3"), map[string][]string{"language": {"id"}})
		}
	}
}

// e10c mengulang tiap varian tiga kali, karena durasi teks yang sama pun berubah antar-percobaan.
func e10c() {
	var wg sync.WaitGroup
	for i, t := range []string{"Kereta malam berangkat dari stasiun tua menuju kota di tepi laut.", "Ibu menyiapkan teh hangat dan menunggu kabar dari adik di seberang pulau."} {
		for n, x := range map[string]string{"biasa": t, "slow": "<slow>" + t + "</slow>", "fast": "<fast>" + t + "</fast>"} {
			for u := 1; u <= 3; u++ {
				wg.Go(func() { suara(fmt.Sprintf("e10-kalimat%d-%s-%d", i+1, n, u), x, "mp3", 1) })
			}
		}
	}
	wg.Wait()
}

// e10b membandingkan satu <slow> untuk seluruh paragraf dengan <slow> di tiap kalimat.
func e10b() {
	kalimat := strings.SplitAfter(naskah(400), ". ")
	utuh := strings.Join(kalimat, "")
	var tiap strings.Builder
	for _, k := range kalimat {
		tiap.WriteString("<slow>" + strings.TrimSpace(k) + "</slow> ")
	}
	var wg sync.WaitGroup
	for i := 1; i <= 2; i++ {
		for n, t := range map[string]string{"biasa": utuh, "sekali": "<slow>" + utuh + "</slow>", "tiap": tiap.String()} {
			wg.Go(func() { suara(fmt.Sprintf("e10b-%s-%d", n, i), t, "mp3", 1) })
		}
	}
	wg.Wait()
}

// e12 memakai dua suara dari pustaka publik Fish lewat parameter voice, dengan teks dan tag yang sama.
func e12() {
	for n, id := range map[string]string{"wanita": "8a62f569b9e54dda88dad8560635a4ad", "pria": "248cf6d6ff744c2ba09d379de5c118ae"} {
		atur()
		suaraPustaka("e12-"+n, "[ceria] Selamat pagi, semuanya. <slow>Hari ini kita membuka sebuah cerita lama.</slow>", "mp3", 1, id)
	}
	atur()
	suaraPustaka("e12-hilang", "Halo.", "mp3", 1, "00000000000000000000000000000000") // jawaban untuk suara yang sudah dihapus
}

// e8 mengirim 30 request serentak untuk memicu batas per menit, lalu satu lagi setelah jeda.
func e8() {
	kunci()
	b, _ := json.Marshal(map[string]any{"model": gratis(tts), "input": "Halo.", "response_format": "mp3"})
	h := make([]hasil, 30)
	var wg sync.WaitGroup
	for i := range h {
		wg.Go(func() { h[i] = minta(fmt.Sprintf("e8-%02d", i+1), "POST", "/audio/speech", "application/json", b) })
	}
	wg.Wait()
	jumlah := map[int]int{}
	for _, x := range h {
		if jumlah[x.Status]++; x.Status != 200 && jumlah[x.Status] == 1 {
			fmt.Println(x.Status, x.Header, x.Galat)
		}
	}
	fmt.Println("jumlah per status:", jumlah)
	kunci()
	time.Sleep(61 * time.Second)
	x := minta("e8-setelah-jeda", "POST", "/audio/speech", "application/json", b)
	fmt.Println("setelah 61 detik:", x.Status, x.Galat)
}

// naskah membuat teks sepanjang kira-kira n huruf dengan kalimat bernomor, supaya bagian yang hilang ketahuan.
func naskah(n int) string {
	const tutup = "Demikian akhir cerita ini, terima kasih."
	isi := []string{"nelayan tua itu memperbaiki jaring di tepi dermaga", "angin membawa bau garam sampai ke halaman rumah", "seorang anak menghitung perahu yang pulang", "lampu mercusuar menyala lebih awal dari biasanya", "surat lama itu akhirnya sampai ke tangan pemiliknya"}
	var b strings.Builder
	for i := 1; ; i++ {
		k := fmt.Sprintf("Pada bagian %d, %s. ", i, isi[i%len(isi)])
		if b.Len()+len(k)+len(tutup) > n {
			return b.String() + tutup
		}
		b.WriteString(k)
	}
}

func ucapkan(nama, t string) string {
	p := filepath.Join(dir, "bahan", nama+".wav")
	if _, err := os.Stat(p); err != nil {
		jalan("say", "-v", "Damayanti", "-o", p, "--data-format=LEI16@16000", t)
	}
	return p
}

func jalan(n string, a ...string) {
	if out, err := exec.Command(n, a...).CombinedOutput(); err != nil {
		mati(fmt.Errorf("%s: %w: %s", n, err, out))
	}
}

func tulis(nama string, b []byte) {
	if err := os.WriteFile(filepath.Join(dir, nama), b, 0o600); err != nil {
		mati(err)
	}
}

func potong(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}
