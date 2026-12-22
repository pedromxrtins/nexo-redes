package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/mem"
)

type settings struct {
	EndpointReportSeconds int            `json:"endpointReportSeconds"`
	QueueMB               int            `json:"queueMB"`
	Inventory             bool           `json:"inventory"`
	Neighbors             bool           `json:"neighbors"`
	NeighborNetworks      []string       `json:"neighborNetworks,omitempty"`
	Software              bool           `json:"software"`
	Targets               []target       `json:"targets"`
	Release               *releaseSource `json:"release"`
}
type target struct {
	UID        string            `json:"uid"`
	Name       string            `json:"name"`
	Type       string            `json:"type"`
	Family     string            `json:"family"`
	Address    string            `json:"address"`
	IP         string            `json:"ip"`
	Parent     string            `json:"parent"`
	Port       string            `json:"port"`
	SourceIP   string            `json:"sourceIP"`
	Credential string            `json:"credential"`
	Timeout    int               `json:"timeout"`
	Tags       map[string]string `json:"tags"`
	Metrics    map[string]string `json:"metrics"`
	Profiles   []profile         `json:"profiles"`
}
type secret struct {
	Username  string `json:"username"`
	Password  string `json:"password"`
	Available bool   `json:"available"`
}
type driver struct {
	validate func(target) error
	read     func(context.Context, target, secret) ([]point, error)
}

var drivers = map[string]driver{}
var tag = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.@-]{0,62}$`)
var forbidden = regexp.MustCompile(`(?i)https?://|bearer\s+|(?:secret|community|senha|password|token|key)\s*[:=]|private key|show-sensitive|(?:^|\s)(?:source|on-event|on-up|on-down)\s*=|/system[ /]+script\s+(?:add|set)`)
var families = map[string]bool{"host": true, "server": true, "switch": true, "router": true, "ap": true, "printer": true, "camera": true, "recorder": true, "phone": true, "ups": true, "onu": true, "olt": true, "link": true, "service": true, "flow": true, "unknown": true}

