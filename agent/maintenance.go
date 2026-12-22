package main

import (
	"archive/zip"
	"context"
	"fmt"
	"io"
	"os"
	"strings"
	"time"
)

// O administrador local escolhe o arquivo. O portal só referencia o ID e a versão
// da proposta. A conferência não grava o conteúdo nem abre programas do arquivo.
func init() {
	provisioners["backup"] = provisioner{validate: func(t target, p profile) error {
		if len(t.Profiles) != 1 || p.Kind != "verify-zip" || len(p.Changes) != 0 || !strings.HasSuffix(strings.ToLower(t.Address), ".zip") {
			return incompatible
		}
		return nil
	}, prepare: rehearsal}
}

const maxZipSize = 256 << 20
const maxInflated = 1024 << 20

func rehearsal(_ *installation, t target, p point) []localPlan {
	if len(t.Profiles) != 1 || t.Profiles[0].Kind != "verify-zip" || p.Facts["lastBackup"] == "" {
		return nil
	}
	info, e := os.Lstat(t.Address)
	if e != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > maxZipSize {
		return nil
	}
	spec := t.Profiles[0]
	stamp := info.ModTime().UnixNano()
	hash := hashValue([]any{version, t, stamp, info.Size()})
	op := intent{ID: spec.ID, Kind: "maintenance", Hash: hash, Title: spec.Title, Risk: "Baixo",
		Steps:    []string{"Abrir a cópia local de " + p.Facts["lastBackup"] + " em modo de leitura", "Conferir a descompactação e integridade das entradas sem extrair os arquivos no destino"},
		Checks:   []string{"Confirmar tamanho, data e identificação da cópia", "Conferir se todas as entradas puderam ser lidas integralmente"},
		Recovery: "Nenhum arquivo em uso será substituído. Uma falha exige verificar a origem e realizar novo backup."}
	return []localPlan{{spec: op, run: func(ctx context.Context, ok func() bool) execution {
		if !ok() {
			return execution{"Cancelada", "Verificação cancelada antes do início."}
		}
		latest, e := os.Lstat(t.Address)
		same := func(current os.FileInfo) bool {
			return current != nil && current.Mode().IsRegular() && os.SameFile(info, current) && current.ModTime().UnixNano() == stamp && current.Size() == info.Size()
		}
		if e != nil || !same(latest) {
			return execution{"Recusada", "A cópia mudou. Atualize a leitura antes de repetir."}
		}
		f, e := os.Open(t.Address)
		if e != nil {
			return execution{"Falhou", "Arquivo da cópia indisponível."}
		}
		defer f.Close()
		if stat, e := f.Stat(); e != nil || !same(stat) {
			return execution{"Recusada", "A identificação da cópia mudou."}
		}
		cc, cancel := context.WithTimeout(ctx, 90*time.Second)
		defer cancel()
		count, err := checkZip(cc, f, info.Size(), ok)
		if cc.Err() != nil || err == context.Canceled || !ok() {
			return execution{"Cancelada", "Verificação interrompida ou prazo excedido."}
		}
		if err != nil {
			return execution{"Falhou", "Arquivo fora dos limites, corrompido ou não suportado. A recuperação não está confirmada."}
		}
		if after, e := os.Lstat(t.Address); e != nil || !same(after) {
			return execution{"Recusada", "O arquivo mudou durante a conferência."}
		}
		return execution{"Validada", fmt.Sprintf("Entradas ZIP lidas e conferidas integralmente: %d. A restauração na aplicação ainda precisa ser testada.", count)}
	}}}
}
func checkZip(ctx context.Context, f io.ReaderAt, size int64, permitted func() bool) (int, error) {
	if size > maxZipSize || size <= 0 {
		return 0, incompatible
	}
	archive, err := zip.NewReader(f, size)
	if err != nil || len(archive.File) == 0 || len(archive.File) > 4096 {
		return 0, incompatible
	}
	last := time.Now()
	count := 0
	remaining := int64(maxInflated)
	buffer := make([]byte, 65536)
	for _, item := range archive.File {
		if item.FileInfo().IsDir() {
			continue
		}
		if !item.Mode().IsRegular() || item.UncompressedSize64 > uint64(remaining) {
			return 0, incompatible
		}
		r, e := item.Open()
		if e != nil {
			return 0, errUnverified
		}
		var total int64
		for {
			if ctx.Err() != nil || time.Since(last) > 3*time.Second && !permitted() {
				r.Close()
				return 0, context.Canceled
			}
			if time.Since(last) > 3*time.Second {
				last = time.Now()
			}
			n, e := r.Read(buffer)
			total += int64(n)
			remaining -= int64(n)
			if remaining < 0 || e != nil && e != io.EOF {
				r.Close()
				return 0, errUnverified
			}
			if e == io.EOF {
				break
			}
		}
		if r.Close() != nil || uint64(total) != item.UncompressedSize64 {
			return 0, errUnverified
		}
		count++
	}
	if count == 0 || remaining == maxInflated {
		return 0, incompatible
	}
	return count, nil
}
