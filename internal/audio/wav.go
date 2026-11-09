// Package audio menulis dan memeriksa PCM 16-bit mono sebagai WAV.
package audio

import (
	"bytes"
	"encoding/binary"
	"time"
)

// WAV menambahkan header 44 byte di depan pcm.
func WAV(pcm []byte, rate int) []byte {
	return append(header(int64(len(pcm)), rate), pcm...)
}

const HeaderSize = 44

// header membuat header untuk n byte PCM.
func header(n int64, rate int) []byte {
	b := make([]byte, 0, HeaderSize)
	b = append(b, "RIFF"...)
	b = binary.LittleEndian.AppendUint32(b, uint32(36+n))
	b = append(b, "WAVEfmt "...)
	b = binary.LittleEndian.AppendUint32(b, 16)
	b = binary.LittleEndian.AppendUint16(b, 1) // PCM
	b = binary.LittleEndian.AppendUint16(b, 1) // mono
	b = binary.LittleEndian.AppendUint32(b, uint32(rate))
	b = binary.LittleEndian.AppendUint32(b, uint32(rate*2))
	b = binary.LittleEndian.AppendUint16(b, 2)
	b = binary.LittleEndian.AppendUint16(b, 16)
	b = append(b, "data"...)
	return binary.LittleEndian.AppendUint32(b, uint32(n))
}

// ReadHeader mengembalikan jumlah byte PCM setelah header b. Hanya header yang sama persis
// dengan buatan WAV yang diterima, supaya ukuran dan lamanya pasti benar.
func ReadHeader(b []byte, rate int) (n int64, ok bool) {
	if len(b) != HeaderSize {
		return 0, false
	}
	n = int64(binary.LittleEndian.Uint32(b[HeaderSize-4:]))
	return n, n > 0 && n%2 == 0 && bytes.Equal(b, header(n, rate))
}

// Length menghitung lama putar pcm.
func Length(pcm []byte, rate int) time.Duration {
	return time.Duration(len(pcm)/2) * time.Second / time.Duration(rate)
}
