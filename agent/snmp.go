package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	snmp "github.com/gosnmp/gosnmp"
)

func init() {
	drivers["snmp"] = driver{snmpCheck, snmpReading}
	drivers["ups"] = driver{snmpCheck, snmpReading}
}

type sensor struct {
	oid     string
	divisor float64
	match   *int
}

var numericOID = regexp.MustCompile(`^\.?1\.3\.6\.1(?:\.[0-9]{1,10}){2,48}$`)

func parseSensor(spec string) (sensor, error) {
	a := strings.Split(spec, "|")
	if len(a) > 3 || !numericOID.MatchString(a[0]) {
		return sensor{}, incompatible
	}
	for _, v := range strings.Split(strings.TrimPrefix(a[0], "."), ".") {
		if _, e := strconv.ParseUint(v, 10, 32); e != nil {
			return sensor{}, e
		}
	}
	out := sensor{oid: "." + strings.TrimPrefix(a[0], "."), divisor: 1}
	if len(a) > 1 {
		n, err := strconv.ParseFloat(a[1], 64)
		if err != nil || !(n > 0 && n <= 1e9) {
			return out, incompatible
		}
		out.divisor = n
	}
	if len(a) == 3 {
		n, err := strconv.Atoi(a[2])
		if err != nil {
			return out, err
		}
		out.match = &n
	}
	return out, nil
}
func snmpCheck(t target) error {
	ip := net.ParseIP(t.Address)
	if ip == nil || ip.IsMulticast() || ip.IsUnspecified() || t.Credential == "" || len(t.Metrics) > 50 {
		return incompatible
	}
	if t.Type == "ups" && t.Family != "ups" {
		return incompatible
	}
	if _, ok := t.Metrics["mains"]; ok && t.Family != "ups" {
		return errors.New("a confirmação elétrica exige um sensor de energia")
	}
	for name, spec := range t.Metrics {
		if !contains(numericNames, name) {
			return incompatible
		}
		if _, e := parseSensor(spec); e != nil {
			return errors.New("OID, escala ou valor de referência inválido")
		}
	}
	if ports := t.Tags["ports"]; ports != "" {
		list := strings.Split(ports, ",")
		if len(list) > 128 {
			return incompatible
		}
		indices := map[int]bool{}
		for _, key := range list {
			idx, e := strconv.Atoi(key)
			if e != nil || idx < 1 || idx > 2147483647 || indices[idx] || strconv.Itoa(idx) != key {
				return incompatible
			}
			indices[idx] = true
		}
		if base := t.Tags["poeBase"]; base != "" && !numericOID.MatchString(base) {
			return incompatible
		}
	}
	return nil
}

const (
	sysTime = ".1.3.6.1.2.1.1.3.0"
	sysName = ".1.3.6.1.2.1.1.5.0"
	upsBase = ".1.3.6.1.2.1.33.1."
)

var upsSensors = map[string]string{
	"remaining": upsBase + "2.3.0", "battery": upsBase + "2.4.0", "temperature": upsBase + "2.7.0", "powerSource": upsBase + "4.1.0",
}
var ifTable = map[string]string{
	"ifName": ".1.3.6.1.2.1.31.1.1.1.1.", "admin": ".1.3.6.1.2.1.2.2.1.7.", "oper": ".1.3.6.1.2.1.2.2.1.8.",
	"rx": ".1.3.6.1.2.1.31.1.1.1.6.", "tx": ".1.3.6.1.2.1.31.1.1.1.10.",
	"rxerr": ".1.3.6.1.2.1.2.2.1.14.", "txerr": ".1.3.6.1.2.1.2.2.1.20.",
}

type readNumbers func([]string) (map[string]any, error)

