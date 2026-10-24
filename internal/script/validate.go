package script

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf16"
)

const (
	Unclosed  = "belum_ditutup"
	Unopened  = "tanpa_pembuka"
	Forbidden = "token_terlarang"
	NoWords   = "tanpa_kata"
)

// Problem menandai kesalahan yang mencegah satu bagian dikirim. Start dan End dihitung dalam
// unit UTF-16, seperti posisi teks di browser.
type Problem struct {
	Code  string `json:"code"`
	Tag   string `json:"tag"`
	Part  int    `json:"part"` // mulai 0
	Turn  int    `json:"turn"` // giliran dialog, mulai 0
	Start int    `json:"start"`
	End   int    `json:"end"`
}

var forbiddenRE = regexp.MustCompile(`<\|[^\n]*?\|>`)

// Check memeriksa naskah yang sudah dipecah.
func Check(text string, parts []Part) []Problem {
	out := []Problem{}
	add := func(code, tag string, start, end int) {
		i := slices.IndexFunc(parts, func(p Part) bool { return start < p.End })
		out = append(out, Problem{Code: code, Tag: tag, Part: max(0, i), Start: start, End: end})
	}
	_, lone := pairs(text)
	for _, m := range lone {
		tag := text[m[0]:m[1]]
		if tag[1] == '/' {
			add(Unopened, strings.Trim(tag, "</>"), m[0], m[1])
		} else {
			add(Unclosed, strings.Trim(tag, "</>"), m[0], m[1])
		}
	}
	for _, m := range forbiddenRE.FindAllStringIndex(text, -1) {
		add(Forbidden, "", m[0], m[1])
	}
	for _, p := range parts {
		if words := cueRE.ReplaceAllString(tagRE.ReplaceAllString(p.Text, ""), ""); !strings.ContainsFunc(words, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) {
			add(NoWords, "", p.Start, p.End)
		}
	}
	slices.SortStableFunc(out, func(a, b Problem) int { return a.Start - b.Start })
	// Satu kali jalan: posisi sudah terurut, kecuali End yang dihitung dari Start-nya.
	pos, units := 0, 0
	for i := range out {
		p := &out[i]
		units += utf16Len(text[pos:p.Start])
		pos = p.Start
		p.Start, p.End = units, units+utf16Len(text[p.Start:p.End])
	}
	return out
}

func utf16Len(s string) (n int) {
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}

// Title mengambil judul dari kata-kata pertama naskah.
func Title(text string) string {
	words := strings.Fields(cueRE.ReplaceAllString(tagRE.ReplaceAllString(text, ""), ""))
	title := []rune(strings.Join(words, " "))
	if len(title) == 0 {
		return "Naskah tanpa judul"
	}
	if len(title) > 60 {
		return strings.TrimSpace(string(title[:59])) + "…"
	}
	return string(title)
}
