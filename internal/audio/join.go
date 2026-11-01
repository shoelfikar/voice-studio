package audio

import (
	"encoding/binary"
	"io"
	"os"
)

// Joined adalah satu WAV yang disambung dari beberapa berkas buatan WAV, tanpa jeda.
type Joined struct {
	Size  int64 // ukuran seluruh berkas, termasuk header
	paths []string
	pcm   []int64
	rate  int
}

// Join memeriksa ukuran semua berkas. Sample rate semuanya harus sama dengan rate.
func Join(paths []string, rate int) (Joined, error) {
	j := Joined{Size: headerSize, paths: paths, rate: rate}
	for _, p := range paths {
		fi, err := os.Stat(p)
		if err != nil {
			return j, err
		}
		n := fi.Size() - headerSize
		j.pcm = append(j.pcm, n)
		j.Size += n
	}
	return j, nil
}

// WriteTo membaca berkas satu per satu, jadi hasil yang panjang tidak ditampung di memori.
func (j Joined) WriteTo(w io.Writer) (int64, error) {
	k, err := w.Write(header(j.Size-headerSize, j.rate))
	n := int64(k)
	for i, p := range j.paths {
		if err != nil {
			break
		}
		var m int64
		m, err = copyPCM(w, p, j.pcm[i])
		n += m
	}
	return n, err
}

func copyPCM(w io.Writer, path string, n int64) (int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	if _, err := f.Seek(headerSize, io.SeekStart); err != nil {
		return 0, err
	}
	return io.CopyN(w, f, n)
}

const peakCount = 200

// Peaks mengembalikan puncak suara di 200 potongan sama panjang, dalam persen, untuk digambar.
func Peaks(path string) ([]int, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	b = b[min(headerSize, len(b)):]
	out := make([]int, peakCount)
	total := len(b) / 2
	for i := range total {
		v := int(int16(binary.LittleEndian.Uint16(b[2*i:])))
		k := i * peakCount / total
		out[k] = max(out[k], max(v, -v)*100/(1<<15))
	}
	return out, nil
}
