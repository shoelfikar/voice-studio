package store

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// unggah membuat transkrip berisi n potongan lima menit.
func unggah(s *Store, user int64, n int) (Transcript, error) {
	var parts []Upload
	for range n {
		id, err := s.SaveUpload(strings.NewReader("RIFF"))
		if err != nil {
			return Transcript{}, err
		}
		parts = append(parts, Upload{id, 5 * time.Minute})
	}
	return s.CreateTranscript(user, "Rapat", "id", parts, n)
}

func transkrip(t *testing.T, s *Store, user int64, n int) Transcript {
	t.Helper()
	x, err := unggah(s, user, n)
	if err != nil {
		t.Fatal(err)
	}
	return x
}

func (x Transcript) keadaan() (out []string) {
	for _, p := range x.Parts {
		out = append(out, strings.TrimSuffix(p.Status+"/"+p.Error, "/"))
	}
	return out
}

func rekaman(t *testing.T, s *Store, want int) {
	t.Helper()
	if e, err := os.ReadDir(filepath.Join(s.dir, "uploads")); err != nil || len(e) != want {
		t.Errorf("%d rekaman di disk, ingin %d (%v)", len(e), want, err)
	}
}

func TestAudioSumberDihapus(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	user, _ := naskah(t, s, "raka", 5, 0)
	x := transkrip(t, s, user, 3)
	rekaman(t, s, 3)
	if p := x.Parts[2]; p.StartMS != 600_000 || p.DurationMS != 300_000 {
		t.Errorf("potongan ketiga: %+v", p)
	}
	j := claim(t, s)
	if j.Upload == "" || j.Language != "id" {
		t.Fatalf("%+v", j)
	}
	if _, err := os.Stat(j.Upload); err != nil {
		t.Error(err)
	}
	if err := s.FinishPart(j.ID, "Halo."); err != nil {
		t.Fatal(err)
	}
	rekaman(t, s, 2)

	// Server mati setelah teksnya tersimpan tetapi sebelum rekamannya terhapus.
	os.WriteFile(j.Upload, nil, 0o600)
	s.Close()
	s = open(t, dir)
	rekaman(t, s, 2)

	running := claim(t, s)
	if err := s.DeleteTranscript(user, x.ID); err != nil {
		t.Fatal(err)
	}
	rekaman(t, s, 0)
	used(t, s, user, 2) // yang masih antre dikembalikan
	if err := s.FinishPart(running.ID, "Terlambat."); !errors.Is(err, ErrNotFound) {
		t.Error(err)
	}
}

func TestTranskripJatahKurang(t *testing.T) {
	s := open(t, t.TempDir())
	user, _ := naskah(t, s, "raka", 2, 0)
	if _, err := unggah(s, user, 3); !errors.Is(err, ErrQuota) {
		t.Fatal(err)
	}
	rekaman(t, s, 0)
	used(t, s, user, 0)
	if l, err := s.Transcripts(user); err != nil || len(l) != 0 {
		t.Errorf("%v %v", l, err)
	}
}

// Rekaman dari mikrofon tidak punya salinan lain, jadi tetap disimpan saat jatah kurang.
func TestSebagianDitahan(t *testing.T) {
	s := open(t, t.TempDir())
	user, _ := naskah(t, s, "raka", 1, 0)
	var parts []Upload
	for range 2 {
		id, err := s.SaveUpload(strings.NewReader("RIFF"))
		if err != nil {
			t.Fatal(err)
		}
		parts = append(parts, Upload{id, time.Minute})
	}
	x, err := s.CreateTranscript(user, "", "", parts, 1)
	if err != nil || fmt.Sprint(x.keadaan()) != "[antre tertahan/jatah_pribadi]" {
		t.Errorf("%v (%v)", x.keadaan(), err)
	}
	rekaman(t, s, 2)
	used(t, s, user, 1)
	if l, err := s.Transcripts(user); err != nil || len(l) != 1 || l[0].Parts != 2 || l[0].Active != 1 {
		t.Errorf("%+v (%v)", l, err)
	}
}