func trim(s string, n int) string {
	s = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return ' '
		}
		return r
	}, s)), " ")
	if forbidden.MatchString(s) {
		return ""
	}
	if len(s) > n {
		b := []rune(s)
		for len(string(b)) > n {
			b = b[:len(b)-1]
		}
		s = string(b)
	}
	return s
}
func decodeFile(name string, out any) error {
	f, err := os.Open(name)
	if err != nil {
		return err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 4*1024*1024 {
		return errors.New("arquivo local fora dos limites")
	}
	decoder := json.NewDecoder(f)
	decoder.DisallowUnknownFields()
	if err = decoder.Decode(out); err != nil {
		return errors.New("JSON inválido ou campo não reconhecido")
	}
	if decoder.Decode(new(any)) != io.EOF {
		return errors.New("conteúdo excedente depois do JSON")
	}
	return nil
}
func loadSettings(dir, mode string) (settings, error) {
	cfg := settings{QueueMB: 64}
	if !exists(dir, "agent.json") {
		return cfg, nil
	}
	if err := decodeFile(filepath.Join(dir, "agent.json"), &cfg); err != nil {
		return cfg, err
	}
	if cfg.QueueMB < 4 || cfg.QueueMB > 1024 || len(cfg.Targets) > 128 {
		return cfg, errors.New("limites de fila ou quantidade de coletores inválidos")
	}
	if age := cfg.EndpointReportSeconds; age != 0 && (mode != "endpoint" || age < 10 || age > 86400) {
		return cfg, errors.New("relatório de endpoint exige modo endpoint e validade entre 10 e 86400 segundos")
	}
	if cfg.Neighbors || len(cfg.NeighborNetworks) > 0 {
		if mode != "network" || !cfg.Neighbors || len(cfg.NeighborNetworks) < 1 || len(cfg.NeighborNetworks) > 32 {
			return cfg, errors.New("a vizinhança exige modo de rede e de 1 a 32 sub-redes privadas autorizadas")
		}
		for _, block := range cfg.NeighborNetworks {
			if !allowedSubnet(block) {
				return cfg, errors.New("use apenas endereços de rede IPv4 privados no formato CIDR")
			}
		}
	}
	if cfg.Release != nil {
		if err := cfg.Release.check(); err != nil {
			return cfg, err
		}
	}
	names := map[string]bool{"self": true}
	for i := range cfg.Targets {
		t := &cfg.Targets[i]
		if t.IP != "" && net.ParseIP(t.IP) == nil {
			return cfg, errors.New("IP de gestão inválido")
		}
		if t.Timeout == 0 {
			t.Timeout = 5
		}
		if names[t.UID] || !tag.MatchString(t.UID) || strings.TrimSpace(t.Name) == "" || trim(t.Name, 100) != t.Name || !families[t.Family] || t.Timeout < 1 || t.Timeout > 20 {
			return cfg, fmt.Errorf("identificação, família ou prazo inválido no coletor %d", i+1)
		}
		if mode == "endpoint" && (!contains([]string{"server", "service", "host"}, t.Family) || !contains([]string{"http", "system", "backup", "docker", "prometheus", "redfish"}, t.Type) || t.Credential == "portal") {
			return cfg, errors.New("conector exige agente de rede")
		}
		if t.Credential != "" && !tag.MatchString(t.Credential) {
			return cfg, errors.New("referência ao cofre inválida")
		}
		if t.Credential == "portal" && !contains([]string{"routeros", "unifi", "uisp", "omada", "redfish", "prometheus", "snmp", "ups"}, t.Type) {
			return cfg, errors.New("este conector não aceita credencial do portal")
		}
		if t.Parent != "" && !tag.MatchString(t.Parent) || t.Parent == t.UID {
			return cfg, errors.New("dependência inválida")
		}
		d, ok := drivers[t.Type]
		if !ok {
			return cfg, fmt.Errorf("conector não suportado na posição %d", i+1)
		}
		if err := d.validate(*t); err != nil {
			return cfg, fmt.Errorf("coletor %s: %w", t.UID, err)
		}
		if err := checkProfiles(*t); err != nil {
			return cfg, err
		}
		names[t.UID] = true
	}
	for _, v := range cfg.Targets {
		if v.Parent != "" && !names[v.Parent] || v.Tags["router"] != "" && !names[v.Tags["router"]] {
			return cfg, errors.New("equipamento de referência não encontrado")
		}
	}
	return cfg, validateTopology(cfg)
}
func contains(items []string, s string) bool {
	for _, v := range items {
		if v == s {
			return true
		}
	}
	return false
}
func makePoint(t target) point {
	return point{UID: t.UID, Name: t.Name, Parent: t.Parent, Source: t.Type, Family: t.Family, Port: trim(t.Port, 65), IP: t.IP, State: "unknown", Metrics: map[string]float64{}, Facts: map[string]string{}}
}
func hashValue(v any) string {
	b, _ := json.Marshal(v)
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}
func round(n float64) float64 { return math.Round(n*100) / 100 }
func hostReading(ctx context.Context, cfg settings) point {
	family := "host"
	if runtime.GOOS == "linux" {
		family = "server"
	}
	p := makePoint(target{UID: "self", Name: "Agente local", Family: family, Type: "agent"})
	p.State = "up"
	if h, e := host.InfoWithContext(ctx); e == nil {
		if cfg.Inventory && trim(h.Hostname, 96) != "" {
			p.Name = trim(h.Hostname, 96)
			p.Facts["hostname"] = p.Name
		}
		p.Facts["os"] = trim(h.Platform+" "+h.PlatformVersion, 100)
		p.Facts["build"] = trim(h.KernelVersion+" "+h.KernelArch, 100)
		p.Metrics["uptime"] = float64(h.Uptime)
	}
	if usage, err := cpu.PercentWithContext(ctx, 250*time.Millisecond, false); err == nil && len(usage) > 0 {
		p.Metrics["cpu"] = round(usage[0])
	}
	if m, e := mem.VirtualMemoryWithContext(ctx); e == nil {
		p.Metrics["memory"] = round(m.UsedPercent)
		p.Metrics["ramGB"] = round(float64(m.Total) / (1 << 30))
	}
	if d, e := disk.UsageWithContext(ctx, diskPath()); e == nil {
		p.Metrics["disk"] = round(d.UsedPercent)
		p.Metrics["freeGB"] = round(float64(d.Free) / (1 << 30))
	}
	if cfg.Inventory {
		localInventory(&p)
		hardwareReading(ctx, &p)
	}
	if cfg.Software {
		listInstalled(&p)
	}
	p.Capabilities = []intent{refreshIntent("self")}
	return p
}

type installation struct {
	connection
	q     backlog
	cfg   settings
	plans map[string]localPlan
}

func (s *installation) credential(ctx context.Context, t target) (secret, error) {
	var v secret
	if t.Credential == "" {
		return v, nil
	}
	if t.Credential == "portal" {
		err := s.post(ctx, "credential", map[string]string{"uid": t.UID, "purpose": t.Type}, &v)
		if err != nil || !v.Available {
			return secret{}, errors.New("aguardando autorização do cofre")
		}
		return v, nil
	}
	if s.q.read("vault-"+t.Credential+".bin", &v) != nil {
		return v, errors.New("credencial local indisponível")
	}
	return v, nil
}
func (s *installation) collect(ctx context.Context) []point {
	var all []point
	var mu sync.Mutex
	var wg sync.WaitGroup
	store := func(points []point) {
		mu.Lock()
		defer mu.Unlock()
		for _, item := range points {
			if item.ObservedAt == 0 {
				item.ObservedAt = time.Now().UnixMilli()
			}
			all = append(all, item)
		}
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		p := hostReading(ctx, s.cfg)
		if s.Mode == "endpoint" && s.cfg.EndpointReportSeconds > 0 {
			if e := readEndpointStatus(s.q.dir, s.cfg.EndpointReportSeconds, &p); e != nil {
				p.Missing = append(p.Missing, "Relatório de endpoint ausente, incompatível ou vencido.")
			}
		}
		var a activation
		if s.q.read("activation.bin", &a) == nil && a.Result != "" {
			p.Facts["status"] = a.Result
		}
		store([]point{p})
	}()
	if s.cfg.Neighbors {
		wg.Add(1)
		go func() { defer wg.Done(); store(neighbors(s.cfg.NeighborNetworks)) }()
	}
	pool := make(chan struct{}, 8)
	for _, t := range s.cfg.Targets {
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		pool <- struct{}{}
		go func(t target) {
			defer wg.Done()
			defer func() { <-pool }()
			cc, cancel := context.WithTimeout(ctx, time.Duration(t.Timeout)*time.Second)
			defer cancel()
			key, err := s.credential(cc, t)
			var points []point
			if err == nil {
				points, err = drivers[t.Type].read(cc, t, key)
			}
			if err != nil || len(points) == 0 {
				p := makePoint(t)
				p.Missing = []string{"Coleta indisponível. Confira acesso, compatibilidade e permissões."}
				if t.Credential == "portal" && !key.Available {
					p.Missing = []string{"Autorize uma leitura no cofre para este equipamento."}
				}
				points = []point{p}
			}
			store(points)
		}(t)
	}
	wg.Wait()
	sort.SliceStable(all, func(i, j int) bool { return all[i].UID < all[j].UID })
	linkEvidence(all, s.cfg.Targets)
	s.attachPlans(ctx, all)
	return all
}
