package main

import (
	"context"
	"errors"
	"net"
	"strconv"
	"strings"
)

func init() {
	for _, id := range []string{"unifi", "uisp", "omada", "redfish"} {
		drivers[id] = driver{vendorCheck, vendorReading}
	}
}
func vendorCheck(t target) error {
	if e := webCheck(t); e != nil {
		return e
	}
	if t.Credential == "" || t.Tags["id"] == "" || trim(t.Tags["id"], 95) != t.Tags["id"] {
		return errors.New("informe credencial e identificador esperado do equipamento")
	}
	if t.Type == "redfish" && t.Family != "server" {
		return incompatible
	}
	return nil
}
func sub(r row, key string) row {
	v, _ := r[key].(map[string]any)
	return v
}
func first(items ...string) string {
	for _, v := range items {
		if v != "" {
			return v
		}
	}
	return ""
}
func macAddress(raw string) string {
	m, e := net.ParseMAC(strings.ReplaceAll(raw, "-", ":"))
	if e != nil || len(m) != 6 || m[0]&1 != 0 || m.String() == "00:00:00:00:00:00" {
		return ""
	}
	return m.String()
}
func validIP(raw string) string {
	ip := net.ParseIP(strings.Split(raw, "/")[0])
	if ip != nil {
		return ip.String()
	}
	return ""
}
func vendorReading(ctx context.Context, t target, k secret) ([]point, error) {
	c := transport(t)
	defer c.CloseIdleConnections()
	var raw row
	etag, err := request(ctx, c, t, k, "GET", "", nil, &raw, "")
	if err != nil {
		return nil, err
	}
	p := makePoint(t)
	if t.Type == "redfish" {
		if raw.str("Id") != t.Tags["id"] {
			return nil, errUnverified
		}
		p.Serial = trim(raw.str("SerialNumber"), 90)
		p.Facts["manufacturer"] = trim(raw.str("Manufacturer"), 100)
		p.Facts["model"] = trim(raw.str("Model"), 90)
		p.Facts["firmware"] = trim(raw.str("BiosVersion"), 90)
		p.Facts["status"] = trim(sub(raw, "Status").str("Health"), 60)
		p.Facts["serialRef"] = trim(raw.str("AssetTag"), 75)
		switch raw.str("PowerState") {
		case "On":
			p.State = "up"
			if p.Facts["status"] == "Warning" || p.Facts["status"] == "Critical" {
				p.State = "degraded"
			}
		case "Off":
			p.State = "down"
		}
		if v := sub(raw, "MemorySummary").num("TotalSystemMemoryGiB"); v != nil {
			put(&p, "ramGB", *v)
		}
		if _, ok := raw["AssetTag"].(string); ok && p.Facts["serialRef"] == raw.str("AssetTag") {
			p.Snapshot = []resource{{Section: "system", Key: t.Tags["id"], Values: map[string]string{"description": p.Facts["serialRef"], "model": p.Facts["model"], "firmware": p.Facts["firmware"], "id": p.Serial}}}
			p.etag = etag
		}
		return []point{p}, nil
	}
	var id, mac, ip, state, model, firmware, serial string
	p.Facts["controller"] = trim(t.Tags["site"], 90)
	p.Facts["manufacturer"] = "Ubiquiti"
	switch t.Type {
	case "unifi":
		id, mac, ip, state = raw.str("id"), raw.str("macAddress"), raw.str("ipAddress"), raw.str("state")
		model, firmware, serial = raw.str("model"), raw.str("firmwareVersion"), raw.str("serialNumber")
		params := sub(raw, "interfaces")
		if ports, ok := params["ports"].([]any); ok {
			for _, entry := range ports {
				data, _ := entry.(map[string]any)
				v := row(data)
				if v.str("idx") == "" || len(p.Interfaces) >= 128 || !contains([]string{"UP", "DOWN"}, v.str("state")) {
					continue
				}
				port := portReading{Name: "Porta " + trim(v.str("idx"), 12), Up: v.str("state") == "UP", PoE: trim(sub(v, "poe").str("mode"), 38)}
				p.Interfaces = append(p.Interfaces, port)
			}
		}
	case "uisp":
		ident, overview := sub(raw, "identification"), sub(raw, "overview")
		id, mac, ip, state = ident.str("id"), ident.str("mac"), raw.str("ipAddress"), overview.str("status")
		model, firmware, serial = first(ident.str("modelName"), ident.str("model")), ident.str("firmwareVersion"), ident.str("serialNumber")
		if signal, e := strconv.ParseFloat(overview.str("signal"), 64); e == nil {
			put(&p, "signal", signal)
		}
		if v := overview.num("distance"); v != nil {
			put(&p, "distance", *v)
		}
		if site := t.Tags["siteId"]; site != "" && site != sub(ident, "site").str("id") {
			return nil, errUnverified
		}
	case "omada":
		if raw.str("errorCode") != "0" {
			return nil, errUnverified
		}
		rec := sub(raw, "result")
		mac, ip, state = rec.str("mac"), rec.str("ip"), rec.str("status")
		id = macAddress(mac)
		if id == "" {
			return nil, errUnverified
		}
		model, firmware, serial = rec.str("model"), rec.str("firmwareVersion"), rec.str("sn")
		p.Facts["manufacturer"] = "TP-Link"
		// Os códigos de estado variam conforme o controlador.
		if up, down := t.Tags["online"], t.Tags["offline"]; up != "" && down != "" && up != down {
			if state == up {
				state = "online"
			} else if state == down {
				state = "offline"
			}
		}
	}
	if !strings.EqualFold(id, t.Tags["id"]) {
		return nil, errUnverified
	}
	if name := trim(model, 90); name != "" {
		p.Facts["model"] = name
	}
	p.Serial = trim(serial, 90)
	p.Facts["firmware"] = trim(firmware, 90)
	p.IP = first(validIP(ip), p.IP)
	p.MAC = macAddress(mac)
	p.Facts["status"] = trim(state, 60)
	switch strings.ToLower(state) {
	case "online", "connected", "active":
		p.State = "up"
	case "offline", "disconnected", "inactive":
		p.State = "down"
	case "degraded", "isolated":
		p.State = "degraded"
	default:
		p.Missing = []string{"Controlador sem estado reconhecido."}
	}
	return []point{p}, nil
}
