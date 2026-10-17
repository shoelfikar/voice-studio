package audio

import (
	"encoding/hex"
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
