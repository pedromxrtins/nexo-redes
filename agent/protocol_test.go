package main

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func TestEndpointRestartAndInventory(t *testing.T) {
	var mu sync.Mutex
	var pub []byte
	batches := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		data, e := io.ReadAll(r.Body)
		if e != nil || r.Method != "POST" {
			w.WriteHeader(400)
			return
		}
		if r.URL.Path == "/agent/v1/pair" {
			var input map[string]string
			if json.Unmarshal(data, &input) != nil || pub != nil {
				w.WriteHeader(401)
				return
			}
			pub, e = base64.RawURLEncoding.DecodeString(input["publicKey"])
			if e != nil || len(pub) != ed25519.PublicKeySize {
				w.WriteHeader(400)
				return
			}
			fmt.Fprint(w, `{"mode":"endpoint","heartbeat":60}`)
			return
		}
		signed := []byte("POST /agent/v1/sync\n42\n" + r.Header.Get("X-Agent-Time") + "\n" + r.Header.Get("X-Agent-Nonce") + "\n")
		sig, e := base64.RawURLEncoding.DecodeString(r.Header.Get("X-Agent-Signature"))
		if e != nil || !ed25519.Verify(pub, append(signed, data...), sig) {
			w.WriteHeader(401)
			return
		}
		var input payload
		if json.Unmarshal(data, &input) != nil || input.Platform != platform || len(input.Samples) != 1 {
			w.WriteHeader(422)
			return
		}
		item := input.Samples[0]
		if item.UID != "self" || item.State != "up" || item.Metrics["ramGB"] <= 0 || len(item.Capabilities) == 0 {
			w.WriteHeader(422)
			return
		}
		if item.ObservedAt <= 0 || item.Facts["os"] == "" && item.Facts["build"] == "" {
			w.WriteHeader(422)
			return
		}
		batches++
		fmt.Fprint(w, `{"mode":"endpoint","heartbeat":60,"accepted":1,"jobs":[]}`)
	}))
	defer server.Close()
	// A pasta é criada pelo instalador com as permissões do sistema atual.
	dir := t.TempDir() + "/runtime"
	if e := prepareDirectory(dir); e != nil {
		t.Fatal(e)
	}
	if e := enroll(context.Background(), dir, server.URL, "42."+strings.Repeat("z", 43)); e != nil {
		t.Fatal(e)
	}
	writeJSON(t, dir, "agent.json", settings{QueueMB: 16, Inventory: true, Software: true})
	for i := 0; i < 2; i++ {
		if e := run([]string{"once", "--data", dir}); e != nil {
			t.Fatal(e)
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if batches != 2 {
		t.Fatal(batches)
	}
}
