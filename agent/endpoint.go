package main

import (
	"context"
	"github.com/shirou/gopsutil/v4/cpu"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

func hardwareReading(ctx context.Context, p *point) {
	boardInfo(p)
	put(p, "cores", float64(runtime.NumCPU()))
	if detail, err := cpu.InfoWithContext(ctx); err == nil && len(detail) > 0 {
		if v := trim(detail[0].ModelName, 112); v != "" {
			p.Facts["processor"] = v
		}
	}
}
func boardValue(s string) string {
	v := trim(s, 90)
	if contains([]string{"none", "default string", "not applicable", "unknown", "to be filled by o.e.m.", "system serial number", "system product name", "system manufacturer", "not specified"}, strings.ToLower(v)) {
		return ""
	}
	return v
}

// Interface local opcional para ferramentas de gestão já instaladas. Não recebe
// chaves de licença, nomes de usuários ou saídas textuais de processos.
type endpointStatus struct {
	License     string   `json:"license"`
	Warranty    string   `json:"warranty"`
	LastUpdate  string   `json:"lastUpdate"`
	Domain      string   `json:"domain"`
	Updates     *int     `json:"updates"`
	AV          *bool    `json:"avActive"`
	SMART       *bool    `json:"smartOK"`
	Temperature *float64 `json:"temperature"`
}

func readEndpointStatus(dir string, age int, p *point) error {
	path := filepath.Join(dir, "endpoint-status.json")
	instant, err := freshExport(target{Address: path, Tags: map[string]string{"maxSeconds": strconv.Itoa(age)}})
	if err != nil {
		return err
	}
	var status endpointStatus
	if err := decodeFile(path, &status); err != nil {
		return err
	}
	if !contains([]string{"", "Ativa", "Inativa", "Expirada", "Não verificada", "Avaliação", "Isenta"}, status.License) {
		return incompatible
	}
	if !contains([]string{"", "No domínio", "Fora do domínio", "Não verificado", "Não aplicável"}, status.Domain) {
		return incompatible
	}
	for _, value := range []string{status.LastUpdate, status.Warranty} {
		if value != "" {
			if _, err := time.Parse("2006-01-02", value); err != nil {
				return incompatible
			}
		}
	}
	if status.Updates != nil && (*status.Updates < 0 || *status.Updates > 100000) {
		return incompatible
	}
	if status.Temperature != nil && (*status.Temperature < -100 || *status.Temperature > 250) {
		return incompatible
	}
	if status.Updates != nil {
		put(p, "updates", float64(*status.Updates))
	}
	if status.AV != nil {
		put(p, "avActive", flagOf(*status.AV))
	}
	if status.SMART != nil {
		put(p, "smartOK", flagOf(*status.SMART))
	}
	if status.Temperature != nil {
		put(p, "temperature", *status.Temperature)
	}
	for k, v := range map[string]string{"license": status.License, "domain": status.Domain, "warranty": status.Warranty, "lastUpdate": status.LastUpdate} {
		if v != "" {
			p.Facts[k] = v
		}
	}
	p.Facts["reportAt"] = time.UnixMilli(instant).UTC().Format(time.RFC3339)
	health(p)
	return nil
}
