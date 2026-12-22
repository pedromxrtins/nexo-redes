package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeJSON(t *testing.T, dir, name string, item any) {
	t.Helper()
	b, e := json.Marshal(item)
	if e != nil || atomicFile(dir, name, b) != nil {
		t.Fatal("falha ao montar ensaio", name)
	}
}
func TestInventoryAndIsolation(t *testing.T) {
	dir := t.TempDir()
	rows := cacheEntries("192.168.19.9 02-a1-b2-c3-d4-e5 \n192.168.19.9 02-a1-b2-c3-d4-e5\n224.0.0.1 01-00-5e-00-00-01\n8.8.8.8 20-a1-b2-c3-d4-e5\n10.20.1.5 10-a1-b2-c3-d4-e5", []string{"192.168.19.0/24"})
	if len(rows) != 1 || rows[0].State != "unknown" || rows[0].Source != "cache" {
		t.Fatalf("vizinhança %#v", rows)
	}
	for _, s := range []string{"https://operador:senha@exemplo.test", "http://nexo.exemplo", "https://exemplo.test/admin", "https://exemplo.test/?v=1"} {
		if _, e := serverOrigin(s); e == nil {
			t.Error("origem não recusada")
		}
	}
	writeJSON(t, dir, "agent.json", settings{QueueMB: 10, Neighbors: true})
	if _, e := loadSettings(dir, "network"); e == nil {
		t.Fatal("vizinhança sem redes autorizadas")
	}
	for _, block := range []string{"0.0.0.0/0", "10.0.1.5/24", "192.168.0.0/15", "172.15.0.0/16", "::1/128", "127.0.0.0/8", "1.1.1.0/24"} {
		if allowedSubnet(block) {
			t.Fatal("CIDR fora do escopo", block)
		}
	}
	writeJSON(t, dir, "agent.json", settings{QueueMB: 10, Neighbors: true, NeighborNetworks: []string{"10.0.0.0/8", "172.16.0.0/16", "192.168.0.1/32"}})
	if _, e := loadSettings(dir, "endpoint"); e == nil {
		t.Fatal("vizinhança fora do escopo")
	}
	if _, e := loadSettings(dir, "network"); e != nil {
		t.Fatal(e)
	}
	v := target{UID: "a", Name: "Roteador", Type: "routeros", Family: "router", Address: "https://unit.test", Credential: "portal"}
	writeJSON(t, dir, "agent.json", settings{QueueMB: 12, Targets: []target{v}})
	if _, e := loadSettings(dir, "endpoint"); e == nil {
		t.Fatal("um endpoint não é um agente de rede")
	}
	if _, e := loadSettings(dir, "network"); e != nil {
		t.Fatal(e)
	}
	v.Parent = "b"
	b := v
	b.UID = "b"
	b.Parent = "a"
	if validateTopology(settings{Targets: []target{v, b}}) == nil {
		t.Fatal("ciclo de dependências")
	}
	for _, name := range []string{"community=privada", "Token: x", "http://router", "private key", "secret=y"} {
		if trim(name, 100) != "" {
			t.Errorf("dado indevido %s", name)
		}
	}
}
func TestHealthAndBoundSources(t *testing.T) {
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/up":
			fmt.Fprint(w, "saudável")
		case "/metrics":
			fmt.Fprintln(w, "firebird_up 0\nactive_connections 2\njob_runs{tag=\"x\"} 3")
		case "/containers/cache/json":
			fmt.Fprint(w, `{"State":{"Running":true,"Health":{"Status":"unhealthy"}}}`)
		case "/bad":
			http.Redirect(w, r, "/up", 302)
		default:
			w.WriteHeader(500)
		}
	}))
	defer service.Close()
	ctx := context.Background()
	cfg := target{UID: "wan", Name: "WAN", Address: service.URL + "/up", Type: "http", Family: "link", SourceIP: "127.0.0.1", Timeout: 3, Tags: map[string]string{"contains": "saudável", "router": "r1", "gateway": "192.0.2.1"}}
	if err := webCheck(cfg); err != nil {
		t.Fatal(err)
	}
	p, err := checkHTTP(ctx, cfg, secret{})
	if err != nil || p[0].State != "up" || p[0].Metrics["loss"] != 0 {
		t.Fatal(p, err)
	}
	if _, ok := p[0].Metrics["active"]; ok {
		t.Fatal("rota inferida sem informação")
	}
	p = append(p, point{UID: "r1", Source: "routeros", routes: map[string]bool{"192.0.2.1": true}})
	linkEvidence(p, []target{cfg})
	if p[0].Metrics["active"] != 1 {
		t.Fatal("seleção de rota não registrada")
	}
	cfg.Address = service.URL + "/bad"
	p, _ = checkHTTP(ctx, cfg, secret{})
	if p[0].State != "down" || p[0].Metrics["loss"] != 100 {
		t.Error("redirecionamento deveria ser recusado")
	}
	cfg.SourceIP = "192.0.2.99"
	p, _ = checkHTTP(ctx, cfg, secret{})
	if p[0].State != "unknown" {
		t.Error("origem indisponível não confirma queda")
	}
	cfg.SourceIP = ""
	if webCheck(cfg) == nil {
		t.Error("prova de link sem endereço de origem")
	}
	cfg.Family = "service"
	cfg.Address = service.URL + "/metrics"
	cfg.Type = "prometheus"
	cfg.Metrics = map[string]string{"serviceUp": "firebird_up", "connections": "active_connections", "errors": "job_runs"}
	p, err = prometheusReading(ctx, cfg, secret{})
	if err != nil || p[0].State != "down" || p[0].Metrics["connections"] != 2 || len(p[0].Missing) != 1 {
		t.Fatal(p, err)
	}
	cfg.Tags["container"] = "cache"
	cfg.Type = "docker"
	cfg.Address = service.URL
	p, err = dockerReading(ctx, cfg, secret{})
	if err != nil || p[0].State != "down" {
		t.Fatal("contêiner ativo com aplicação indisponível", err)
	}
	cfg.Type = "dns"
	cfg.Address = "localhost"
	cfg.Tags = map[string]string{"expected": "127.0.0.1"}
	p, err = probeDNS(ctx, cfg, secret{})
	if err != nil || p[0].State != "up" {
		t.Fatal(p, err)
	}
}
func TestUPSAndSwitch(t *testing.T) {
	power := target{Type: "ups", Family: "ups", Credential: "teste", Address: "192.0.2.10"}
	if err := snmpCheck(power); err != nil {
		t.Fatal(err)
	}
	p, e := readSensors(power, func(_ []string) (map[string]any, error) {
		return map[string]any{sysTime: "20000", upsSensors["powerSource"]: "5", upsSensors["battery"]: "52"}, nil
	})
	if e != nil || p[0].State != "degraded" || p[0].Metrics["battery"] != 52 || p[0].Metrics["uptime"] != 200 {
		t.Fatal(p, e)
	}
	for _, src := range []string{"1", "2", "4"} {
		p, _ = readSensors(power, func(_ []string) (map[string]any, error) { return map[string]any{upsSensors["powerSource"]: src}, nil })
		if _, ok := p[0].Metrics["mains"]; ok {
			t.Error("fonte sem evidência", src)
		}
	}
	sw := target{Type: "snmp", Family: "switch", Credential: "teste", Address: "192.0.2.11", Tags: map[string]string{"ports": "7", "required": "7", "bridge.7": "22", "poeBase": ".1.3.6.1.4.1.999.88"}}
	if e = snmpCheck(sw); e != nil {
		t.Fatal(e)
	}
	p, e = readSensors(sw, func(_ []string) (map[string]any, error) {
		return map[string]any{sysName: "sw-02", ifTable["oper"] + "7": "2", ifTable["admin"] + "7": "1", ifTable["rx"] + "7": "576", ".1.3.6.1.2.1.17.7.1.4.5.1.1.22": "15", ".1.3.6.1.4.1.999.88.7": "12000"}, nil
	})
	if e != nil || p[0].State != "degraded" || len(p[0].Interfaces) != 1 {
		t.Fatal(p, e)
	}
	i := p[0].Interfaces[0]
	if i.PoE != "12.00 W" || i.Up || i.VLAN != "15" || *i.RX != 576 {
		t.Fatal(i)
	}
}
func TestFiberMissingVersusLOS(t *testing.T) {
	oid := ".1.3.6.1.4.1.999.7"
	cfg := target{Family: "onu", Type: "snmp", Credential: "fiber", Address: "192.0.2.12", Metrics: map[string]string{"rxDbm": oid + ".1|100", "los": oid + ".2|1|9", "dyingGasp": oid + ".3|1|14"}}
	if err := snmpCheck(cfg); err != nil {
		t.Fatal(err)
	}
	p, _ := readSensors(cfg, func(_ []string) (map[string]any, error) { return map[string]any{sysTime: "166"}, nil })
	if p[0].State != "unknown" || len(p[0].Missing) != 3 {
		t.Fatal("ausência de informações administrativas", p)
	}
	p, _ = readSensors(cfg, func(_ []string) (map[string]any, error) {
		return map[string]any{oid + ".1": "-2470", oid + ".2": "9", oid + ".3": "11"}, nil
	})
	if p[0].State != "down" || p[0].Metrics["rxDbm"] != -24.7 || p[0].Metrics["dyingGasp"] != 0 {
		t.Fatal(p)
	}
}
func TestBackupAndFlowRetention(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	c := target{UID: "base", Family: "service", Type: "backup", Address: filepath.Join(dir, "bkp"), Tags: map[string]string{"maxHours": "24", "maxSeconds": "240", "network": "10.1.0.0/24"}}
	p, e := backupReading(ctx, c, secret{})
	if e != nil || p[0].Metrics["backupOK"] != 0 || p[0].State != "degraded" {
		t.Fatal(p, e)
	}
	writeJSON(t, dir, "bkp", entry{UID: "base", State: "up", Facts: map[string]string{"license": "Ativa"}})
	p, e = backupReading(ctx, c, secret{})
	if e != nil || p[0].Metrics["backupOK"] != 1 {
		t.Fatal(p, e)
	}
	p, e = importReading(ctx, c, secret{})
	if e != nil || p[0].Facts["license"] != "Ativa" {
		t.Fatal(p, e)
	}
	old := time.Now().Add(-26 * time.Hour)
	if e := os.Chtimes(c.Address, old, old); e != nil {
		t.Fatal(e)
	}
	p, _ = backupReading(ctx, c, secret{})
	if p[0].Metrics["backupOK"] != 0 {
		t.Fatal(p)
	}
	if _, e = importReading(ctx, c, secret{}); e == nil {
		t.Fatal("exportação vencida")
	}
	c.Type = "flows"
	c.Family = "flow"
	if e := os.WriteFile(c.Address, []byte(`{"src_addr":"10.1.0.78","dst_addr":"192.0.2.5","proto":"TCP","src_vlan":88,"bytes":200,"other":"privado"}
{"src_addr":"10.1.0.78","proto":6,"src_vlan":88,"bytes":250}
{"src_addr":"10.2.0.87","proto":6,"src_vlan":88,"bytes":900}`), 0600); e != nil {
		t.Fatal(e)
	}
	p, e = flowReading(ctx, c, secret{})
	if e != nil || len(p[0].Flows) != 1 || p[0].Flows[0].Bytes != 450 {
		t.Fatal(p, e)
	}
	raw, _ := json.Marshal(p)
	if strings.Contains(string(raw), "privado") || strings.Contains(string(raw), "192.0.2.5") {
		t.Fatal("exportação indevida")
	}
}
func TestControllers(t *testing.T) {
	for _, example := range []struct{ driver, id, header, body string }{
		{"unifi", "ap1", "X-API-Key", `{"id":"ap1","macAddress":"aa:bb:cc:dd:ee:00","ipAddress":"10.1.0.4","state":"ONLINE","firmwareVersion":"8.0","model":"AP"}`},
		{"uisp", "ap1", "X-Auth-Token", `{"identification":{"id":"ap1","modelName":"airMAX","mac":"aa:bb:cc:dd:ee:00"},"overview":{"signal":-47,"status":"active"}}`},
		{"omada", "aa:bb:cc:dd:ee:00", "Authorization", `{"errorCode":0,"result":{"mac":"AA-BB-CC-DD-EE-00","status":3,"model":"AP"}}`},
	} {
		t.Run(example.driver, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get(example.header) == "" || r.Method != "GET" {
					w.WriteHeader(400)
					return
				}
				fmt.Fprint(w, example.body)
			}))
			defer server.Close()
			c := target{Type: example.driver, Timeout: 3, Credential: "local", Address: server.URL, Tags: map[string]string{"id": example.id, "online": "3", "offline": "0"}}
			k := secret{Available: true, Password: "amostra"}
			p, e := vendorReading(context.Background(), c, k)
			if e != nil || p[0].MAC != "aa:bb:cc:dd:ee:00" || p[0].State != "up" {
				t.Fatal(p, e)
			}
			c.Tags["id"] = "outro"
			if _, e = vendorReading(context.Background(), c, k); e == nil {
				t.Fatal("outro equipamento aceito")
			}
		})
	}
}
