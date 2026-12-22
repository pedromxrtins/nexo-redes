package main

import (
	"archive/zip"
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestIsolatedBackupRehearsal(t *testing.T) {
	var raw bytes.Buffer
	z := zip.NewWriter(&raw)
	w, e := z.CreateHeader(&zip.FileHeader{Name: "privado.csv", Method: zip.Store})
	if e != nil {
		t.Fatal(e)
	}
	w.Write([]byte("CONTEUDO-PRIVADO"))
	if e := z.Close(); e != nil {
		t.Fatal(e)
	}
	file := filepath.Join(t.TempDir(), "dados.zip")
	if err := os.WriteFile(file, raw.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	t1 := target{UID: "copias", Name: "Cópias", Type: "backup", Family: "service", Address: file, Tags: map[string]string{"maxHours": "24"}, Profiles: []profile{{ID: "conferir", Title: "Ensaiar leitura do ZIP", Kind: "verify-zip"}}}
	if err := checkProfiles(t1); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	points, e := backupReading(ctx, t1, secret{})
	if e != nil {
		t.Fatal(e)
	}
	s := installation{cfg: settings{Targets: []target{t1}}}
	s.attachPlans(ctx, points)
	plan := s.plans["copias/conferir"]
	if plan.spec.Kind != "maintenance" {
		t.Fatal(plan.spec)
	}
	if r := plan.run(ctx, func() bool { return false }); r.state != "Cancelada" {
		t.Fatal(r)
	}
	if r := plan.run(ctx, func() bool { return true }); r.state != "Validada" || strings.Contains(r.message, "PRIVADO") || strings.Contains(r.message, "csv") {
		t.Fatal(r)
	}
	if _, e := os.Lstat(filepath.Join(filepath.Dir(file), "privado.csv")); !os.IsNotExist(e) {
		t.Fatal("gravou dados descompactados")
	}
	bad := bytes.ReplaceAll(raw.Bytes(), []byte("PRIVADO"), []byte("ALTERAR"))
	if _, err := checkZip(ctx, bytes.NewReader(bad), int64(len(bad)), func() bool { return true }); err == nil {
		t.Fatal("aceitou dados alterados")
	}
	if err := os.WriteFile(file, []byte("outro"), 0600); err != nil {
		t.Fatal(err)
	}
	if r := plan.run(ctx, func() bool { return true }); r.state != "Recusada" {
		t.Fatal(r)
	}
}