func TestLanjutkanTranskrip(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := open(t, t.TempDir())
		user, _ := naskah(t, s, "raka", 4, 0)
		x := transkrip(t, s, user, 4)
		get := func(want ...string) Transcript {
			t.Helper()
			x, err := s.Transcript(user, x.ID)
			if err != nil || fmt.Sprint(x.keadaan()) != fmt.Sprint(want) {
				t.Errorf("%v, ingin %v (%v)", x.keadaan(), want, err)
			}
			return x
		}
		if err := s.FinishPart(claim(t, s).ID, "Satu."); err != nil {
			t.Fatal(err)
		}
		if err := s.Fail(claim(t, s), FailedNoAnswer, true); err != nil {
			t.Fatal(err)
		}
		if err := s.Hold(claim(t, s), HeldAccount); err != nil {
			t.Fatal(err)
		}
		get("selesai", "gagal/tanpa_jawaban", "tertahan/kuota_akun", "tertahan/kuota_akun")
		used(t, s, user, 2)
		if _, err := s.EditTranscript(user, x.ID, "x"); !errors.Is(err, ErrStale) {
			t.Errorf("bisa disunting sebelum selesai: %v", err)
		}
		if _, err := s.RetryParts(user, x.ID, []string{x.Parts[0].ID}); !errors.Is(err, ErrStale) {
			t.Errorf("potongan yang selesai diulang: %v", err)
		}
		if _, err := s.RetryParts(user, x.ID, []string{x.Parts[1].ID, x.Parts[2].ID, x.Parts[3].ID}); !errors.Is(err, ErrQuota) {
			t.Errorf("melewati jatah: %v", err)
		}
		used(t, s, user, 2)

		time.Sleep(24 * time.Hour)
		get("selesai", "gagal/tanpa_jawaban", "tertahan", "tertahan")
		if _, err := s.RetryParts(user, x.ID, []string{x.Parts[1].ID, x.Parts[2].ID, x.Parts[3].ID}); err != nil {
			t.Fatal(err)
		}
		used(t, s, user, 3)
		for i := range 3 {
			if err := s.FinishPart(claim(t, s).ID, fmt.Sprintf("Lagi %d.", i)); err != nil {
				t.Fatal(err)
			}
		}
		if x := get("selesai", "selesai", "selesai", "selesai"); x.Text != "Satu. Lagi 0. Lagi 1. Lagi 2." {
			t.Errorf("%q", x.Text)
		}
		if _, err := s.EditTranscript(user, x.ID, ""); err != nil {
			t.Fatal(err)
		}
		if x, err := s.Transcript(user, x.ID); err != nil || x.Text != "" {
			t.Errorf("suntingan kosong hilang: %q (%v)", x.Text, err)
		}
	})
}

// Audio dan transkripsi berbagi antrean, jatah, dan sebagian alasan penahanan.
func TestAntreanBersama(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := open(t, t.TempDir())
		user, ids := naskah(t, s, "raka", 100, 2)
		enqueue := func() {
			t.Helper()
			if err := s.Enqueue(user, "raka", ids); err != nil {
				t.Fatal(err)
			}
		}
		x := transkrip(t, s, user, 2)
		time.Sleep(time.Second)
		enqueue()
		used(t, s, user, 4)
		first, second, third := claim(t, s), claim(t, s), claim(t, s)
		if first.Upload == "" || second.Upload == "" || third.Upload != "" {
			t.Errorf("tidak sesuai urutan datang: %+v %+v %+v", first, second, third)
		}
		if err := s.Recover(); err != nil { // aplikasi berhenti saat ketiganya berjalan
			t.Fatal(err)
		}
		if x, _ = s.Transcript(user, x.ID); fmt.Sprint(x.keadaan()) != "[gagal/aplikasi_berhenti gagal/aplikasi_berhenti]" {
			t.Error(x.keadaan())
		}
		count(t, s, "gagal", 1)
		retry := func() {
			t.Helper()
			if _, err := s.RetryParts(user, x.ID, []string{x.Parts[0].ID, x.Parts[1].ID}); err != nil {
				t.Fatal(err)
			}
		}
		time.Sleep(time.Second)
		retry()

		speech := claim(t, s) // audio kedua datang lebih dulu daripada pengulangan
		if speech.Upload != "" {
			t.Fatalf("%+v", speech)
		}
		if err := s.Hold(speech, HeldBudget); err != nil {
			t.Fatal(err)
		}
		if x, _ = s.Transcript(user, x.ID); fmt.Sprint(x.keadaan()) != "[antre antre]" {
			t.Errorf("batas belanja untuk audio menahan transkripsi: %v", x.keadaan())
		}
		if code, err := s.AdminHold(); err != nil || code != HeldBudget {
			t.Errorf("%q (%v)", code, err)
		}
		time.Sleep(time.Second)
		enqueue()
		if err := s.Hold(claim(t, s), HeldKey); err != nil {
			t.Fatal(err)
		}
		if x, _ = s.Transcript(user, x.ID); fmt.Sprint(x.keadaan()) != "[tertahan/key_ditolak tertahan/key_ditolak]" {
			t.Error(x.keadaan())
		}
		count(t, s, "antre", 0)
		used(t, s, user, 3) // hanya tiga request yang sempat berjalan
	})
}
