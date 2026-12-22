package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestOptionalEndpointReport(t *testing.T) {
	dir := t.TempDir()
	p := makePoint(target{UID: "self", Family: "server", Type: "agent"})
	p.State = "up"
	filename := "endpoint-status.json"
	writeJSON(t, dir, filename, map[string]any{"license": "Ativa", "warranty": "2028-12-31", "avActive": true, "smartOK": false, "updates": 3, "domain": "No domínio"})
	if err := readEndpointStatus(dir, 3600, &p); err != nil || p.Metrics["avActive"] != 1 || p.Metrics["updates"] != 3 || p.State != "degraded" || p.Facts["license"] != "Ativa" {
		t.Fatal(p, err)
	}
	old := time.Now().Add(-2 * time.Hour)
	if err := os.Chtimes(filepath.Join(dir, filename), old, old); err != nil {
		t.Fatal(err)
	}
	if readEndpointStatus(dir, 10, &p) == nil {
		t.Fatal("aceitou dados vencidos")
	}
	for _, contents := range []map[string]any{{"license": "DADO PRIVADO"}, {"warranty": "data inválida"}, {"updates": -1}, {"usuario": "Nome"}} {
		writeJSON(t, dir, filename, contents)
		if err := readEndpointStatus(dir, 600, &p); err == nil {
			t.Fatal("aceitou conteúdo indevido")
		}
	}
	writeJSON(t, dir, "agent.json", map[string]any{"endpointReportSeconds": 300})
	if _, e := loadSettings(dir, "endpoint"); e != nil {
		t.Fatal(e)
	}
	if _, e := loadSettings(dir, "network"); e == nil {
		t.Fatal("aceitou relatório no modo de rede")
	}
}
