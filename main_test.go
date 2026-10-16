package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestTolakTanpaTLS(t *testing.T) {
	for _, c := range []struct {
		addr, cert, key string
		proxy, ok       bool
	}{
		{"127.0.0.1:8080", "", "", false, true},
		{"[::1]:8080", "", "", false, true},
		{"localhost:8080", "", "", false, true},
		{"0.0.0.0:8080", "", "", false, false},
		{":8080", "", "", false, false},
		{"192.168.1.5:8080", "", "", false, false},
		{"contoh.id:8080", "", "", false, false},
		{":8080", "", "", true, true},
		{":8443", "c.pem", "k.pem", false, true},
		{"127.0.0.1:8443", "c.pem", "", false, false},
	} {
		if err := checkAddr(c.addr, c.cert, c.key, c.proxy); (err == nil) != c.ok {
			t.Errorf("%+v: %v", c, err)
		}
	}
}

func TestAdminPertama(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "studio")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	data := filepath.Join(t.TempDir(), "data")
	create := func(name string) (string, error) {
		out, err := exec.Command(bin, "-data", data, "admin", "create", name).CombinedOutput()
		return string(out), err
	}
	out, err := create("raka")
	m := regexp.MustCompile(`Password awal: ([A-Z2-7]{16})\n`).FindStringSubmatch(out)
	if err != nil || m == nil {
		t.Fatalf("%v: %s", err, out)
	}
	if out, err := create("raka"); err == nil || !strings.Contains(out, "sudah dipakai") {
		t.Errorf("username ganda: %v: %s", err, out)
	}
	if db, err := os.ReadFile(filepath.Join(data, "app.db")); err != nil || strings.Contains(string(db), m[1]) {
		t.Errorf("password awal tersimpan apa adanya (%v)", err)
	}
	if out, err := exec.Command(bin, "admin", "hapus").CombinedOutput(); err == nil {
		t.Errorf("perintah salah diterima: %s", out)
	}
}
