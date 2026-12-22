package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

type execution struct {
	state   string
	message string
}
type localPlan struct {
	spec intent
	run  func(context.Context, func() bool) execution
}
type profile struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Kind    string   `json:"kind"`
	Changes []change `json:"changes"`
}
type change struct {
	Resource string `json:"resource"`
	ID       string `json:"id"`
	Field    string `json:"field"`
	Value    string `json:"value"`
}
type provisioner struct {
	validate func(target, profile) error
	prepare  func(*installation, target, point) []localPlan
}

var provisioners = map[string]provisioner{}

func checkProfiles(t target) error {
	if len(t.Profiles) == 0 {
		return nil
	}
	driver, ok := provisioners[t.Type]
	if !ok || len(t.Profiles) > 18 || t.Credential == "portal" {
		return errors.New("perfis exigem conector compatível e autorização local")
	}
	seen := map[string]bool{"refresh": true, "restore": true, "update": true}
	for _, p := range t.Profiles {
		if !tag.MatchString(p.ID) || p.Title == "" || trim(p.Title, 90) != p.Title || seen[p.ID] {
			return errors.New("identificação inválida ou repetida no perfil")
		}
		seen[p.ID] = true
		if err := driver.validate(t, p); err != nil {
			return fmt.Errorf("perfil %s: %w", p.ID, err)
		}
	}
	return nil
}
func refreshIntent(uid string) intent {
	return intent{ID: "refresh", Kind: "refresh", Title: "Atualizar leituras", Hash: hashValue([]string{"refresh", uid, version}), Risk: "Baixo", Steps: []string{"Repetir a coleta dos sensores locais autorizados"}, Checks: []string{"Conferir a resposta e o envio ao portal"}, Recovery: "Sem alteração de configuração"}
}
func (s *installation) attachPlans(ctx context.Context, points []point) {
	s.plans = map[string]localPlan{}
	targets := map[string]target{}
	for _, t := range s.cfg.Targets {
		targets[t.UID] = t
	}
	for i := range points {
		p := &points[i]
		p.Capabilities = nil
		add := func(op localPlan) {
			p.Capabilities = append(p.Capabilities, op.spec)
			s.plans[p.UID+"/"+op.spec.ID] = op
		}
		if p.UID == "self" {
			add(localPlan{spec: refreshIntent(p.UID), run: func(_ context.Context, check func() bool) execution {
				if !check() {
					return execution{"Cancelada", "Autorização encerrada antes da coleta."}
				}
				return execution{"Validada", "Nova coleta solicitada. Confira a hora do sinal no painel."}
			}})
			if s.cfg.Release != nil {
				if plan, err := s.updatePlan(ctx); err == nil {
					add(plan)
				}
			}
		}
		if t, ok := targets[p.UID]; ok && len(t.Profiles) > 0 {
			if d, found := provisioners[t.Type]; found {
				for _, v := range d.prepare(s, t, *p) {
					add(v)
				}
			}
		}
	}
}
func (s *installation) execute(ctx context.Context, list []offer) (bool, error) {
	processed := false
	for _, job := range list {
		op, ok := s.plans[job.UID+"/"+job.Action]
		if !ok || op.spec.Hash != job.Hash || time.Now().UnixMilli() >= job.ExpiresAt {
			continue
		}
		claim := map[string]any{"id": job.ID, "uid": job.UID, "hash": job.Hash}
		var permit struct {
			Delivery  string `json:"delivery"`
			ExpiresAt int64  `json:"expiresAt"`
		}
		if err := s.post(ctx, "lease", claim, &permit); err != nil {
			if errors.Is(err, httpError(409)) || errors.Is(err, httpError(404)) {
				continue
			}
			return processed, err
		}
		if len(permit.Delivery) != 32 || permit.ExpiresAt != job.ExpiresAt {
			continue
		}
		claim["delivery"] = permit.Delivery
		cc, cancel := context.WithDeadline(ctx, time.UnixMilli(job.ExpiresAt))
		permitted := func() bool {
			var r struct {
				Continue bool `json:"continue"`
			}
			return cc.Err() == nil && s.post(cc, "lease", claim, &r) == nil && r.Continue
		}
		runCtx := cc
		if op.spec.Kind == "update" {
			runCtx = context.WithValue(cc, leaseClaim{}, pendingUpdate{Approval: updateClaim{ID: job.ID, UID: job.UID, Hash: job.Hash, Delivery: permit.Delivery}, ExpiresAt: job.ExpiresAt})
		}
		result := op.run(runCtx, permitted)
		cancel()
		if op.spec.Kind == "update" && result.state == staged {
			// O supervisor envia o resultado somente após revalidar a janela e a saúde da nova versão.
			processed = true
			continue
		}
		p := outcome{ID: job.ID, Delivery: permit.Delivery, State: result.state, Detail: result.message}
		if err := s.q.save(record{Samples: []point{}, Results: []outcome{p}}); err != nil {
			return false, err
		}
		processed = true
	}
	return processed, nil
}
