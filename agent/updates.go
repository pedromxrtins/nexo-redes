package main

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type leaseClaim struct{}

const staged = "Pacote preparado"
const candidateApproval = "candidate-permit.bin"

type updateClaim struct {
	ID       int64  `json:"id"`
	UID      string `json:"uid"`
	Hash     string `json:"hash"`
	Delivery string `json:"delivery"`
}
type pendingUpdate struct {
	Approval  updateClaim
	ExpiresAt int64
}

func (p pendingUpdate) live(m releaseManifest) bool {
	return p.Approval.ID > 0 && p.Approval.UID == "self" && p.Approval.Hash == hashValue(m) && len(p.Approval.Delivery) == 32 && p.ExpiresAt > time.Now().UnixMilli()
}

type releaseSource struct {
	Directory string `json:"directory"`
	PublicKey string `json:"publicKey"`
}
type releaseManifest struct {
	Version   string `json:"version"`
	Platform  string `json:"platform"`
	SHA256    string `json:"sha256"`
	Signature string `json:"signature"`
}

func (r releaseSource) check() error {
	k, err := base64.RawURLEncoding.DecodeString(r.PublicKey)
	if err != nil || len(k) != ed25519.PublicKeySize || (r.Directory != "portal" && !filepath.IsAbs(r.Directory)) {
		return errors.New("origem ou chave de atualização inválida")
	}
	return nil
}

var versionFormat = regexp.MustCompile(`^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$`)

func newer(v, old string) bool {
	if !versionFormat.MatchString(v) || !versionFormat.MatchString(old) {
		return false
	}
	current := strings.Split(old, ".")
	for i, value := range strings.Split(v, ".") {
		va, _ := strconv.Atoi(value)
		vb, _ := strconv.Atoi(current[i])
		if va != vb {
			return va > vb
		}
	}
	return false
}
func (m releaseManifest) statement() []byte {
	return []byte("Nexo-Agent/v1\n" + m.Version + "\n" + m.Platform + "\n" + m.SHA256)
}
func (r releaseSource) validate(m releaseManifest, b []byte) bool {
	if r.check() != nil || m.Platform != platform || !versionFormat.MatchString(m.Version) || len(b) < 1 {
		return false
	}
	sum := sha256.Sum256(b)
	if hex.EncodeToString(sum[:]) != m.SHA256 {
		return false
	}
	pub, _ := base64.RawURLEncoding.DecodeString(r.PublicKey)
	sig, err := base64.RawURLEncoding.DecodeString(m.Signature)
	return err == nil && ed25519.Verify(pub, m.statement(), sig)
}
func (r releaseSource) latest(ctx context.Context, c connection) (releaseManifest, error) {
	var m releaseManifest
	if r.Directory == "portal" {
		if err := c.post(ctx, "release", map[string]string{"action": "manifest"}, &m); err != nil {
			return m, err
		}
	} else if err := decodeFile(filepath.Join(r.Directory, "manifest.json"), &m); err != nil {
		return m, err
	}
	if m.Platform != platform || !newer(m.Version, version) {
		return m, errors.New("não há versão mais nova para esta plataforma")
	}
	pub, _ := base64.RawURLEncoding.DecodeString(r.PublicKey)
	signature, err := base64.RawURLEncoding.DecodeString(m.Signature)
	if err != nil || len(pub) != 32 || !ed25519.Verify(pub, m.statement(), signature) {
		return m, errors.New("assinatura de atualização inválida")
	}
	return m, nil
}
func (s *installation) updatePlan(ctx context.Context) (localPlan, error) {
	r := *s.cfg.Release
	m, err := r.latest(ctx, s.connection)
	if err != nil {
		return localPlan{}, err
	}
	plan := intent{PackageDigest: m.SHA256, ID: "update", Title: "Atualizar para a versão " + m.Version, Kind: "update", Hash: hashValue(m), Risk: "Moderado", Steps: []string{"Carregar pacote da origem autorizada nesta instalação", "Validar plataforma, versão e assinatura antes da troca", "Reconfirmar autorização e ativar a versão na janela aprovada"}, Checks: []string{"Testar o novo agente e confirmar comunicação após reinício"}, Recovery: "Conservar a versão atual para recuperação pelo supervisor"}
	return localPlan{spec: plan, run: func(ctx context.Context, check func() bool) execution {
		var b []byte
		var err error
		permit, ok := ctx.Value(leaseClaim{}).(pendingUpdate)
		if !ok || !permit.live(m) {
			return execution{"Recusada", "Operação sem autorização de transferência."}
		}
		if r.Directory == "portal" {
			if !check() {
				return execution{"Cancelada", "Atualização sem autorização vigente."}
			}
			transfer := connection{s.identity, offlineClient(90 * time.Second)}
			defer transfer.client.CloseIdleConnections()
			err = transfer.post(ctx, "release", map[string]any{"action": "download", "permit": permit.Approval, "sha256": m.SHA256}, &b)
		} else {
			file := filepath.Join(r.Directory, "nexo-agent.bin")
			info, e := os.Lstat(file)
			if e != nil || !info.Mode().IsRegular() || info.Size() > 96<<20 {
				return execution{"Recusada", "Pacote ausente ou fora dos limites."}
			}
			b, err = os.ReadFile(file)
		}
		if err != nil || !r.validate(m, b) {
			return execution{"Recusada", "O conteúdo não confere com a assinatura."}
		}
		if !check() {
			return execution{"Cancelada", "Autorização encerrada antes de preparar a atualização."}
		}
		raw, _ := json.Marshal(m)
		if atomicFile(s.q.dir, "candidate.bin", b) != nil || s.q.write(candidateApproval, permit) != nil || atomicFile(s.q.dir, "candidate.json", raw) != nil {
			return execution{"Falhou", "Não foi possível guardar o pacote verificado."}
		}
		return execution{staged, "O supervisor vai conferir a autorização e a saúde antes de concluir."}
	}}, nil
}
