package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type activation struct {
	Live     *releaseManifest
	Previous *releaseManifest
	Result   string
}
type pulse struct {
	Heartbeat int
	Version   string
	At        int64
}

func releaseName(m releaseManifest) string {
	ext := ""
	if runtime.GOOS == "windows" {
		ext = ".exe"
	}
	return "nexo-" + m.SHA256 + ext
}
func installed(dir string, m *releaseManifest, c *releaseSource) (string, error) {
	if m == nil {
		return os.Executable()
	}
	if c == nil || len(m.SHA256) != 64 || !newer(m.Version, version) {
		return "", errUnverified
	}
	name := filepath.Join(dir, releaseName(*m))
	info, e := os.Lstat(name)
	if e != nil || !info.Mode().IsRegular() || info.Size() > 96<<20 {
		return "", errUnverified
	}
	file, e := os.ReadFile(name)
	if e != nil || !c.validate(*m, file) {
		return "", errUnverified
	}
	return name, nil
}
func (s storage) candidate(c *releaseSource, current *releaseManifest) (*releaseManifest, error) {
	if !exists(s.dir, "candidate.json") {
		return nil, nil
	}
	if c == nil {
		return nil, errUnverified
	}
	var m releaseManifest
	if decodeFile(filepath.Join(s.dir, "candidate.json"), &m) != nil || !newer(m.Version, version) || current != nil && !newer(m.Version, current.Version) {
		return nil, errUnverified
	}
	info, e := os.Lstat(filepath.Join(s.dir, "candidate.bin"))
	if e != nil || !info.Mode().IsRegular() || info.Size() > 96<<20 {
		return nil, errUnverified
	}
	b, e := os.ReadFile(filepath.Join(s.dir, "candidate.bin"))
	if e != nil || !c.validate(m, b) {
		return nil, errUnverified
	}
	if e = atomicFile(s.dir, releaseName(m), b); e != nil {
		return nil, e
	}
	if e = os.Chmod(filepath.Join(s.dir, releaseName(m)), 0700); e != nil {
		return nil, e
	}
	return &m, nil
}
func versionOf(m *releaseManifest) string {
	if m == nil {
		return version
	}
	return m.Version
}
func (s storage) worker(ctx context.Context, m *releaseManifest, c *releaseSource, verify bool) error {
	path, err := installed(s.dir, m, c)
	if err != nil {
		return err
	}
	if verify {
		timeout, stop := context.WithTimeout(ctx, 15*time.Second)
		cmd := exec.CommandContext(timeout, path, "self-test")
		hiddenWorker(cmd)
		output, e := cmd.Output()
		stop()
		if e != nil || strings.TrimSpace(string(output)) != "Nexo Agent "+versionOf(m)+" "+platform+" ok" {
			return errUnverified
		}
	}
	begin := time.Now().UnixMilli()
	timeout, cancel := context.WithTimeout(ctx, 6*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(timeout, path, "once", "--data", s.dir)
	hiddenWorker(cmd)
	cmd.Stderr = os.Stderr
	if err = cmd.Run(); err != nil {
		if ee, ok := err.(*exec.ExitError); ok && ee.ExitCode() == 3 {
			return denied
		}
		return errUnverified
	}
	var p pulse
	if s.read("pulse.bin", &p) != nil || p.Version != versionOf(m) || p.At < begin {
		return errUnverified
	}
	return nil
}

type runner func(context.Context, *releaseManifest, *releaseSource, bool) error

type authorizeActivation func(context.Context, updateClaim) bool

func (s storage) superviseOnce(ctx context.Context, c *releaseSource, launch runner, permitted authorizeActivation) error {
	var a activation
	if exists(s.dir, "activation.bin") {
		if err := s.read("activation.bin", &a); err != nil {
			return err
		}
	}
	m, err := s.candidate(c, a.Live)
	if err != nil || m != nil {
		var task pendingUpdate
		hasPermit := s.read(candidateApproval, &task) == nil
		state := "Recusada"
		if err == nil {
			if !hasPermit || !task.live(*m) {
				state = "Cancelada"
				err = errUnverified
			} else {
				window, stop := context.WithDeadline(ctx, time.UnixMilli(task.ExpiresAt))
				if !permitted(window, task.Approval) || window.Err() != nil {
					state = "Cancelada"
					err = errUnverified
				} else {
					state = "Falhou"
					err = launch(window, m, c, true)
				}
				stop()
			}
		}
		if ctx.Err() != nil || errors.Is(err, denied) {
			return err
		}
		if err == nil {
			a = activation{m, a.Live, "Atualização verificada e ativada"}
			state = "Validada"
		} else if state == "Cancelada" {
			a.Result = "Ativação sem autorização vigente. Versão anterior preservada."
		} else {
			a.Result = "Pacote recusado ou sem sinal de saúde. Versão anterior preservada."
		}
		if e := s.write("activation.bin", a); e != nil {
			return e
		}
		if hasPermit {
			answer := outcome{ID: task.Approval.ID, Delivery: task.Approval.Delivery, State: state, Detail: a.Result}
			q := backlog{storage: s}
			if e := q.save(record{Samples: []point{}, Results: []outcome{answer}}); e != nil {
				return e
			}
		}
		if e := removeFile(s.dir, "candidate.json"); e != nil {
			return e
		}
		_ = removeFile(s.dir, "candidate.bin")
		if exists(s.dir, candidateApproval) {
			_ = removeFile(s.dir, candidateApproval)
		}
		if err == nil {
			return nil
		}
	}
	err = launch(ctx, a.Live, c, false)
	if err == nil || a.Live == nil || ctx.Err() != nil || errors.Is(err, denied) {
		return err
	}
	// Uma falha de Internet comum às duas versões não justifica trocar o binário ativo.
	if e := launch(ctx, a.Previous, c, true); e != nil {
		return e
	}
	a = activation{a.Previous, nil, "Falha de saúde. Versão anterior restaurada."}
	return s.write("activation.bin", a)
}
func (s storage) supervise(ctx context.Context, who identity, once bool) error {
	mutex, e := os.OpenFile(filepath.Join(s.dir, "supervisor.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if e != nil {
		return e
	}
	defer mutex.Close()
	if e := lock(mutex); e != nil {
		return errors.New("supervisor em execução")
	}
	failures := 0
	for ctx.Err() == nil {
		started := time.Now()
		cfg, e := loadSettings(s.dir, who.Mode)
		if e != nil {
			if once {
				return e
			}
			fmt.Fprintln(os.Stderr, "Configuração inválida. Aguardando correção.")
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(30 * time.Second):
				continue
			}
		}
		pending := exists(s.dir, "candidate.json")
		e = s.superviseOnce(ctx, cfg.Release, s.worker, func(window context.Context, claim updateClaim) bool {
			client := connection{&who, offlineClient(15 * time.Second)}
			defer client.client.CloseIdleConnections()
			var response struct {
				Continue bool `json:"continue"`
			}
			return client.post(window, "lease", claim, &response) == nil && response.Continue
		})
		if once || errors.Is(e, denied) {
			return e
		}
		if e != nil && ctx.Err() == nil {
			failures++
			fmt.Fprintln(os.Stderr, "Supervisor sem confirmação da coleta. Fila local preservada.")
		} else {
			failures = 0
		}
		var p pulse
		if s.read("pulse.bin", &p) == nil && p.Heartbeat >= 15 && p.Heartbeat <= 900 {
			who.Heartbeat = p.Heartbeat
		}
		wait := time.Duration(who.Heartbeat)*time.Second - time.Since(started)
		if failures > 0 {
			wait = retryDelay(failures, who.Heartbeat)
		} else if pending || exists(s.dir, "candidate.json") {
			// Ativar e comunicar o resultado sem aguardar um novo intervalo inteiro.
			wait = min(wait, 2*time.Second)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(max(time.Second, wait)):
		}
	}
	return nil
}
func retryDelay(failures, heartbeat int) time.Duration {
	return time.Duration(min(heartbeat, 1<<min(10, failures))) * time.Second
}
func verifySelf() error {
	p := hostReading(context.Background(), settings{})
	if p.State != "up" || len(p.Metrics) == 0 || !versionFormat.MatchString(version) {
		return errUnverified
	}
	b, err := json.Marshal(p)
	if err != nil || !json.Valid(b) {
		return errUnverified
	}
	if len(drivers) < 10 || len(provisioners) < 2 {
		return errUnverified
	}
	return nil
}
