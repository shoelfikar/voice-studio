package audio

import (
	"bytes"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"
)

func TestWAV(t *testing.T) {
	// Header acuan untuk 4 byte PCM 16-bit mono 44,1 kHz.
	want := "52494646" + "28000000" + "57415645" + "666d7420" + "10000000" + "0100" + "0100" + "44ac0000" + "88580100" + "0200" + "1000" + "64617461" + "04000000" + "01020304"
	if got := hex.EncodeToString(WAV([]byte{1, 2, 3, 4}, 44100)); got != want {
		t.Errorf("\n%s\ningin\n%s", got, want)
	}
	if d := Length(make([]byte, 44100*2*58), 44100); d != 58*time.Second {
		t.Error(d)
	}
}

func TestGabungDurasiPersis(t *testing.T) {
	dir := t.TempDir()
	var paths []string
	var pcm []byte
	for i, n := range []int{44101, 0, 1, 250_000} {
		b := make([]byte, 2*n)
		for k := range b {
			b[k] = byte(k*7 + i)
		}
		pcm = append(pcm, b...)
		paths = append(paths, filepath.Join(dir, strconv.Itoa(i)))
		if err := os.WriteFile(paths[i], WAV(b, 44100), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	j, err := Join(paths, 44100)
	var out bytes.Buffer
	if err == nil {
		_, err = j.WriteTo(&out)
	}
	if err != nil || int64(out.Len()) != j.Size || !bytes.Equal(out.Bytes(), WAV(pcm, 44100)) {
		t.Errorf("%d byte, ingin %d (%v)", out.Len(), 44+len(pcm), err)
	}
	// Berkas yang terpotong setelah ukurannya dibaca tidak boleh dianggap lengkap.
	os.Truncate(paths[3], 100)
	if _, err := j.WriteTo(io.Discard); err == nil {
		t.Error("berkas terpotong diterima")
	}
}

func TestPeaks(t *testing.T) {
	b := make([]byte, 2*400)
	b[2*10], b[2*10+1] = 0x00, 0x80 // -32768, paling keras
	b[2*399+1] = 0x40               // 16384
	path := filepath.Join(t.TempDir(), "a")
	os.WriteFile(path, WAV(b, 44100), 0o600)
	p, err := Peaks(path)
	if err != nil || len(p) != 200 || p[5] != 100 || p[199] != 50 || p[0] != 0 {
		t.Errorf("%v %v", p, err)
	}
	os.WriteFile(path, WAV([]byte{0, 0x40}, 44100), 0o600)
	if p, err := Peaks(path); err != nil || p[0] != 50 {
		t.Errorf("%v %v", p, err)
	}
}
