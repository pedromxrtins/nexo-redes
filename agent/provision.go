package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

func init() {
	for _, connector := range []string{"routeros", "redfish"} {
		provisioners[connector] = provisioner{validateProfile, devicePlans}
	}
}
func resourceDigest(rows []resource) string {
	var parts []string
	for _, r := range rows {
		prefix := r.Section + "\x00" + r.Key + "\x00"
		parts = append(parts, hex.EncodeToString([]byte(prefix)))
		for k, v := range r.Values {
			parts = append(parts, hex.EncodeToString([]byte(prefix+k+"\x00"+v)))
		}
	}
	sort.Strings(parts)
	sum := sha256.Sum256([]byte(strings.Join(parts, "\n")))
	return hex.EncodeToString(sum[:])
}
func validateProfile(t target, p profile) error {
	if t.Tags["model"] == "" || t.Tags["firmware"] == "" || t.Tags["serial"] == "" || t.Tags["recovery"] != "verified" || t.Tags["management"] != "confirmed" {
		return errors.New("confirme acesso de gestão e recuperação e fixe modelo, versão e série")
	}
	if len(p.Changes) < 1 || len(p.Changes) > 16 {
		return incompatible
	}
	seen := map[string]bool{}
	values := map[string]map[string]bool{}
	for _, v := range p.Changes {
		if seen[v.Resource+"/"+v.ID] {
			return errors.New("recurso repetido no modelo")
		}
		seen[v.Resource+"/"+v.ID] = true
		if t.Type == "redfish" {
			if p.Kind != "assetTag" || v.Resource != "system" || v.ID != t.Tags["id"] || v.Field != "description" || !tag.MatchString(v.Value) {
				return incompatible
			}
			continue
		}
		if !routerID.MatchString(v.ID) {
			return incompatible
		}
		n, e := strconv.Atoi(v.Value)
		if e != nil || strconv.Itoa(n) != v.Value {
			return incompatible
		}
		if values[v.Resource] == nil {
			values[v.Resource] = map[string]bool{}
		}
		if values[v.Resource][v.Value] {
			return errors.New("prioridade, rede ou porta repetida")
		}
		values[v.Resource][v.Value] = true
		switch v.Resource + "." + v.Field {
		case "route.distance":
			if n < 1 || n > 254 {
				return incompatible
			}
		case "vlan.vlan":
			if n < 1 || n > 4094 {
				return incompatible
			}
		case "wireguard.port":
			if n < 1024 || n > 65535 {
				return incompatible
			}
		default:
			return errors.New("o modelo só permite prioridade de rota, VLAN e porta WireGuard em entradas desativadas")
		}
	}
	if t.Type == "routeros" {
		if p.Kind != "dual-wan" && p.Kind != "staging" {
			return incompatible
		}
		if p.Kind == "dual-wan" && (len(values["route"]) != 2 || len(values["vlan"]) != 2 || len(values["wireguard"]) != 1) {
			return errors.New("use duas prioridades, duas VLANs distintas e uma porta WireGuard")
		}
	}
	return nil
}

type backup struct {
	Prior   []resource
	After   string
	Inverse []change
	Device  string
}

