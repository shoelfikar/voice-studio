// Command studio menjalankan server Studio Suara.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"studio-suara/internal/fish"
	"studio-suara/internal/openrouter"
	"studio-suara/internal/queue"
	"studio-suara/internal/store"
	"studio-suara/internal/web"
	ui "studio-suara/web"
)

const usage = `Pemakaian:
  studio [flag]                       menjalankan server
  studio [flag] admin create <nama>   membuat akun admin

Environment:
  OPENROUTER_API_KEY   key OpenRouter untuk membuat audio

Flag:
`

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	addr := flag.String("addr", "127.0.0.1:8080", "alamat server")
	data := flag.String("data", "data", "folder database dan berkas")
	cert := flag.String("tls-cert", "", "berkas sertifikat TLS")
	key := flag.String("tls-key", "", "berkas key TLS")
	proxy := flag.Bool("behind-proxy", false, "server berada di belakang proxy HTTPS yang menulis X-Forwarded-For")
	flag.Usage = func() {
		fmt.Fprint(flag.CommandLine.Output(), usage)
		flag.PrintDefaults()
	}
	flag.Parse()
	args := flag.Args()
	createAdmin := len(args) == 3 && args[0] == "admin" && args[1] == "create"
	if len(args) > 0 && !createAdmin {
		flag.Usage()
		return errors.New("perintah tidak dikenal")
	}
	if !createAdmin {
		if err := checkAddr(*addr, *cert, *key, *proxy); err != nil {
			return err
		}
	}
	st, err := store.Open(*data)
	if err != nil {
		return fmt.Errorf("membuka %s: %w", *data, err)
	}
	defer st.Close()
	if createAdmin {
		_, password, err := web.CreateUser(st, args[2], true)
		if err != nil {
			return err
		}
		fmt.Printf("Admin %s dibuat.\nPassword awal: %s\nPassword ini tidak ditampilkan lagi dan wajib diganti saat pertama masuk.\n", args[2], password)
		return nil
	}

	apiKey := os.Getenv("OPENROUTER_API_KEY")
	if apiKey == "" {
		log.Print("OPENROUTER_API_KEY belum diisi; akun bisa dikelola, tetapi audio tidak bisa dibuat")
	}
	client := openrouter.New(apiKey)
	q := queue.New(st, client)
	h, err := web.New(web.Config{Store: st, OpenRouter: client, Fish: fish.New(), Wake: q.Wake, UI: ui.Dist(), SecureCookies: *cert != "" || *proxy, BehindProxy: *proxy})
	if err != nil {
		return err
	}
	srv := &http.Server{Addr: *addr, Handler: h, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	worker := make(chan struct{})
	go func() {
		defer close(worker)
		q.Run(ctx)
	}()
	defer func() { // sebelum st.Close
		stop()
		<-worker
	}()
	done := make(chan error, 1)
	go func() {
		if *cert != "" {
			log.Printf("Studio Suara di https://%s", *addr)
			done <- srv.ListenAndServeTLS(*cert, *key)
		} else {
			log.Printf("Studio Suara di http://%s", *addr)
			done <- srv.ListenAndServe()
		}
	}()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		c, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return srv.Shutdown(c)
	}
}

// checkAddr mencegah password dan suara lewat jaringan tanpa enkripsi.
func checkAddr(addr, cert, key string, proxy bool) error {
	if (cert == "") != (key == "") {
		return errors.New("-tls-cert dan -tls-key harus diisi bersama")
	}
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("-addr: %w", err)
	}
	if cert != "" || proxy || host == "localhost" || net.ParseIP(host).IsLoopback() {
		return nil
	}
	return fmt.Errorf("%s bisa dijangkau dari luar tanpa HTTPS; isi -tls-cert dan -tls-key, atau pakai -behind-proxy bila HTTPS ditangani proxy", addr)
}
