// Package script memecah naskah menjadi bagian dan memeriksa tag ekspresinya.
package script

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

const MaxRunes = 20_000

// Part adalah satu bagian naskah, yaitu satu request.
type Part struct {
	Text  string // tag yang terpotong sudah ditutup dan dibuka lagi
	Start int    // posisi byte di naskah
	End   int
	Turn  int // giliran dialog, mulai 0
}

var (
	tagRE = regexp.MustCompile(`</?(?:whisper|emphasis|soft|fast|slow|stress|forceful)>`)
	cueRE = regexp.MustCompile(`\[[^\[\]\n]{1,200}\]`)
	empty = regexp.MustCompile(`<whisper></whisper>|<emphasis></emphasis>|<soft></soft>|<fast></fast>|<slow></slow>|<stress></stress>|<forceful></forceful>`)
)

// Limit adalah ukuran bagian terbesar dalam karakter. Lebih dari ini, respons OpenRouter
// melewati 10 MiB atau Fish kehabisan waktu (E7).
func Limit(speed float64) int { return int(800 * min(1, speed)) }

// pair adalah tag berpasangan: <slow> dimulai di start dan </slow> dimulai di out.
type pair struct {
	name       string
	start, out int
}

// pairs mengembalikan tag yang berpasangan benar, dan posisi tag yang tidak punya pasangan.
// Tag di dalam tag yang sama dianggap tanpa pasangan, jadi tumpukannya paling dalam tujuh.
func pairs(text string) (ps []pair, lone [][]int) {
	var open [][]int
	name := func(m []int) string { return strings.Trim(text[m[0]:m[1]], "</>") }
	for _, m := range tagRE.FindAllStringIndex(text, -1) {
		if text[m[0]+1] != '/' {
			if slices.ContainsFunc(open, func(o []int) bool { return name(o) == name(m) }) {
				lone = append(lone, m)
			} else {
				open = append(open, m)
			}
			continue
		}
		i := len(open) - 1
		for i >= 0 && name(open[i]) != name(m) {
			i--
		}
		if i < 0 {
			lone = append(lone, m)
			continue
		}
		lone = append(lone, open[i+1:]...) // dibuka di dalam, tetapi tidak ditutup di dalam
		ps = append(ps, pair{name(m), open[i][0], m[0]})
		open = open[:i]
	}
	lone = append(lone, open...)
	slices.SortFunc(ps, func(a, b pair) int { return a.start - b.start })
	slices.SortFunc(lone, func(a, b []int) int { return a[0] - b[0] })
	return ps, lone
}

// cut adalah tempat naskah boleh dipotong: bagian berakhir di end dan berikutnya mulai di next.
type cut struct{ end, next, rank int }

const (
	word = iota
	sentence
	paragraph
)

type splitter struct {
	text  string
	limit int
	pairs []pair
	cuts  []cut
	keep  []string
}

// Split memecah naskah di batas paragraf, lalu kalimat, lalu kata. Teks di keep, yaitu bagian
// yang sudah punya audio, dipertahankan batasnya selama masih utuh di naskah, supaya suntingan
// di satu tempat tidak menggeser semua bagian sesudahnya.
func Split(text string, limit int, keep []string) []Part {
	s := splitter{text: text, limit: limit}
	s.pairs, _ = pairs(text)
	for _, k := range keep {
		if k != "" && utf8.RuneCountInString(k) <= limit {
			s.keep = append(s.keep, k)
		}
	}
	s.findCuts()
	var out []Part
	pos := len(text) - len(strings.TrimLeftFunc(text, unicode.IsSpace))
	for pos < len(text) {
		c := s.next(pos)
		if t := s.render(pos, c.end); t != "" {
			out = append(out, Part{Text: t, Start: pos, End: c.end})
		}
		pos = c.next
	}
	return out
}

func (s *splitter) findCuts() {
	cues := cueRE.FindAllStringIndex(s.text, -1)
	for i := 0; i < len(s.text); {
		r, n := utf8.DecodeRuneInString(s.text[i:])
		if !unicode.IsSpace(r) {
			i += n
			continue
		}
		for len(cues) > 0 && cues[0][1] <= i {
			cues = cues[1:]
		}
		if len(cues) > 0 && cues[0][0] < i { // spasi di dalam [arahan panjang]
			i = cues[0][1]
			continue
		}
		c := cut{end: i, rank: word}
		rest := strings.TrimLeftFunc(s.text[i:], unicode.IsSpace)
		c.next = len(s.text) - len(rest)
		if strings.Contains(s.text[i:c.next], "\n") {
			c.rank = paragraph
		} else if endsSentence(s.text[:i]) {
			c.rank = sentence
		}
		s.cuts = append(s.cuts, c)
		i = c.next
	}
	if len(s.cuts) == 0 || s.cuts[len(s.cuts)-1].next < len(s.text) {
		s.cuts = append(s.cuts, cut{len(s.text), len(s.text), paragraph})
	}
}