func byKey(rows []resource, op change) *resource {
	for i := range rows {
		if rows[i].Section == op.Resource && rows[i].Key == op.ID {
			return &rows[i]
		}
	}
	return nil
}
func invert(rows []resource, ops []change) ([]change, error) {
	reverse := make([]change, 0, len(ops))
	for _, op := range ops {
		r := byKey(rows, op)
		if r == nil {
			return nil, errUnverified
		}
		if op.Resource != "system" && r.Values["disabled"] != "true" {
			return nil, errUnverified
		}
		if op.Resource == "route" && (r.Values["destination"] != "0.0.0.0/0" || r.Values["gateway"] == "") {
			return nil, errUnverified
		}
		if op.Resource == "vlan" && r.Values["interface"] == "" {
			return nil, errUnverified
		}
		old, found := r.Values[op.Field]
		if !found {
			return nil, errUnverified
		}
		if op.Resource != "system" {
			if _, e := strconv.Atoi(old); e != nil {
				return nil, errUnverified
			}
		} else if old != "" && !tag.MatchString(old) {
			return nil, errUnverified
		}
		reverse = append(reverse, change{op.Resource, op.ID, op.Field, old})
	}
	return reverse, nil
}
func applyCopy(rows []resource, ops []change) []resource {
	result := make([]resource, len(rows))
	for i, r := range rows {
		updated := resource{Section: r.Section, Key: r.Key, Values: map[string]string{}}
		for key, value := range r.Values {
			updated.Values[key] = value
		}
		result[i] = updated
	}
	for _, v := range ops {
		if r := byKey(result, v); r != nil {
			r.Values[v.Field] = v.Value
		}
	}
	return result
}
func supported(t target, p point) bool {
	return len(p.Snapshot) > 0 && p.Serial != "" && p.State == "up" && p.Serial == t.Tags["serial"] && p.Facts["model"] == t.Tags["model"] && p.Facts["firmware"] == t.Tags["firmware"] && (t.Type != "redfish" || p.etag != "")
}
func backupFile(t target) string { return "recovery-" + hashValue(t.UID) + ".bin" }
func devicePlans(s *installation, t target, p point) []localPlan {
	if !supported(t, p) || exists(s.q.dir, "pending-"+hashValue(t.UID)+".bin") {
		return nil
	}
	var out []localPlan
	build := func(id, title, kind string, ops []change, restore string) {
		reverse, e := invert(p.Snapshot, ops)
		if e != nil {
			return
		}
		var steps []string
		for i, item := range ops {
			if reverse[i].Value != item.Value {
				steps = append(steps, fmt.Sprintf("%s %s · %s de %s para %s", item.Resource, item.ID, item.Field, first(reverse[i].Value, "vazio"), first(item.Value, "vazio")))
			}
		}
		if len(steps) == 0 {
			return
		}
		if kind == "restore" && resourceDigest(applyCopy(p.Snapshot, ops)) != restore {
			return
		}
		if t.Type == "routeros" {
			steps = append(steps, "Manter as entradas desativadas. Ativação presencial após testes de conectividade.")
		}
		h := hashValue([]any{t, version, id, resourceDigest(p.Snapshot), ops, restore})
		r := intent{ID: id, Kind: kind, Title: title, Hash: h, Risk: "Moderado", RestoreDigest: restore, ResultDigest: resourceDigest(applyCopy(p.Snapshot, ops)), Steps: steps, Checks: []string{"Revalidar identificação, versão e acesso de gestão", "Conferir cópia protegida e reler a configuração a cada etapa"}, Recovery: "Desfazer somente os campos alterados e conferir a cópia anterior. Em caso de divergência, interromper e revisar localmente."}
		out = append(out, localPlan{r, func(ctx context.Context, allowed func() bool) execution {
			key, e := s.credential(ctx, t)
			if e != nil {
				return execution{"Recusada", "Credencial local indisponível."}
			}
			verify := func(cc context.Context) (point, error) {
				limit, cancel := context.WithTimeout(cc, time.Duration(t.Timeout)*time.Second)
				defer cancel()
				current, e := drivers[t.Type].read(limit, t, key)
				if e != nil || len(current) != 1 || !supported(t, current[0]) {
					return point{}, errUnverified
				}
				return current[0], nil
			}
			send := func(cc context.Context, v change, rev string) error { return patchField(cc, t, key, v, rev) }
			return runChanges(ctx, s.q.storage, t, p.Snapshot, ops, reverse, verify, send, allowed)
		}})
	}
	for _, pr := range t.Profiles {
		if validateProfile(t, pr) != nil {
			continue
		}
		if pr.Kind == "dual-wan" {
			gw := map[string]bool{}
			for _, v := range pr.Changes {
				if v.Resource == "route" {
					if r := byKey(p.Snapshot, v); r != nil {
						gw[r.Values["gateway"]] = true
					}
				}
			}
			if len(gw) != 2 {
				continue
			}
		}
		build(pr.ID, pr.Title, "profile", pr.Changes, "")
	}
	var prev backup
	if s.q.read(backupFile(t), &prev) == nil && prev.Device == p.Serial && prev.After == resourceDigest(p.Snapshot) {
		build("restore", "Restaurar os campos da versão anterior", "restore", prev.Inverse, resourceDigest(prev.Prior))
	}
	return out
}

var decimal = regexp.MustCompile(`^[0-9]{1,5}$`)

