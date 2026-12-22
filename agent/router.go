package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

func init() {
	drivers["routeros"] = driver{routerCheck, routerReading}
}

var routerID = regexp.MustCompile(`^\*[A-Fa-f0-9]{1,14}$`)

type menu struct {
	section, path, fields string
}

var routerMenus = []menu{
	{"interface", "/interface", "name,type,running,disabled,mtu,rx-byte,tx-byte,rx-error,tx-error,mac-address,dynamic"},
	{"route", "/ip/route", "dst-address,gateway,distance,disabled,dynamic,active,routing-table,check-gateway"},
	{"vlan", "/interface/vlan", "name,interface,vlan-id,disabled,mtu"},
	{"address", "/ip/address", "address,network,interface,disabled,dynamic"},
	{"bridge", "/interface/bridge/port", "bridge,interface,pvid,disabled,dynamic"},
	{"filter", "/ip/firewall/filter", "chain,action,disabled,src-address,dst-address,protocol,dst-port,dynamic"},
	{"nat", "/ip/firewall/nat", "chain,action,disabled,src-address,dst-address,protocol,dst-port,dynamic"},
	{"wireguard", "/interface/wireguard", "name,listen-port,disabled,mtu,running"},
}
var fields = map[string]string{"name": "name", "type": "type", "disabled": "disabled", "mtu": "mtu", "dst-address": "destination", "gateway": "gateway", "distance": "distance", "interface": "interface", "vlan-id": "vlan", "address": "address", "network": "network", "bridge": "bridge", "pvid": "nativeVlan", "chain": "chain", "action": "action", "src-address": "src", "protocol": "protocol", "dst-port": "port", "listen-port": "port", "routing-table": "role", "check-gateway": "mode"}

func routerCheck(t target) error {
	if t.Family != "router" || t.Credential == "" {
		return incompatible
	}
	if _, e := serverOrigin(t.Address); e != nil {
		return e
	}
	return nil
}

type row map[string]any

func (r row) str(key string) string {
	switch v := r[key].(type) {
	case string:
		return v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(v)
	default:
		return ""
	}
}
func (r row) num(key string) *float64 {
	n, err := strconv.ParseFloat(r.str(key), 64)
	if err != nil || !(n >= 0 && n <= 1e17) {
		return nil
	}
	return &n
}
func readMenu(ctx context.Context, c *http.Client, t target, k secret, path, props string) ([]row, error) {
	var data any
	_, e := request(ctx, c, t, k, "GET", "/rest"+path+"?.proplist="+url.QueryEscape(props), nil, &data, "")
	if e != nil {
		return nil, e
	}
	switch v := data.(type) {
	case []any:
		var rows []row
		for _, item := range v {
			r, ok := item.(map[string]any)
			if !ok {
				return nil, errUnverified
			}
			rows = append(rows, r)
		}
		return rows, nil
	case map[string]any:
		return []row{v}, nil
	}
	return nil, errUnverified
}
func routerReading(ctx context.Context, t target, k secret) ([]point, error) {
	c := transport(t)
	defer c.CloseIdleConnections()
	p := makePoint(t)
	p.Facts["manufacturer"] = "MikroTik"
	detail, err := readMenu(ctx, c, t, k, "/system/resource", "board-name,version,cpu-load,free-memory,total-memory,uptime")
	if err != nil || len(detail) != 1 {
		return nil, errUnverified
	}
	sys := detail[0]
	p.Facts["firmware"] = trim(sys.str("version"), 90)
	if !strings.HasPrefix(p.Facts["firmware"], "7.") {
		p.Missing = []string{"A integração REST exige RouterOS 7."}
		return []point{p}, nil
	}
	p.State = "up"
	p.Facts["model"] = trim(sys.str("board-name"), 90)
	if cpu := sys.num("cpu-load"); cpu != nil {
		put(&p, "cpu", *cpu)
	}
	if n, free := sys.num("total-memory"), sys.num("free-memory"); n != nil && *n > 0 && free != nil {
		put(&p, "memory", 100*(*n-*free) / *n)
		put(&p, "ramGB", *n/(1<<30))
	}
	if v, e := parseROSduration(sys.str("uptime")); e == nil {
		put(&p, "uptime", v)
	}
	if rows, e := readMenu(ctx, c, t, k, "/system/routerboard", "serial-number,model"); e == nil && len(rows) == 1 {
		p.Serial = trim(rows[0].str("serial-number"), 90)
		if model := trim(rows[0].str("model"), 90); model != "" {
			p.Facts["model"] = model
		}
	}
	p.Snapshot = []resource{{Section: "device", Key: "router", Values: map[string]string{"model": p.Facts["model"], "firmware": p.Facts["firmware"], "id": p.Serial}}}
	complete := true
	for _, m := range routerMenus {
		rows, e := readMenu(ctx, c, t, k, m.path, ".id,"+m.fields)
		if e != nil {
			p.Missing = append(p.Missing, "Consulta indisponível em "+m.section+".")
			complete = false
			continue
		}
		var up, down, ports int
		for _, r := range rows {
			dynamic := r.str("dynamic") == "true"
			off := r.str("disabled") == "true"
			switch m.section {
			case "interface":
				name := trim(r.str("name"), 96)
				if name == "" {
					continue
				}
				if len(p.Interfaces) < 128 {
					port := portReading{Name: name, Up: r.str("running") == "true", RX: r.num("rx-byte"), TX: r.num("tx-byte")}
					if rx, tx := r.num("rx-error"), r.num("tx-error"); rx != nil && tx != nil {
						value := *rx + *tx
						port.Errors = &value
					}
					p.Interfaces = append(p.Interfaces, port)
				}
				if r.str("type") == "ether" {
					ports++
				}
				if !off && contains([]string{"l2tp-out", "sstp-out", "ovpn-out", "pptp-out", "ipip-tunnel", "gre-tunnel"}, r.str("type")) {
					if r.str("running") == "true" {
						up++
					} else if r.str("running") == "false" {
						down++
					}
				}
			case "route":
				if r.str("dst-address") == "0.0.0.0/0" && (r.str("routing-table") == "" || r.str("routing-table") == "main") && r.str("gateway") != "" {
					gateway := r.str("gateway")
					if p.routes == nil {
						p.routes = map[string]bool{}
					}
					if r.str("active") == "true" && !off {
						p.routes[gateway] = true
					} else if _, found := p.routes[gateway]; !found && (off || r.str("active") == "false") {
						p.routes[gateway] = false
					}
				}
			}
			if dynamic {
				continue
			}
			id := r.str(".id")
			if !routerID.MatchString(id) || len(p.Snapshot) >= 800 {
				complete = false
				continue
			}
			rec := resource{Section: m.section, Key: id, Values: map[string]string{}}
			for _, k := range strings.Split(m.fields, ",") {
				out, ok := fields[k]
				if !ok {
					continue
				}
				v := r.str(k)
				if v == "" {
					continue
				}
				if trim(v, 176) != v {
					complete = false
					continue
				}
				rec.Values[out] = v
			}
			if m.section == "filter" || m.section == "nat" {
				rec.Values["priority"] = strconv.Itoa(len(p.Snapshot))
			}
			p.Snapshot = append(p.Snapshot, rec)
		}
		if m.section == "interface" {
			put(&p, "ports", float64(ports))
			if up+down > 0 {
				put(&p, "vpnUp", float64(up))
				put(&p, "vpnDown", float64(down))
			}
			if len(rows) > 128 {
				p.Missing = append(p.Missing, "Lista de interfaces limitada a 128 entradas.")
			}
		}
	}
	if !complete {
		p.Snapshot = nil
		p.Missing = append(p.Missing, "Sem versão de configuração nesta coleta parcial.")
	} else {
		sortResources(p.Snapshot)
	}
	return []point{p}, nil
}

