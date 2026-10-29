package script

import (
	"strings"
	"unicode/utf8"
)

const (
	MaxTurns    = 200
	MaxSpeakers = 20
	MaxName     = 40
)

// Doc adalah isi satu naskah: teks narasi di Body, atau Dialog.
type Doc struct {
	Body   string  `json:"body"`
	Voice  string  `json:"voice"` // suara narasi; kosong berarti suara bawaan
	Dialog *Dialog `json:"dialog,omitempty"`
}

type Dialog struct {
	Speakers []Speaker `json:"speakers"`
	Turns    []Turn    `json:"turns"`
}

type Speaker struct {
	Name  string `json:"name"`
	Voice string `json:"voice"`
}

type Turn struct {
	Speaker int    `json:"speaker"` // indeks di Speakers
	Text    string `json:"text"`
}

func (d Doc) Kind() string {
	if d.Dialog != nil {
		return "dialog"
	}
	return "narasi"
}

// texts mengembalikan teks tiap giliran; narasi dianggap satu giliran.
func (d Doc) texts() []string {
	if d.Dialog == nil {
		return []string{d.Body}
	}
	var out []string
	for _, t := range d.Dialog.Turns {
		out = append(out, t.Text)
	}
	return out
}

func (d Doc) Runes() (n int) {
	for _, t := range d.texts() {
		n += utf8.RuneCountInString(t)
	}
	return n
}

func (d Doc) AutoTitle() string { return Title(strings.Join(d.texts(), " ")) }

// Speaker mengembalikan nama pembicara giliran ke-turn, atau "" untuk narasi.
func (d Doc) Speaker(turn int) string {
	if d.Dialog == nil {
		return ""
	}
	return d.Dialog.Speakers[d.Dialog.Turns[turn].Speaker].Name
}

// VoiceOf mengembalikan ID suara giliran ke-turn, atau "" untuk suara bawaan.
func (d Doc) VoiceOf(turn int) string {
	if d.Dialog == nil {
		return d.Voice
	}
	return d.Dialog.Speakers[d.Dialog.Turns[turn].Speaker].Voice
}

// Split memecah tiap giliran sendiri-sendiri, jadi dua giliran tidak pernah menjadi satu request.
func (d Doc) Split(limit int, keep []string) (out []Part) {
	for i, t := range d.texts() {
		for _, p := range Split(t, limit, keep) {
			p.Turn = i
			out = append(out, p)
		}
	}
	return out
}

// Check memeriksa tiap giliran. Posisi di Problem dihitung dari awal gilirannya.
func (d Doc) Check(parts []Part) []Problem {
	out, first := []Problem{}, 0
	for i, t := range d.texts() {
		last := first
		for last < len(parts) && parts[last].Turn == i {
			last++
		}
		for _, p := range Check(t, parts[first:last]) {
			p.Turn, p.Part = i, p.Part+first
			out = append(out, p)
		}
		first = last
	}
	return out
}
