//go:build portaltest

package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"testing"
	"time"
)

// Somente para o portal temporário de tests/pilot-e2e.ts. O certificado existe na
// memória deste processo e o encaminhamento é restrito ao loopback da bancada.
func TestPortalTLS(t *testing.T) {
	var cfg struct {
		Port uint16
		ID   int64
		Code string
	}
	if json.NewDecoder(io.LimitReader(os.Stdin, 1024)).Decode(&cfg) != nil || cfg.Port == 0 || cfg.ID <= 0 {
		t.Fatal("bancada ausente")
	}
	dest := &url.URL{Scheme: "http", Host: fmt.Sprintf("127.0.0.1:%d", cfg.Port)}
	proxy := &httputil.ReverseProxy{
		Transport: &http.Transport{Proxy: nil},
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(dest)
			r.Out.Host = "portal.exemplo.test"
			r.Out.Header.Set("X-Forwarded-Proto", "https")
		},
	}
	srv := httptest.NewUnstartedServer(proxy)
	srv.Config.ErrorLog = log.New(io.Discard, "", 0)
	srv.StartTLS()
	defer srv.Close()
	pub, key, e := ed25519.GenerateKey(rand.Reader)
	if e != nil {
		t.Fatal(e)
	}
	who := identity{ID: cfg.ID, Server: srv.URL, Key: key}
	conn := connection{&who, offlineClient(5 * time.Second)}
	defer conn.client.CloseIdleConnections()
	body := map[string]string{"code": cfg.Code, "publicKey": base64.RawURLEncoding.EncodeToString(pub), "version": version, "platform": platform}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var response ack
	if conn.post(ctx, "pair", body, &response) == nil {
		t.Fatal("aceitou certificado sem confiança")
	}
	// A confiança do ensaio é exclusiva deste cliente. Não muda o sistema.
	pool := x509.NewCertPool()
	pool.AddCert(srv.Certificate())
	client := offlineClient(5 * time.Second)
	defer client.CloseIdleConnections()
	client.Transport.(*http.Transport).TLSClientConfig = &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}
	conn.client = client
	if e = conn.post(ctx, "pair", body, &response); e != nil || response.Mode != "network" {
		t.Fatal("pareamento HTTPS", e)
	}
	p := hostReading(ctx, settings{})
	p.ObservedAt = time.Now().UnixMilli()
	response = ack{}
	if e = conn.post(ctx, "sync", payload{Version: version, Platform: platform, Samples: []point{p}}, &response); e != nil || response.Accepted != 1 {
		t.Fatal("sinal assinado HTTPS", e)
	}
}