var durationPrefix = regexp.MustCompile(`^(?:(\d+)w)?(?:(\d+)d)?(.*)$`)

func parseROSduration(raw string) (float64, error) {
	tokens := durationPrefix.FindStringSubmatch(raw)
	if raw == "" || len(tokens) != 4 {
		return 0, errUnverified
	}
	w, _ := strconv.Atoi(tokens[1])
	d, _ := strconv.Atoi(tokens[2])
	left := float64((w*7 + d) * 86400)
	if tokens[3] == "" {
		return left, nil
	}
	if strings.Contains(tokens[3], ":") {
		var h, m, s int
		if _, e := fmt.Sscanf(tokens[3], "%d:%d:%d", &h, &m, &s); e != nil {
			return 0, e
		}
		return left + float64(h*3600+m*60+s), nil
	}
	rest, e := time.ParseDuration(tokens[3])
	return left + rest.Seconds(), e
}
func sortResources(rows []resource) {
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Section != rows[j].Section {
			return rows[i].Section < rows[j].Section
		}
		return rows[i].Key < rows[j].Key
	})
}
func linkEvidence(points []point, targets []target) {
	byID := map[string]*point{}
	for i := range points {
		byID[points[i].UID] = &points[i]
	}
	for _, t := range targets {
		if t.Family != "link" || t.Tags["router"] == "" {
			continue
		}
		p := byID[t.UID]
		if p == nil {
			continue
		}
		gateway := t.Tags["gateway"]
		p.Facts["gateway"] = trim(gateway, 90)
		router := byID[t.Tags["router"]]
		if router != nil && router.Source == "routeros" {
			if active, found := router.routes[gateway]; found {
				put(p, "active", flagOf(active))
				p.Facts["policy"] = trim("Origem "+t.SourceIP+" · rota padrão em "+router.Name, 116)
				continue
			}
		}
		p.Missing = append(p.Missing, "Sem confirmação da rota padrão para este provedor.")
	}
}
func validateTopology(cfg settings) error {
	parents := map[string]string{}
	links := map[string]bool{}
	types := map[string]string{}
	for _, t := range cfg.Targets {
		types[t.UID] = t.Type
		parents[t.UID] = t.Parent
		if t.Family == "link" && t.Type == "http" {
			ip := net.ParseIP(t.SourceIP).String()
			if links[ip] {
				return errors.New("cada provedor exige uma origem distinta")
			}
			links[ip] = true
		}
	}
	for _, t := range cfg.Targets {
		if v := t.Tags["router"]; v != "" && types[v] != "routeros" {
			return errors.New("origem de rota inválida")
		}
		seen := map[string]bool{}
		for uid := t.UID; uid != ""; uid = parents[uid] {
			if seen[uid] {
				return errors.New("ciclo nas dependências dos coletores")
			}
			seen[uid] = true
		}
	}
	return nil
}
