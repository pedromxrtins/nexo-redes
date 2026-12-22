package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestSettingsAndPrivateFolder(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "private")
	if err := prepareDirectory(dir); err != nil {
		t.Fatal(err)
	}
	if err := prepareDirectory(dir); err != nil {
		t.Fatal("não recupera a pasta segura", err)
	}
	shared := filepath.Join(t.TempDir(), "insecure")
	if err := os.Mkdir(shared, 0755); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS == "linux" {
		if err := os.Chmod(shared, 0755); err != nil {
			t.Fatal(err)
		}
	}
	if err := prepareDirectory(shared); err == nil {
		t.Fatal("pasta não exclusiva aceita")
	}
	for _, file := range []string{"rede", "endpoint", "bancada"} {
		b, err := os.ReadFile(filepath.Join("examples", file+".json"))
		if err != nil {
			t.Fatal(err)
		}
		if e := atomicFile(dir, "agent.json", b); e != nil {
			t.Fatal(e)
		}
		mode := "network"
		if file == "endpoint" {
			mode = "endpoint"
		}
		if e := run([]string{"validate", "--mode", mode, "--data", dir}); e != nil {
			t.Fatal(file, e)
		}
		if mode == "network" {
			if _, e := loadSettings(dir, "endpoint"); e == nil {
				t.Fatal("modo incorreto aceito")
			}
		}
	}
}
