package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

func init() {
	drivers["import"] = driver{exportCheck, importReading}
	drivers["flows"] = driver{exportCheck, flowReading}
}
func exportCheck(t target) error {
	if !filepath.IsAbs(t.Address) || t.Credential != "" {
		return incompatible
	}
	seconds, e := strconv.Atoi(t.Tags["maxSeconds"])
	if e != nil || seconds < 10 || seconds > 86400 {
		return errors.New("informe a validade do arquivo em segundos")
	}
	if t.Type == "flows" {
		if t.Family != "flow" {
			return incompatible
		}
		_, _, err := net.ParseCIDR(t.Tags["network"])
		if err != nil {
			return errors.New("sub-rede de origem obrigatória")
		}
	}
	return nil
}
func freshExport(t target) (int64, error) {
	info, e := os.Lstat(t.Address)
	if e != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > 8<<20 {
		return 0, errUnverified
	}
	seconds, _ := strconv.Atoi(t.Tags["maxSeconds"])
	age := time.Since(info.ModTime())
	if age < 0 || age > time.Duration(seconds)*time.Second {
		return 0, errUnverified
	}
	return info.ModTime().UnixMilli(), nil
}

type entry struct {
	UID     string             `json:"uid"`
	State   string             `json:"state"`
	IP      string             `json:"ip"`
	MAC     string             `json:"mac"`
	Serial  string             `json:"serial"`
	Facts   map[string]string  `json:"facts"`
	Metrics map[string]float64 `json:"metrics"`
	Ports   []portReading      `json:"interfaces"`
}

var availableFacts = strings.Fields("manufacturer model os firmware hostname domain location registered pon vlan ifName license warranty role network lastBackup status controller gateway dns policy duplex build service lastUpdate serialRef")

func importReading(ctx context.Context, t target, _ secret) ([]point, error) {
	stamp, e := freshExport(t)
	if e != nil {
		return nil, e
	}
	var data entry
	if decodeFile(t.Address, &data) != nil || data.UID != t.UID || !contains([]string{"up", "down", "degraded", "unknown"}, data.State) {
		return nil, errUnverified
	}
	p := makePoint(t)
	p.ObservedAt = stamp
	p.State = data.State
	if data.IP != "" {
		p.IP = validIP(data.IP)
		if p.IP == "" {
			return nil, errUnverified
		}
	}
	if data.MAC != "" {
		p.MAC = macAddress(data.MAC)
		if p.MAC == "" {
			return nil, errUnverified
		}
	}
	p.Serial = trim(data.Serial, 90)
	for k, v := range data.Metrics {
		if !put(&p, k, v) {
			return nil, errUnverified
		}
	}
	for k, v := range data.Facts {
		if !contains(availableFacts, k) || trim(v, 118) != v {
			return nil, errUnverified
		}
		if k == "license" && !contains([]string{"Ativa", "Inativa", "Expirada", "Não verificada", "Avaliação", "Isenta"}, v) {
			return nil, errUnverified
		}
		p.Facts[k] = v
	}
	if len(data.Ports) > 128 {
		return nil, errUnverified
	}
	for _, v := range data.Ports {
		if v.Name == "" || v.Name != trim(v.Name, 96) || v.VLAN != trim(v.VLAN, 62) || v.PoE != trim(v.PoE, 41) {
			return nil, errUnverified
		}
		for _, num := range []*float64{v.RX, v.TX, v.Errors} {
			if num != nil && *num < 0 {
				return nil, errUnverified
			}
		}
	}
	p.Interfaces = data.Ports
	health(&p)
	return []point{p}, ctx.Err()
}

type flowKey struct {
	ip, proto string
	vlan      int
}

func flowReading(ctx context.Context, t target, _ secret) ([]point, error) {
	stamp, e := freshExport(t)
	if e != nil {
		return nil, errUnverified
	}
	_, network, e := net.ParseCIDR(t.Tags["network"])
	if e != nil {
		return nil, e
	}
	f, e := os.Open(t.Address)
	if e != nil {
		return nil, e
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 65536), 262144)
	tally := map[flowKey]int64{}
	n := 0
	for sc.Scan() {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		var row struct {
			Address  string `json:"src_addr"`
			Protocol any    `json:"proto"`
			VLAN     int    `json:"src_vlan"`
			Vlan     int    `json:"vlan_id"`
			Bytes    int64  `json:"bytes"`
		}
		if json.Unmarshal(sc.Bytes(), &row) != nil {
			return nil, errUnverified
		}
		ip := net.ParseIP(row.Address)
		if !network.Contains(ip) {
			continue
		}
		if row.VLAN == 0 {
			row.VLAN = row.Vlan
		}
		if row.VLAN < 0 || row.VLAN > 4094 || row.Bytes < 1 {
			continue
		}
		proto := ""
		switch value := row.Protocol.(type) {
		case string:
			proto = strings.ToUpper(value)
		case float64:
			proto = strconv.Itoa(int(value))
		}
		switch proto {
		case "6":
			proto = "TCP"
		case "17":
			proto = "UDP"
		case "1":
			proto = "ICMP"
		}
		if !tag.MatchString(proto) || len(proto) > 16 {
			continue
		}
		key := flowKey{ip.String(), proto, row.VLAN}
		if row.Bytes > 9007199254740991-tally[key] {
			return nil, errUnverified
		}
		tally[key] += row.Bytes
		n++
	}
	if sc.Err() != nil || n == 0 {
		return nil, errUnverified
	}
	p := makePoint(t)
	p.State = "up"
	p.ObservedAt = stamp
	p.Facts["network"] = t.Tags["network"]
	for k, v := range tally {
		p.Flows = append(p.Flows, traffic{k.ip, k.proto, k.vlan, v})
	}
	sort.Slice(p.Flows, func(i, j int) bool {
		a, b := p.Flows[i], p.Flows[j]
		if a.Bytes != b.Bytes {
			return a.Bytes > b.Bytes
		}
		if a.IP != b.IP {
			return a.IP < b.IP
		}
		if a.VLAN != b.VLAN {
			return a.VLAN < b.VLAN
		}
		return a.Protocol < b.Protocol
	})
	if len(p.Flows) > 100 {
		p.Flows = p.Flows[:100]
		p.Missing = []string{"Exibidas as cem maiores combinações do intervalo."}
	}
	put(&p, "flows", float64(n))
	return []point{p}, nil
}