func endsSentence(s string) bool {
	for ok := true; ok; {
		s, ok = cutTag(strings.TrimRight(s, `"'”’»)]`))
	}
	r, _ := utf8.DecodeLastRuneInString(s)
	return strings.ContainsRune(".!?…。！？", r)
}

// next memilih akhir bagian yang dimulai di pos.
func (s *splitter) next(pos int) cut {
	i, _ := slices.BinarySearchFunc(s.cuts, pos, func(c cut, p int) int {
		if c.end <= p {
			return -1
		}
		return 1
	})
	last := cut{rank: -1} // bagian lama terpanjang yang dimulai di pos
	early := last         // potongan pertama yang disusul bagian lama
	best := last          // potongan yang dipilih tanpa melihat bagian lama
	greedy := ""          // teks sampai best
	for j, c := range s.cuts[i:] {
		r := s.render(pos, c.end)
		if utf8.RuneCountInString(r) > s.limit {
			break
		}
		follows := s.keptAt(c.next, s.cuts[i+j+1:])
		// Bagian lama yang kini disambung kalimat baru di paragrafnya dianggap berubah, supaya
		// tambahannya tidak menjadi bagian kecil tersendiri.
		if (c.rank == paragraph || follows) && slices.Contains(s.keep, r) {
			last = c
		}
		if early.rank < 0 && follows {
			early = c
		}
		if c.next == len(s.text) || c.rank >= best.rank && best.next < len(s.text) {
			best, greedy = c, r
		}
	}
	if slices.Contains(s.keep, greedy) {
		return best
	}
	for _, c := range []cut{last, early, best} {
		if c.rank >= 0 {
			return c
		}
	}
	return s.hard(pos)
}

// keptAt menjawab apakah ada bagian lama yang masih utuh mulai dari pos.
func (s *splitter) keptAt(pos int, cuts []cut) bool {
	prefix, _ := s.around(pos, pos)
	for _, k := range s.keep {
		raw, found := strings.CutPrefix(k, prefix)
		for found && raw != "" {
			if end := pos + len(raw); strings.HasPrefix(s.text[pos:], raw) {
				_, exact := slices.BinarySearchFunc(cuts, end, func(c cut, e int) int { return c.end - e })
				if exact && s.render(pos, end) == k {
					return true
				}
			}
			// Tag penutup di ujungnya mungkin ditambahkan oleh render.
			if raw, found = cutTag(raw); !found {
				break
			}
		}
	}
	return false
}

// cutTag membuang satu tag di ujung s.
func cutTag(s string) (string, bool) {
	i := strings.LastIndexByte(s, '<')
	if i < 0 || !strings.HasSuffix(s, ">") || tagRE.FindString(s[i:]) != s[i:] {
		return s, false
	}
	return s[:i], true
}

// hard memotong kata yang lebih panjang dari satu bagian, tetapi tidak di tengah tag atau arahan.
func (s *splitter) hard(pos int) cut {
	prefix, _ := s.around(pos, pos)
	room := max(1, s.limit-utf8.RuneCountInString(prefix)-80) // 80: ruang untuk tujuh tag penutup
	end := pos
	for i := range s.text[pos:] {
		if room--; room < 0 {
			break
		}
		_, n := utf8.DecodeRuneInString(s.text[pos+i:])
		end = pos + i + n
	}
	for _, re := range []*regexp.Regexp{tagRE, cueRE} {
		for _, m := range re.FindAllStringIndex(s.text[pos:], -1) {
			if a, b := pos+m[0], pos+m[1]; a < end && end < b {
				if end = a; a == pos {
					end = b
				}
			}
		}
	}
	next := len(s.text) - len(strings.TrimLeftFunc(s.text[end:], unicode.IsSpace))
	return cut{end, next, word}
}

// around mengembalikan tag yang harus dibuka lagi di depan dan ditutup di belakang potongan.
func (s *splitter) around(start, end int) (before, after string) {
	for _, p := range s.pairs {
		if p.start >= end && p.start > start {
			break
		}
		if p.start < start && p.out >= start {
			before += "<" + p.name + ">"
		}
		if p.start < end && p.out >= end {
			after = "</" + p.name + ">" + after
		}
	}
	return before, after
}

func (s *splitter) render(start, end int) string {
	before, after := s.around(start, end)
	t := before + s.text[start:end] + after
	if !strings.Contains(t, "></") { // regexp jauh lebih mahal, dan ini dipanggil di setiap spasi
		return t
	}
	return empty.ReplaceAllString(t, "")
}
