package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func labStorage(t *testing.T) storage { return storage{t.TempDir(), randomBytes(32)} }
func localUnit(t *testing.T) *installation {
	v := &installation{q: backlog{storage: labStorage(t), Limit: 4 << 20}}
	if err := v.q.write("vault-local.bin", secret{"bancada", "exemplo", true}); err != nil {
		t.Fatal(err)
	}
	return v
}

type routerBench struct {
	sync.Mutex
	pages  map[string][]row
	writes int
	fail   int
}

func labRouter() *routerBench {
	return &routerBench{pages: map[string][]row{
		"/system/resource":    {{"board-name": "RB-A", "version": "7.20", "uptime": "1w1d2h3m12s", "cpu-load": "15", "total-memory": "102400", "free-memory": "25600"}},
		"/system/routerboard": {{"model": "RB-A", "serial-number": "LAB-001"}},
		"/interface":          {{".id": "*1", "name": "ether1", "type": "ether", "running": "true", "rx-byte": "8765"}, {".id": "*2", "name": "vpn", "type": "l2tp-out", "running": "false"}},
		"/ip/route": {
			{".id": "*1", "dst-address": "0.0.0.0/0", "gateway": "10.0.1.1", "disabled": "true", "distance": "7"},
			{".id": "*2", "dst-address": "0.0.0.0/0", "gateway": "10.0.2.1", "disabled": "true", "distance": "8"},
			{".id": "*3", "dst-address": "0.0.0.0/0", "gateway": "10.0.3.1", "dynamic": "true", "active": "true"},
		},
		"/interface/vlan": {
			{".id": "*1", "name": "admin", "interface": "bridge", "vlan-id": "111", "disabled": "true"},
			{".id": "*2", "name": "visitantes", "interface": "bridge", "vlan-id": "222", "disabled": "true"},
		},
		"/interface/wireguard": {{".id": "*A", "name": "teste", "listen-port": "51000", "disabled": "true", "private-key": "nunca-exportar"}},
	}}
}
func (b *routerBench) serve(w http.ResponseWriter, r *http.Request) {
	b.Lock()
	defer b.Unlock()
	path := strings.TrimPrefix(r.URL.Path, "/rest")
	if a, k, ok := r.BasicAuth(); !ok || a != "bancada" || k != "exemplo" {
		w.WriteHeader(401)
		return
	}
	if r.Method == "GET" {
		if r.URL.Query().Get(".proplist") == "" || strings.Contains(r.URL.RawQuery, "private-key") {
			w.WriteHeader(400)
			return
		}
		if records, ok := b.pages[path]; ok {
			json.NewEncoder(w).Encode(records)
		} else {
			fmt.Fprint(w, "[]")
		}
		return
	}
	if r.Method != "PATCH" {
		w.WriteHeader(405)
		return
	}
	b.writes++
	if b.writes == b.fail {
		w.WriteHeader(503)
		return
	}
	offset := strings.LastIndex(path, "/")
	for _, item := range b.pages[path[:offset]] {
		if item.str(".id") != path[offset+1:] {
			continue
		}
		var values map[string]string
		if json.NewDecoder(r.Body).Decode(&values) != nil || len(values) != 1 || item["disabled"] != "true" {
			w.WriteHeader(400)
			return
		}
		for k, v := range values {
			item[k] = v
		}
		json.NewEncoder(w).Encode(item)
		return
	}
	w.WriteHeader(404)
}
func dualWAN(addr string) target {
	return target{Type: "routeros", Family: "router", UID: "r1", Name: "MikroTik", Address: addr, Credential: "local", Timeout: 4, Tags: map[string]string{"recovery": "verified", "management": "confirmed", "model": "RB-A", "firmware": "7.20", "serial": "LAB-001"},
		Profiles: []profile{{ID: "bancada", Title: "Preparar duas WANs", Kind: "dual-wan", Changes: []change{
			{"route", "*1", "distance", "1"}, {"route", "*2", "distance", "2"}, {"vlan", "*1", "vlan", "10"}, {"vlan", "*2", "vlan", "20"}, {"wireguard", "*A", "port", "51820"},
		}}}}
}
func TestRouterApprovalRollbackRestore(t *testing.T) {
	for _, scenario := range []string{"sucesso", "falha", "cancelamento", "desvio", "ativado", "modelo", "sem-acesso"} {
		t.Run(scenario, func(t *testing.T) {
			b := labRouter()
			server := httptest.NewServer(http.HandlerFunc(b.serve))
			defer server.Close()
			cfg := dualWAN(server.URL)
			s := localUnit(t)
			ctx := context.Background()
			k, e := s.credential(ctx, cfg)
			if e != nil {
				t.Fatal(e)
			}
			if e := checkProfiles(cfg); e != nil {
				t.Fatal(e)
			}
			if scenario == "ativado" {
				b.pages["/ip/route"][0]["disabled"] = "false"
			}
			if scenario == "modelo" {
				cfg.Tags["model"] = "RB-B"
			}
			read := func() point {
				data, e := routerReading(ctx, cfg, k)
				if e != nil || len(data) == 0 || len(data[0].Snapshot) == 0 {
					t.Fatal(data, e)
				}
				return data[0]
			}
			initial := read()
			if initial.Metrics["vpnDown"] != 1 || initial.Metrics["memory"] != 75 || !initial.routes["10.0.3.1"] || initial.Metrics["uptime"] != 698592 {
				t.Fatal(initial.Metrics)
			}
			data, _ := json.Marshal(initial)
			if strings.Contains(string(data), "nunca-exportar") {
				t.Fatal("copiou segredo do fabricante")
			}
			before := resourceDigest(initial.Snapshot)
			ops := devicePlans(s, cfg, initial)
			if scenario == "ativado" || scenario == "modelo" {
				if len(ops) != 0 {
					t.Error("operação não permitida")
				}
				return
			}
			if len(ops) != 1 {
				t.Fatal(ops)
			}
			if scenario == "desvio" {
				b.pages["/ip/route"][1]["distance"] = "3"
			}
			if scenario == "falha" {
				b.fail = 4
			}
			calls := 0
			result := ops[0].run(ctx, func() bool { calls++; return scenario != "sem-acesso" && (scenario != "cancelamento" || calls < 4) })
			after := read()
			switch scenario {
			case "falha", "cancelamento":
				if result.state != "Revertida" || resourceDigest(after.Snapshot) != before {
					t.Fatal(result)
				}
			case "desvio":
				if result.state != "Recusada" || b.writes != 0 {
					t.Fatal(result)
				}
			case "sem-acesso":
				if result.state != "Cancelada" || b.writes != 0 {
					t.Fatal(result)
				}
			case "sucesso":
				if result.state != "Validada" || b.writes != 5 || resourceDigest(after.Snapshot) == before {
					t.Fatal(result, b.writes)
				}
				restore := devicePlans(s, cfg, after)
				if len(restore) != 1 || restore[0].spec.Kind != "restore" || restore[0].spec.RestoreDigest != before {
					t.Fatal("versão anterior ausente", restore)
				}
				result = restore[0].run(ctx, func() bool { return true })
				if result.state != "Validada" || before != resourceDigest(read().Snapshot) {
					t.Fatal(result)
				}
			}
		})
	}
}
func TestProfileConstraints(t *testing.T) {
	cfg := dualWAN("https://example.test")
	for _, bad := range []change{{"route", "*1", "distance", "0"}, {"vlan", "*1", "vlan", "4095"}, {"wireguard", "*1", "disabled", "false"}, {"route", "../system", "distance", "1"}, {"system", "*1", "source", "cmd"}} {
		cfg.Profiles[0].Changes[0] = bad
		if checkProfiles(cfg) == nil {
			t.Fatal(bad)
		}
	}
	cfg = dualWAN("https://example.test")
	cfg.Credential = "portal"
	if checkProfiles(cfg) == nil {
		t.Error("cofre de leitura não deve habilitar gravação")
	}
}
func TestRedfishAssetTag(t *testing.T) {
	ctx := context.Background()
	current := "ANTIGO"
	var mu sync.Mutex
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if r.Method == "PATCH" {
			if r.Header.Get("If-Match") != "rev-"+current {
				w.WriteHeader(412)
				return
			}
			var req map[string]string
			if json.NewDecoder(r.Body).Decode(&req) != nil || len(req) != 1 || req["AssetTag"] == "" {
				w.WriteHeader(400)
				return
			}
			current = req["AssetTag"]
		}
		w.Header().Set("ETag", "rev-"+current)
		json.NewEncoder(w).Encode(map[string]string{"Id": "1", "AssetTag": current, "Manufacturer": "Dell", "Model": "Host", "SerialNumber": "AT-02", "BiosVersion": "1.4", "PowerState": "On"})
	}))
	defer server.Close()
	cfg := target{Type: "redfish", Family: "server", UID: "srv", Credential: "local", Address: server.URL, Timeout: 2, Tags: map[string]string{"id": "1", "recovery": "verified", "management": "confirmed", "model": "Host", "firmware": "1.4", "serial": "AT-02"},
		Profiles: []profile{{ID: "asset", Title: "Ajustar etiqueta patrimonial", Kind: "assetTag", Changes: []change{{"system", "1", "description", "NOVO"}}}}}
	s := localUnit(t)
	key, _ := s.credential(ctx, cfg)
	p, e := vendorReading(ctx, cfg, key)
	if e != nil {
		t.Fatal(e)
	}
	plan := devicePlans(s, cfg, p[0])
	if len(plan) != 1 || plan[0].run(ctx, func() bool { return true }).state != "Validada" {
		t.Fatal(plan)
	}
	p, _ = vendorReading(ctx, cfg, key)
	if p[0].Facts["serialRef"] != "NOVO" {
		t.Fatal(p)
	}
	restore := devicePlans(s, cfg, p[0])
	if len(restore) != 1 || restore[0].run(ctx, func() bool { return true }).state != "Validada" {
		t.Fatal(restore)
	}
	p, _ = vendorReading(ctx, cfg, key)
	if p[0].Facts["serialRef"] != "ANTIGO" {
		t.Fatal(p)
	}
}
func TestSignedUpdatesAndRecovery(t *testing.T) {
	d := labStorage(t)
	pub, key, _ := ed25519.GenerateKey(rand.Reader)
	src := releaseSource{t.TempDir(), base64.RawURLEncoding.EncodeToString(pub)}
	b := []byte("pacote controlado")
	hash := sha256.Sum256(b)
	m := releaseManifest{"3.1.1", platform, hex.EncodeToString(hash[:]), ""}
	m.Signature = base64.RawURLEncoding.EncodeToString(ed25519.Sign(key, m.statement()))
	if !src.validate(m, b) || src.validate(m, []byte("inválido")) || newer("3.1.1", "3.2.0") || newer("2.0.1", "2.0.1") {
		t.Fatal("validação de pacote incorreta")
	}
	replaced := m
	replaced.Version = "4.0.0"
	if src.validate(replaced, b) {
		t.Fatal("versão sem assinatura")
	}
	task := pendingUpdate{Approval: updateClaim{ID: 1, UID: "self", Hash: hashValue(m), Delivery: strings.Repeat("1", 32)}, ExpiresAt: time.Now().Add(time.Minute).UnixMilli()}
	if err := d.write(candidateApproval, task); err != nil {
		t.Fatal(err)
	}
	valid := func(_ context.Context, claim updateClaim) bool { return claim == task.Approval }
	writeJSON(t, d.dir, "candidate.json", m)
	if e := atomicFile(d.dir, "candidate.bin", b); e != nil {
		t.Fatal(e)
	}
	ctx := context.Background()
	if e := d.superviseOnce(ctx, &src, func(_ context.Context, v *releaseManifest, _ *releaseSource, check bool) error {
		if v == nil || !check {
			return errUnverified
		}
		return nil
	}, valid); e != nil {
		t.Fatal(e)
	}
	var a activation
	if e := d.read("activation.bin", &a); e != nil || a.Live == nil {
		t.Fatal("falha ao ativar")
	}
	if exists(d.dir, candidateApproval) {
		t.Fatal("autorização residual")
	}
	test := task
	test.ExpiresAt = time.Now().Add(-1 * time.Second).UnixMilli()
	if test.live(m) || task.live(replaced) {
		t.Fatal("autorização vencida ou de outro pacote")
	}

	if e := d.superviseOnce(ctx, &src, func(context.Context, *releaseManifest, *releaseSource, bool) error {
		return errors.New("portal indisponível")
	}, valid); e == nil {
		t.Error("perda de link não identificada")
	}
	if e := d.read("activation.bin", &a); e != nil || a.Live == nil {
		t.Fatal("perda de link não deve trocar a versão")
	}
	if e := d.superviseOnce(ctx, &src, func(_ context.Context, v *releaseManifest, _ *releaseSource, _ bool) error {
		if v != nil {
			return errUnverified
		}
		return nil
	}, valid); e != nil {
		t.Fatal(e)
	}
	if e := d.read("activation.bin", &a); e != nil || a.Live != nil || !strings.Contains(a.Result, "restaurada") {
		t.Fatal(a)
	}
}
func TestQueueLimitAndAuthentication(t *testing.T) {
	s := labStorage(t)
	q := backlog{storage: s, Limit: 650}
	for n := 0; n < 20; n++ {
		if e := q.enqueue([]point{{UID: "self", Name: "Processador", ObservedAt: time.Now().UnixMilli()}}); e != nil {
			t.Fatal(e)
		}
	}
	items, _ := q.list()
	if len(items) >= 20 || len(items) == 0 || q.Dropped+len(items) != 20 {
		t.Fatal(len(items), q.Dropped)
	}
	name := items[0].Name()
	var value record
	if e := s.read(name, &value); e != nil || len(value.Samples) != 1 {
		t.Fatal(e)
	}
	b, _ := os.ReadFile(filepath.Join(s.dir, name))
	if strings.Contains(string(b), "Processador") {
		t.Fatal("lote sem proteção")
	}
	if e := atomicFile(s.dir, "outro.batch", b); e != nil {
		t.Fatal(e)
	}
	if s.read("outro.batch", &value) == nil {
		t.Fatal("lote trocado foi aceito")
	}
	if retryDelay(8, 60) != time.Minute || retryDelay(1, 60) != 2*time.Second {
		t.Fatal("intervalo de reconexão")
	}
}