func patchField(ctx context.Context, t target, k secret, v change, etag string) error {
	c := transport(t)
	defer c.CloseIdleConnections()
	suffix, field := "", ""
	if t.Type == "routeros" {
		if !routerID.MatchString(v.ID) || !decimal.MatchString(v.Value) {
			return incompatible
		}
		switch v.Resource + "." + v.Field {
		case "route.distance":
			suffix = "/rest/ip/route/"
			field = "distance"
		case "vlan.vlan":
			suffix = "/rest/interface/vlan/"
			field = "vlan-id"
		case "wireguard.port":
			suffix = "/rest/interface/wireguard/"
			field = "listen-port"
		default:
			return incompatible
		}
		suffix += url.PathEscape(v.ID)
	} else if t.Type == "redfish" && v.ID == t.Tags["id"] && v.Resource == "system" && v.Field == "description" && etag != "" && (v.Value == "" || tag.MatchString(v.Value)) {
		field = "AssetTag"
	} else {
		return incompatible
	}
	_, err := request(ctx, c, t, k, "PATCH", suffix, map[string]string{field: v.Value}, nil, etag)
	return err
}

type inspect func(context.Context) (point, error)
type changeField func(context.Context, change, string) error

func runChanges(ctx context.Context, disk storage, t target, original []resource, ops, reverse []change, read inspect, send changeField, permitted func() bool) execution {
	if len(ops) == 0 || len(reverse) != len(ops) {
		return execution{"Recusada", "Modelo incompatível."}
	}
	start := resourceDigest(original)
	end := resourceDigest(applyCopy(original, ops))
	last, e := read(ctx)
	if e != nil || resourceDigest(last.Snapshot) != start {
		return execution{"Recusada", "A identificação ou a configuração mudou desde a aprovação."}
	}
	if !permitted() {
		return execution{"Cancelada", "Autorização encerrada antes da mudança."}
	}
	pending := "pending-" + hashValue(t.UID) + ".bin"
	archive := backup{original, end, reverse, t.Tags["serial"]}
	if disk.write(pending, archive) != nil {
		return execution{"Falhou", "Não foi possível preservar a configuração inicial."}
	}
	var check backup
	if disk.read(pending, &check) != nil || hashValue(check) != hashValue(archive) {
		return execution{"Falhou", "Não foi possível verificar a cópia de recuperação."}
	}
	attempted := 0
	rollback := func() execution {
		recovery, stop := context.WithTimeout(context.Background(), time.Duration(max(30, t.Timeout*len(ops)*3))*time.Second)
		defer stop()
		for i := attempted - 1; i >= 0; i-- {
			actual, e := read(recovery)
			if e != nil {
				break
			}
			fingerprint := resourceDigest(actual.Snapshot)
			if fingerprint == resourceDigest(applyCopy(original, ops[:i])) {
				continue
			}
			if fingerprint != resourceDigest(applyCopy(original, ops[:i+1])) {
				break
			}
			if e = send(recovery, reverse[i], actual.etag); e != nil {
				break
			}
		}
		current, e := read(recovery)
		if e == nil && resourceDigest(current.Snapshot) == start {
			_ = removeFile(disk.dir, pending)
			return execution{"Revertida", "Verificação ou autorização interrompida. Estado anterior confirmado."}
		}
		return execution{"Falhou", "Reversão não confirmada. Cópia preservada para recuperação presencial. Suspenda novas alterações."}
	}
	for i, op := range ops {
		if op.Value == reverse[i].Value {
			continue
		}
		if !permitted() || ctx.Err() != nil {
			return rollback()
		}
		if last, e = read(ctx); e != nil || resourceDigest(last.Snapshot) != resourceDigest(applyCopy(original, ops[:i])) {
			return rollback()
		}
		attempted = i + 1
		if e = send(ctx, op, last.etag); e != nil {
			return rollback()
		}
		if last, e = read(ctx); e != nil || resourceDigest(last.Snapshot) != resourceDigest(applyCopy(original, ops[:i+1])) {
			return rollback()
		}
	}
	if !permitted() || resourceDigest(last.Snapshot) != end {
		return rollback()
	}
	if disk.write(backupFile(t), archive) != nil {
		return rollback()
	}
	if removeFile(disk.dir, pending) != nil {
		return execution{"Falhou", "Mudança aplicada, mas é necessário conferir a cópia local."}
	}
	return execution{"Validada", "Conferência concluída. Configuração resultante compatível com a aprovação."}
}
