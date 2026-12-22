package main

import (
	"net"
	"net/netip"
	"sort"
	"strings"
)

func localInventory(p *point) {
	links, err := net.Interfaces()
	if err != nil {
		return
	}
	for _, i := range links {
		if i.Flags&net.FlagLoopback != 0 {
			continue
		}
		name := trim(i.Name, 96)
		if name == "" {
			continue
		}
		up := i.Flags&net.FlagUp != 0
		if len(p.Interfaces) < 128 {
			p.Interfaces = append(p.Interfaces, portReading{Name: name, Up: up})
		}
		if !up || p.IP != "" {
			continue
		}
		addresses, _ := i.Addrs()
		for _, addr := range addresses {
			ip, _, e := net.ParseCIDR(addr.String())
			if e == nil && ip.To4() != nil && ip.IsPrivate() {
				p.IP = ip.String()
				if len(i.HardwareAddr) == 6 {
					p.MAC = i.HardwareAddr.String()
				}
				break
			}
		}
	}
}

func allowedSubnet(value string) bool {
	p, err := netip.ParsePrefix(value)
	if err != nil || !p.Addr().Is4() || p != p.Masked() {
		return false
	}
	for _, base := range []string{"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"} {
		b := netip.MustParsePrefix(base)
		if p.Bits() >= b.Bits() && b.Contains(p.Addr()) {
			return true
		}
	}
	return false
}

// A leitura é passiva e considera só as redes autorizadas para esta instalação.
func cacheEntries(data string, blocks []string) []point {
	var networks []netip.Prefix
	for _, network := range blocks {
		if !allowedSubnet(network) {
			return nil
		}
		networks = append(networks, netip.MustParsePrefix(network))
	}
	allowed := func(ip netip.Addr) bool {
		for _, network := range networks {
			if network.Contains(ip) {
				return true
			}
		}
		return false
	}
	result := map[string]point{}
	for _, line := range strings.Split(data, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		ip, err := netip.ParseAddr(fields[0])
		if err != nil || !ip.Is4() || !allowed(ip) {
			continue
		}
		for _, part := range fields[1:] {
			mac, err := net.ParseMAC(strings.ReplaceAll(part, "-", ":"))
			if err != nil || len(mac) != 6 || mac[0]&1 != 0 || mac.String() == "00:00:00:00:00:00" {
				continue
			}
			uid := "cache:" + strings.ReplaceAll(mac.String(), ":", "")
			result[uid] = point{UID: uid, Source: "cache", Family: "unknown", Name: "Dispositivo " + ip.String(), IP: ip.String(), MAC: mac.String(), State: "unknown", Missing: []string{"Identidade e disponibilidade precisam de confirmação."}}
			break
		}
		if len(result) >= 512 {
			break
		}
	}
	rows := make([]point, 0, len(result))
	for _, v := range result {
		rows = append(rows, v)
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].UID < rows[j].UID })
	return rows
}
func softwareList(p *point, names []string) {
	sort.Strings(names)
	for _, name := range names {
		label := trim(name, 145)
		if label == "" {
			continue
		}
		if len(p.Software) > 0 && p.Software[len(p.Software)-1] == label {
			continue
		}
		if len(p.Software) >= 500 {
			p.Missing = append(p.Missing, "Inventário limitado a 500 programas.")
			break
		}
		p.Software = append(p.Software, label)
	}
}
