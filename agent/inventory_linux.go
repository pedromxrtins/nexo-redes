package main

import (
	"bufio"
	"context"
	"os"
	"os/exec"
	"strings"
)

func neighbors(blocks []string) []point {
	b, _ := os.ReadFile("/proc/net/arp")
	return cacheEntries(string(b), blocks)
}
func listInstalled(p *point) {
	f, err := os.Open("/var/lib/dpkg/status")
	if err != nil {
		p.Missing = append(p.Missing, "Catálogo dpkg indisponível nesta distribuição.")
		return
	}
	defer f.Close()
	line := bufio.NewScanner(f)
	var names []string
	var name string
	installed := false
	for line.Scan() {
		s := line.Text()
		if v, ok := strings.CutPrefix(s, "Package: "); ok {
			name = v
			installed = false
		}
		if s == "Status: install ok installed" {
			installed = true
		}
		if v, ok := strings.CutPrefix(s, "Version: "); ok && installed && name != "" {
			names = append(names, name+" "+v)
			name = ""
		}
	}
	softwareList(p, names)
}
func runningService(ctx context.Context, name string) (bool, error) {
	cmd := exec.CommandContext(ctx, "/usr/bin/systemctl", "show", "--property=ActiveState", "--value", "--", name)
	out, e := cmd.Output()
	if e != nil {
		return false, e
	}
	switch strings.TrimSpace(string(out)) {
	case "active":
		return true, nil
	case "inactive", "failed":
		return false, nil
	default:
		return false, errUnverified
	}
}
func boardInfo(p *point) {
	for path, label := range map[string]string{"sys_vendor": "manufacturer", "product_name": "model", "bios_version": "firmware", "product_serial": "serial"} {
		data, e := os.ReadFile("/sys/class/dmi/id/" + path)
		if e != nil {
			continue
		}
		if v := boardValue(string(data)); v != "" {
			if label == "serial" {
				p.Serial = v
			} else {
				p.Facts[label] = v
			}
		}
	}
	if p.Facts["model"] == "" {
		if b, e := os.ReadFile("/proc/device-tree/model"); e == nil {
			p.Facts["model"] = boardValue(string(b))
		}
	}
}
