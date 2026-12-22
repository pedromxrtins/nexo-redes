package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var errUnverified = errors.New("sem evidência válida na origem")
var incompatible = errors.New("opção ausente ou incompatível com o coletor")

func init() {
	drivers["http"] = driver{webCheck, checkHTTP}
	drivers["dns"] = driver{checkNamedDNS, probeDNS}
	drivers["system"] = driver{systemCheck, systemReading}
	drivers["backup"] = driver{backupCheck, backupReading}
	drivers["docker"] = driver{func(t target) error {
		if t.Family != "service" || !tag.MatchString(t.Tags["container"]) || t.Credential != "" {
			return incompatible
		}
		return webCheck(t)
	}, dockerReading}
	drivers["prometheus"] = driver{prometheusCheck, prometheusReading}
}

var numericNames = strings.Fields("cpu memory disk freeGB ramGB uptime temperature latency jitter loss active downMbps upMbps bytesIn bytesOut errors drops ports poeW clients signal rxDbm txDbm attenuation distance los dyingGasp mains battery remaining connections containers serviceUp backupAge backupOK certDays supply recording leases utilization vpnUp vpnDown updates avActive authFailures flows smartOK cores")

func put(p *point, k string, v float64) bool {
	if k == "mains" && p.Family != "ups" {
		return false
	}
	if !contains(numericNames, k) || math.IsNaN(v) || math.IsInf(v, 0) || math.Abs(v) > 1e17 {
		return false
	}
	if v < 0 && !contains([]string{"rxDbm", "txDbm", "temperature", "certDays", "signal", "attenuation"}, k) {
		return false
	}
	if v > 100 && contains([]string{"cpu", "memory", "disk", "loss", "battery", "supply", "utilization"}, k) {
		return false
	}
	if v != 0 && v != 1 && contains([]string{"active", "los", "dyingGasp", "mains", "serviceUp", "backupOK", "recording", "avActive", "smartOK"}, k) {
		return false
	}
	p.Metrics[k] = round(v)
	return true
}
func health(p *point) {
	if p.Metrics["los"] == 1 || p.Metrics["dyingGasp"] == 1 {
		p.State = "down"
	}
	if v, ok := p.Metrics["serviceUp"]; ok && v == 0 {
		p.State = "down"
	}
	if p.State == "up" {
		for _, k := range []string{"mains", "recording", "avActive", "smartOK", "backupOK"} {
			if v, ok := p.Metrics[k]; ok && v == 0 {
				p.State = "degraded"
			}
		}
	}
}
func webCheck(t target) error {
	u, err := url.Parse(t.Address)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !contains([]string{"https", "http"}, u.Scheme) {
		return errors.New("endereço HTTP(S) explícito sem senha, parâmetros ou fragmentos obrigatório")
	}
	if u.Scheme != "https" && !net.ParseIP(u.Hostname()).IsLoopback() && (t.Type != "http" || t.Credential != "" || t.Family == "link") {
		return errors.New("a conexão de gestão e a prova de link exigem HTTPS")
	}
	if t.Type == "http" && t.Credential != "" {
		return incompatible
	}
	if t.Family == "link" && t.SourceIP == "" {
		return errors.New("informe o IP local com rota exclusiva do link")
	}
	if t.SourceIP != "" && net.ParseIP(t.SourceIP) == nil {
		return errors.New("IP de origem inválido")
	}
	if route := t.Tags["router"]; route != "" && (!tag.MatchString(route) || net.ParseIP(t.Tags["gateway"]) == nil && !tag.MatchString(t.Tags["gateway"])) {
		return errors.New("informe o roteador e gateway utilizados como evidência de rota")
	}
	return nil
}
func transport(t target) *http.Client {
	c := offlineClient(time.Duration(t.Timeout) * time.Second)
	d := &net.Dialer{}
	if t.SourceIP != "" {
		d.LocalAddr = &net.TCPAddr{IP: net.ParseIP(t.SourceIP)}
	}
	tr := c.Transport.(*http.Transport)
	tr.DialContext = d.DialContext
	tr.DisableCompression = true
	return c
}
func request(ctx context.Context, c *http.Client, t target, k secret, method, suffix string, body, output any, etag string) (string, error) {
	var buffer bytes.Buffer
	if body != nil {
		if e := json.NewEncoder(&buffer).Encode(body); e != nil {
			return "", e
		}
	}
	req, e := http.NewRequestWithContext(ctx, method, strings.TrimRight(t.Address, "/")+suffix, &buffer)
	if e != nil {
		return "", errUnverified
	}
	if t.Type == "prometheus" {
		req.Header.Set("Accept", "text/plain")
	} else {
		req.Header.Set("Accept", "application/json")
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if etag != "" {
		req.Header.Set("If-Match", etag)
	}
	if t.Credential != "" {
		if !k.Available || k.Password == "" {
			return "", errUnverified
		}
		switch t.Type {
		case "unifi":
			req.Header.Set("X-API-Key", k.Password)
		case "uisp":
			req.Header.Set("X-Auth-Token", k.Password)
		case "omada":
			if strings.HasPrefix(k.Password, "AK-") {
				req.Header.Set("Authorization", k.Password)
			} else {
				req.Header.Set("Authorization", "AccessToken="+k.Password)
			}
		case "prometheus":
			if k.Username == "" {
				req.Header.Set("Authorization", "Bearer "+k.Password)
			} else {
				req.SetBasicAuth(k.Username, k.Password)
			}
		default:
			req.SetBasicAuth(k.Username, k.Password)
		}
	}
	resp, e := c.Do(req)
	if e != nil {
		return "", errUnverified
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", httpError(resp.StatusCode)
	}
	if output == nil {
		return resp.Header.Get("ETag"), nil
	}
	raw, e := io.ReadAll(io.LimitReader(resp.Body, 4<<20+1))
	if e != nil || len(raw) > 4<<20 {
		return "", errUnverified
	}
	switch out := output.(type) {
	case *[]byte:
		*out = raw
	default:
		if json.Unmarshal(raw, output) != nil {
			return "", errUnverified
		}
	}
	return resp.Header.Get("ETag"), nil
}
func checkHTTP(ctx context.Context, t target, _ secret) ([]point, error) {
	p := makePoint(t)
	p.Facts["service"] = trim(t.Tags["service"], 90)
	c := transport(t)
	defer c.CloseIdleConnections()
	attempts := 1
	if t.Family == "link" {
		attempts = 3
	}
	var latency []float64
	if t.SourceIP != "" {
		// Sem o endereço local não há como concluir que o provedor está fora.
		if !hasSource(t.SourceIP) {
			p.Missing = []string{"IP de origem ausente neste agente."}
			return []point{p}, nil
		}
	}
	for i := 0; i < attempts; i++ {
		if ctx.Err() != nil {
			break
		}
		cc, cancel := context.WithTimeout(ctx, time.Duration(t.Timeout)*time.Second/time.Duration(attempts))
		req, e := http.NewRequestWithContext(cc, http.MethodGet, t.Address, nil)
		if e != nil {
			cancel()
			return nil, errUnverified
		}
		req.Close = true
		begin := time.Now()
		resp, e := c.Do(req)
		if e == nil {
			elapsed := float64(time.Since(begin).Microseconds()) / 1000
			ok := resp.StatusCode >= 200 && resp.StatusCode < 300
			if resp.TLS != nil && len(resp.TLS.PeerCertificates) > 0 {
				put(&p, "certDays", math.Floor(time.Until(resp.TLS.PeerCertificates[0].NotAfter).Hours()/24))
			}
			if expected := t.Tags["contains"]; expected != "" {
				raw, err := io.ReadAll(io.LimitReader(resp.Body, 65536))
				ok = ok && err == nil && bytes.Contains(raw, []byte(expected))
			}
			if ok {
				latency = append(latency, elapsed)
			}
			resp.Body.Close()
			p.Facts["status"] = "HTTP " + strconv.Itoa(resp.StatusCode)
		}
		cancel()
	}
	if len(latency) == 0 {
		p.State = "down"
	} else if len(latency) < attempts {
		p.State = "degraded"
	} else {
		p.State = "up"
	}
	if t.Family == "link" {
		p.Facts["policy"] = "Amostras HTTPS pela origem " + t.SourceIP
		put(&p, "loss", 100*float64(attempts-len(latency))/float64(attempts))
	} else {
		put(&p, "serviceUp", flagOf(len(latency) > 0))
	}
	var total, diff float64
	for i, x := range latency {
		total += x
		if i > 0 {
			diff += math.Abs(x - latency[i-1])
		}
	}
	if len(latency) > 0 {
		put(&p, "latency", total/float64(len(latency)))
	}
	if len(latency) > 1 {
		put(&p, "jitter", diff/float64(len(latency)-1))
	}
	return []point{p}, nil
}
func flagOf(v bool) float64 {
	if v {
		return 1
	}
	return 0
}
func hasSource(addr string) bool {
	rows, _ := net.InterfaceAddrs()
	for _, a := range rows {
		ip, _, e := net.ParseCIDR(a.String())
		if e == nil && ip.Equal(net.ParseIP(addr)) {
			return true
		}
	}
	return false
}

var dnsName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9.-]{0,250}$`)

func checkNamedDNS(t target) error {
	if !dnsName.MatchString(t.Address) || t.Credential != "" || t.Family != "service" {
		return incompatible
	}
	if v := t.Tags["expected"]; v != "" && net.ParseIP(v) == nil {
		return incompatible
	}
	if v := t.Tags["resolver"]; v != "" && net.ParseIP(v) == nil {
		return incompatible
	}
	return nil
}
func probeDNS(ctx context.Context, t target, _ secret) ([]point, error) {
	p := makePoint(t)
	r := net.DefaultResolver
	if v := t.Tags["resolver"]; v != "" {
		p.Facts["dns"] = v
		r = &net.Resolver{PreferGo: true, Dial: func(c context.Context, n, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(c, n, net.JoinHostPort(v, "53"))
		}}
	}
	start := time.Now()
	found, err := r.LookupIPAddr(ctx, t.Address)
	ok := err == nil && len(found) > 0 && t.Tags["expected"] == ""
	for _, row := range found {
		if row.IP.Equal(net.ParseIP(t.Tags["expected"])) {
			ok = true
		}
	}
	p.State = "up"
	p.Facts["service"] = "DNS"
	put(&p, "serviceUp", flagOf(ok))
	if err == nil {
		put(&p, "latency", float64(time.Since(start).Microseconds())/1e3)
	}
	health(&p)
	return []point{p}, nil
}
func systemCheck(t target) error {
	if t.Family != "service" || !tag.MatchString(t.Address) || t.Credential != "" {
		return incompatible
	}
	return nil
}
func systemReading(ctx context.Context, t target, _ secret) ([]point, error) {
	p := makePoint(t)
	p.Facts["service"] = t.Address
	ok, err := runningService(ctx, t.Address)
	if err != nil {
		return nil, err
	}
	p.State = "up"
	put(&p, "serviceUp", flagOf(ok))
	health(&p)
	return []point{p}, nil
}
func backupCheck(t target) error {
	n, e := strconv.Atoi(t.Tags["maxHours"])
	if !filepath.IsAbs(t.Address) || e != nil || n <= 0 || n > 8760 || t.Family != "service" || t.Credential != "" {
		return errors.New("informe um arquivo absoluto e a idade máxima em horas")
	}
	if h := t.Tags["sha256"]; h != "" {
		if raw, e := hex.DecodeString(h); e != nil || len(raw) != 32 {
			return incompatible
		}
	}
	return nil
}
func backupReading(ctx context.Context, t target, _ secret) ([]point, error) {
	p := makePoint(t)
	p.Facts["service"] = "Backup"
	info, e := os.Lstat(t.Address)
	if e != nil && !os.IsNotExist(e) {
		return nil, e
	}
	hours, _ := strconv.Atoi(t.Tags["maxHours"])
	ok := false
	if e == nil && info.Mode().IsRegular() && info.Size() > 0 {
		age := time.Since(info.ModTime()).Hours()
		if age < 0 {
			return nil, errUnverified
		}
		put(&p, "backupAge", age)
		p.Facts["lastBackup"] = info.ModTime().UTC().Format(time.RFC3339)
		ok = age <= float64(hours)
		if expected := t.Tags["sha256"]; expected != "" {
			f, err := os.Open(t.Address)
			if err != nil {
				return nil, err
			}
			defer f.Close()
			h := sha256.New()
			buf := make([]byte, 65536)
			for {
				if ctx.Err() != nil {
					return nil, ctx.Err()
				}
				n, err := f.Read(buf)
				h.Write(buf[:n])
				if err == io.EOF {
					break
				}
				if err != nil {
					return nil, err
				}
			}
			ok = ok && strings.EqualFold(hex.EncodeToString(h.Sum(nil)), expected)
			p.Facts["policy"] = "Idade e integridade SHA-256"
		} else {
			p.Facts["policy"] = "Idade e tamanho. Restauração pendente de validação."
		}
	}
	p.State = "up"
	put(&p, "backupOK", flagOf(ok))
	health(&p)
	return []point{p}, nil
}
func dockerReading(ctx context.Context, t target, k secret) ([]point, error) {
	p := makePoint(t)
	p.Facts["service"] = "Docker"
	c := transport(t)
	defer c.CloseIdleConnections()
	var row struct {
		State struct {
			Running bool
			Health  *struct{ Status string }
		}
	}
	_, err := request(ctx, c, t, k, "GET", "/containers/"+url.PathEscape(t.Tags["container"])+"/json", nil, &row, "")
	if err != nil {
		return nil, err
	}
	p.State = "up"
	ok := row.State.Running
	if h := row.State.Health; h != nil {
		p.Facts["status"] = trim(h.Status, 60)
		if h.Status == "starting" {
			p.State = "unknown"
			return []point{p}, nil
		}
		ok = ok && h.Status == "healthy"
	} else {
		p.Missing = []string{"Contêiner sem verificação funcional de saúde."}
	}
	put(&p, "serviceUp", flagOf(ok))
	health(&p)
	return []point{p}, nil
}

var metricExpression = regexp.MustCompile(`^[a-zA-Z_:][a-zA-Z_:0-9]{0,126}$`)

func prometheusCheck(t target) error {
	if err := webCheck(t); err != nil {
		return err
	}
	if len(t.Metrics) == 0 || len(t.Metrics) > 40 {
		return incompatible
	}
	for k, source := range t.Metrics {
		if !contains(numericNames, k) || !metricExpression.MatchString(source) {
			return incompatible
		}
	}
	return nil
}
func prometheusReading(ctx context.Context, t target, k secret) ([]point, error) {
	p := makePoint(t)
	p.Facts["service"] = trim(t.Tags["service"], 90)
	c := transport(t)
	defer c.CloseIdleConnections()
	var payload []byte
	_, err := request(ctx, c, t, k, "GET", "", nil, &payload, "")
	if err != nil {
		return nil, err
	}
	sc := bufio.NewScanner(bytes.NewReader(payload))
	seen := map[string][]float64{}
	for sc.Scan() {
		line := strings.Fields(sc.Text())
		// Conjuntos de rótulos ambíguos não são atribuídos a um único ativo.
		if len(line) < 2 || !metricExpression.MatchString(line[0]) {
			continue
		}
		value, err := strconv.ParseFloat(line[1], 64)
		if err != nil {
			continue
		}
		seen[line[0]] = append(seen[line[0]], value)
	}
	if sc.Err() != nil {
		return nil, errUnverified
	}
	for field, source := range t.Metrics {
		nums := seen[source]
		if len(nums) != 1 || !put(&p, field, nums[0]) {
			if len(p.Missing) < 18 {
				p.Missing = append(p.Missing, fmt.Sprintf("Sem valor inequívoco para %s.", field))
			}
		}
	}
	if len(p.Metrics) > 0 {
		p.State = "up"
	}
	if _, ok := t.Metrics["serviceUp"]; ok {
		if _, ok = p.Metrics["serviceUp"]; !ok {
			p.State = "unknown"
		}
	}
	health(&p)
	return []point{p}, nil
}