func snmpReading(ctx context.Context, t target, k secret) ([]point, error) {
	var auth struct {
		Auth    string `json:"auth"`
		Privacy string `json:"privacy"`
	}
	if !k.Available || k.Username == "" || json.Unmarshal([]byte(k.Password), &auth) != nil || len(auth.Auth) < 8 || len(auth.Privacy) < 8 {
		return nil, errUnverified
	}
	v := &snmp.GoSNMP{
		Context: ctx, Target: t.Address, Port: 161, Transport: "udp", Version: snmp.Version3, Timeout: time.Duration(t.Timeout) * time.Second, Retries: 0,
		SecurityModel: snmp.UserSecurityModel, MsgFlags: snmp.AuthPriv, SecurityParameters: &snmp.UsmSecurityParameters{
			UserName: k.Username, AuthenticationProtocol: snmp.SHA256, AuthenticationPassphrase: auth.Auth, PrivacyProtocol: snmp.AES, PrivacyPassphrase: auth.Privacy,
		},
	}
	if e := v.Connect(); e != nil {
		return nil, errUnverified
	}
	defer v.Close()
	return readSensors(t, func(oids []string) (map[string]any, error) {
		found := map[string]any{}
		for len(oids) > 0 {
			sz := min(12, len(oids))
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			packet, e := v.Get(oids[:sz])
			if e != nil || packet == nil || packet.Error != snmp.NoError || packet.PDUType != snmp.GetResponse {
				return nil, errUnverified
			}
			for _, pdu := range packet.Variables {
				switch pdu.Type {
				case snmp.Integer, snmp.Counter32, snmp.Counter64, snmp.Gauge32, snmp.TimeTicks, snmp.Uinteger32:
					found[pdu.Name] = snmp.ToBigInt(pdu.Value).String()
				case snmp.OctetString:
					if b, ok := pdu.Value.([]byte); ok && len(b) <= 240 {
						found[pdu.Name] = string(b)
					}
				}
			}
			oids = oids[sz:]
		}
		return found, nil
	})
}
func readSensors(t target, read readNumbers) ([]point, error) {
	p := makePoint(t)
	p.IP = t.Address
	set := map[string]bool{sysTime: true, sysName: true}
	fields := map[string]sensor{}
	if t.Type == "ups" {
		set[upsBase+"1.1.0"] = true
		set[upsBase+"1.2.0"] = true
		for name, oid := range upsSensors {
			fields[name] = sensor{oid: oid, divisor: 1}
		}
	}
	for name, src := range t.Metrics {
		v, e := parseSensor(src)
		if e != nil {
			return nil, e
		}
		fields[name] = v
	}
	for _, s := range fields {
		set[s.oid] = true
	}
	keys := make([]string, 0, len(set))
	for id := range set {
		keys = append(keys, id)
	}
	sort.Strings(keys)
	data, e := read(keys)
	if e != nil || len(data) == 0 {
		return nil, errUnverified
	}
	vals := row(data)
	if n := vals.num(sysTime); n != nil {
		put(&p, "uptime", *n/100)
	}
	if h := trim(vals.str(sysName), 90); h != "" {
		p.Facts["hostname"] = h
	}
	if t.Type == "ups" {
		p.Facts["manufacturer"] = trim(vals.str(upsBase+"1.1.0"), 90)
		p.Facts["model"] = trim(vals.str(upsBase+"1.2.0"), 90)
	}
	for key, s := range fields {
		n, e := strconv.ParseFloat(vals.str(s.oid), 64)
		if key == "powerSource" {
			if e == nil {
				switch n {
				case 3, 6, 7:
					put(&p, "mains", 1)
				case 5:
					put(&p, "mains", 0)
				}
			}
			if _, ok := p.Metrics["mains"]; !ok {
				p.Missing = append(p.Missing, "Fonte elétrica sem confirmação.")
			}
			continue
		}
		if s.match != nil {
			n = flagOf(n == float64(*s.match))
		}
		if e != nil || !put(&p, key, n/s.divisor) {
			if len(p.Missing) < 12 {
				p.Missing = append(p.Missing, "Sem medição de "+key+".")
			}
		}
	}
	p.State = "up"
	if (t.Family == "onu" || t.Family == "olt") && len(t.Metrics) > 0 {
		found := false
		for key := range t.Metrics {
			if _, ok := p.Metrics[key]; ok {
				found = true
			}
		}
		if !found {
			p.State = "unknown"
		}
	}
	if t.Family == "onu" && t.Tags["pon"] != "" {
		p.Facts["pon"] = trim(t.Tags["pon"], 80)
	}
	if t.Tags["ports"] != "" {
		for _, idx := range strings.Split(t.Tags["ports"], ",") {
			var oids []string
			for _, prefix := range ifTable {
				oids = append(oids, prefix+idx)
			}
			poe, vlan := "", ""
			if base := t.Tags["poeBase"]; base != "" {
				poe = "." + strings.Trim(base, ".") + "." + idx
				oids = append(oids, poe)
			}
			// A identificação de porta da bridge nem sempre coincide com o ifIndex.
			if bridgeIndex := t.Tags["bridge."+idx]; bridgeIndex != "" {
				if v, e := strconv.Atoi(bridgeIndex); e == nil && v > 0 && v <= 2147483647 {
					vlan = ".1.3.6.1.2.1.17.7.1.4.5.1.1." + strconv.Itoa(v)
					oids = append(oids, vlan)
				}
			}
			data, e := read(oids)
			r := row(data)
			status := r.str(ifTable["oper"] + idx)
			if e != nil || !contains([]string{"1", "2", "6", "7"}, status) {
				if len(p.Missing) < 18 {
					p.Missing = append(p.Missing, "Estado desconhecido na porta "+idx+".")
				}
				continue
			}
			port := portReading{Name: trim(r.str(ifTable["ifName"]+idx), 90), Up: status == "1", RX: r.num(ifTable["rx"] + idx), TX: r.num(ifTable["tx"] + idx)}
			if port.Name == "" {
				port.Name = "Porta " + idx
			}
			if !port.Up && r.str(ifTable["admin"]+idx) == "1" && contains(strings.Split(t.Tags["required"], ","), idx) {
				p.State = "degraded"
				if len(p.Missing) < 18 {
					p.Missing = append(p.Missing, "Porta esperada indisponível: "+idx)
				}
			}
			if v := r.num(poe); v != nil {
				port.PoE = fmt.Sprintf("%.2f W", *v/1000)
			}
			if v := r.num(vlan); v != nil && *v < 4095 {
				port.VLAN = strconv.Itoa(int(*v))
			}
			if rx, tx := r.num(ifTable["rxerr"]+idx), r.num(ifTable["txerr"]+idx); rx != nil && tx != nil {
				n := *rx + *tx
				port.Errors = &n
			}
			p.Interfaces = append(p.Interfaces, port)
		}
		put(&p, "ports", float64(len(p.Interfaces)))
	}
	health(&p)
	return []point{p}, nil
}
