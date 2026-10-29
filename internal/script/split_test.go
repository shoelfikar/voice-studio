package script

import (
	"fmt"
	"math/rand/v2"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func texts(parts []Part) (out []string) {
	for _, p := range parts {
		out = append(out, p.Text)
	}
	return out
}

func TestSplit(t *testing.T) {
	for _, x := range []struct {
		name, text string
		limit      int
		want       []string
	}{
		{"kosong", " \n ", 20, nil},
		{"paragraf pendek digabung", "Satu.\n\nDua.\nTiga.", 20, []string{"Satu.\n\nDua.\nTiga."}},
		{"potong di paragraf", "Satu dua.\nTiga empat. Lima.", 20, []string{"Satu dua.", "Tiga empat. Lima."}},
		{"potong di kalimat", "Satu dua tiga. Empat lima enam.", 20, []string{"Satu dua tiga.", "Empat lima enam."}},
		{"kalimat dalam kutipan", `"Satu dua?" "Tiga empat lima!"`, 20, []string{`"Satu dua?"`, `"Tiga empat lima!"`}},
		{"kalimat terlalu panjang", "satu dua tiga empat lima enam", 14, []string{"satu dua tiga", "empat lima", "enam"}},
		{"kata terlalu panjang", strings.Repeat("a", 250), 100, []string{strings.Repeat("a", 20), strings.Repeat("a", 20), strings.Repeat("a", 20), strings.Repeat("a", 20), strings.Repeat("a", 20), strings.Repeat("a", 20), strings.Repeat("a", 20), strings.Repeat("a", 20), strings.Repeat("a", 100-10)}},
		{"tag terpotong", "<slow>satu dua tiga empat lima</slow> enam", 28, []string{"<slow>satu dua tiga</slow>", "<slow>empat lima</slow> enam"}},
		{"tag bertumpuk", "<slow><soft>satu dua</soft> tiga</slow>", 33, []string{"<slow><soft>satu</soft></slow>", "<slow><soft>dua</soft></slow>", "<slow>tiga</slow>"}},
		{"arahan tidak disalin dan tidak terpotong", "[sangat gembira] satu dua", 22, []string{"[sangat gembira] satu", "dua"}},
		{"spasi di dalam arahan bukan tempat potong", "satu dua [sangat gembira] tiga", 17, []string{"satu dua", "[sangat gembira]", "tiga"}},
		{"emoji dihitung satu", "😀😀😀 😀😀", 6, []string{"😀😀😀 😀😀"}},
		{"tag tanpa pasangan dibiarkan", "<slow>satu dua\ntiga", 14, []string{"<slow>satu dua", "tiga"}},
	} {
		if got := texts(Split(x.text, x.limit, nil)); !reflect.DeepEqual(got, x.want) {
			t.Errorf("%s:\n%q\ningin\n%q", x.name, got, x.want)
		}
	}
}

// words menghapus spasi dan tag yang boleh ditambahkan pemecah.
func words(s string) string {
	return regexp.MustCompile(`\s|</?[a-z]+>`).ReplaceAllString(s, "")
}

func acak(r *rand.Rand, n int) string {
	pieces := []string{"rumah ", "laut. ", "😀 ", "\n\n", "[sangat gembira] ", "<slow>", "</slow>", "<soft>", "</soft>", "\"Ya?\" ", "é", strings.Repeat("x", 500) + " ", "malam, "}
	var b strings.Builder
	for b.Len() < n {
		p := pieces[r.IntN(len(pieces))]
		if len(p) > 100 && r.IntN(20) > 0 {
			continue
		}
		b.WriteString(p)
	}
	return b.String()
}

func TestPotonganUtuh(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	for range 300 {
		text, limit := acak(r, 6000), 400+r.IntN(401)
		parts := Split(text, limit, nil)
		if got := words(strings.Join(texts(parts), "")); got != words(text) {
			t.Fatalf("isi naskah berubah:\n%q\n%q", text, got)
		}
		for i, p := range parts {
			if n := utf8.RuneCountInString(p.Text); n > limit {
				t.Fatalf("bagian %d berisi %d karakter, batasnya %d", i, n, limit)
			}
			if strings.TrimSpace(text[p.Start:p.End]) != text[p.Start:p.End] || i > 0 && p.Start < parts[i-1].End {
				t.Fatalf("posisi bagian %d salah", i)
			}
			if _, lone := pairs(p.Text); len(lone) > 0 {
				if _, l := pairs(text); len(l) == 0 {
					t.Fatalf("tag bagian %d rusak: %q", i, p.Text)
				}
			}
		}
		// Memecah lagi dengan semua bagian yang sudah ada memberi hasil yang sama.
		if again := texts(Split(text, limit, texts(parts))); !reflect.DeepEqual(again, texts(parts)) {
			for i := range parts {
				if i >= len(again) || again[i] != parts[i].Text {
					t.Fatalf("tidak stabil di bagian %d:\n%q\n%q\nlalu %q", i, again[i], parts[i].Text, parts[min(i+1, len(parts)-1)].Text)
				}
			}
		}
	}
}

func TestSuntinganTidakMenggeserBagianLain(t *testing.T) {
	var b strings.Builder
	for i := range 40 {
		fmt.Fprintf(&b, "Paragraf %d. %s\n\n", i, strings.Repeat("kata biasa ", 20))
	}
	text := "<soft>" + strings.TrimSpace(b.String()) + "</soft>"
	old := texts(Split(text, 800, nil))
	for name, edit := range map[string][2]string{
		"menambah": {"Paragraf 5.", "Paragraf 5. Tambahan yang cukup panjang. " + strings.Repeat("baru lagi ", 40)},
		"memendek": {"Paragraf 5. " + strings.Repeat("kata biasa ", 20), "Pendek."},
	} {
		now := texts(Split(strings.Replace(text, edit[0], edit[1], 1), 800, old))
		same := map[string]bool{}
		for _, p := range now {
			same[p] = true
		}
		lost := 0
		for _, p := range old {
			if !same[p] {
				lost++
			}
		}
		if lost != 1 {
			t.Errorf("%s satu paragraf mengubah %d bagian lama, ingin 1", name, lost)
		}
	}
}

func TestNaskahPanjangCepat(t *testing.T) {
	r := rand.New(rand.NewPCG(3, 4))
	for name, text := range map[string]string{
		"biasa":         acak(r, 40000),
		"huruf tunggal": strings.Repeat("a ", 10000),
		"tag bertumpuk": strings.Repeat("<slow>", 3000) + "a" + strings.Repeat("</slow>", 3000),
	} {
		text = string([]rune(text)[:min(MaxRunes, utf8.RuneCountInString(text))])
		start := time.Now()
		parts := Split(text, 400, nil)
		Check(text, Split(text, 400, texts(parts)))
		if d := time.Since(start); d > 10*time.Second {
			t.Errorf("%s: %v untuk %d bagian", name, d, len(parts))
		} else {
			t.Logf("%s: %v, %d bagian", name, d, len(parts))
		}
	}
}

func TestLimit(t *testing.T) {
	for speed, want := range map[float64]int{0.5: 400, 1: 800, 2: 800} {
		if got := Limit(speed); got != want {
			t.Errorf("kecepatan %v: %d, ingin %d", speed, got, want)
		}
	}
}

func TestCheck(t *testing.T) {
	for _, x := range []struct {
		text string
		want []Problem
	}{
		{"<slow>Halo</slow> [ceria] dunia <b>", []Problem{}},
		{"😀 <slow>Halo", []Problem{{Unclosed, "slow", 0, 0, 3, 9}}},
		{"Halo</soft>", []Problem{{Unopened, "soft", 0, 0, 4, 11}}},
		{"<slow>a <soft>b</slow> c</soft>", []Problem{{Unclosed, "soft", 0, 0, 8, 14}, {Unopened, "soft", 1, 0, 24, 31}}},
		{"<slow>a <slow>b</slow>", []Problem{{Unclosed, "slow", 0, 0, 8, 14}}},
		{"Satu dua tiga.\n<|speaker:1|>Empat", []Problem{{Forbidden, "", 1, 0, 15, 28}}},
		{"Satu dua tiga empat lima.\n<slow>[tertawa]</slow> …", []Problem{{NoWords, "", 1, 0, 26, 50}}},
	} {
		if got := Check(x.text, Split(x.text, 28, nil)); !reflect.DeepEqual(got, x.want) {
			t.Errorf("%q:\n%+v\ningin\n%+v", x.text, got, x.want)
		}
	}
}

func TestDialog(t *testing.T) {
	d := Doc{Dialog: &Dialog{
		Speakers: []Speaker{{Name: "Raka"}, {Name: "Sinta"}},
		Turns:    []Turn{{0, "Satu."}, {1, " \n"}, {1, "Dua. " + strings.Repeat("isi panjang ", 5)}, {0, "Halo <slow>tiga"}, {0, "Empat."}},
	}}
	parts := d.Split(40, nil)
	var turns []int
	for _, p := range parts {
		turns = append(turns, p.Turn)
	}
	// Giliran pendek tidak digabung, giliran kosong dilewati, dan giliran panjang dipecah.
	if want := []int{0, 2, 2, 2, 3, 4}; !reflect.DeepEqual(turns, want) {
		t.Fatalf("giliran %v, ingin %v", turns, want)
	}
	if got, want := d.Check(parts), []Problem{{Unclosed, "slow", 4, 3, 5, 11}}; !reflect.DeepEqual(got, want) {
		t.Errorf("%+v, ingin %+v", got, want)
	}
	if d.Speaker(2) != "Sinta" || d.Runes() != 5+2+65+15+6 || !strings.HasPrefix(d.AutoTitle(), "Satu. Dua. isi") {
		t.Errorf("%q %d %q", d.Speaker(2), d.Runes(), d.AutoTitle())
	}
}

func TestTitle(t *testing.T) {
	for in, want := range map[string]string{
		"[ceria] <slow>Selamat</slow>\npagi": "Selamat pagi",
		"":                                   "Naskah tanpa judul",
		strings.Repeat("kata ", 30):          "kata kata kata kata kata kata kata kata kata kata kata kata…",
	} {
		if got := Title(in); got != want {
			t.Errorf("%q, ingin %q", got, want)
		}
	}
}
