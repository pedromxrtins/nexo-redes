package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"golang.org/x/term"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "Nexo Agent ·", err)
		if errors.Is(err, denied) {
			os.Exit(3)
		}
		os.Exit(1)
	}
}
func hidden(label string) (string, error) {
	fmt.Fprint(os.Stderr, label)
	fd := int(os.Stdin.Fd())
	if term.IsTerminal(fd) {
		b, e := term.ReadPassword(fd)
		fmt.Fprintln(os.Stderr)
		if e != nil {
			return "", e
		}
		return string(b), nil
	}
	b, err := bufio.NewReaderSize(os.Stdin, 1024).ReadBytes('\n')
	if err != nil && len(b) == 0 {
		return "", err
	}
	return strings.TrimRight(string(b), "\r\n"), nil
}
func run(args []string) error {
	if len(args) == 0 || args[0] == "help" || args[0] == "--help" {
		fmt.Println(`Nexo Agent · instalação e coleta
  pair --server https://portal.exemplo   Parear com código lido na entrada padrão
  once                                  Coletar e sincronizar uma vez
  supervise                             Serviço com atualização assinada
  run                                   Iniciar o serviço em primeiro plano
  validate --mode network|endpoint       Validar agent.json sem acessar o portal
  status                                Verificar o estado local
  check                                 Conferir configuração e identidade
  set-key --name ID --user USUARIO      Guardar uma credencial local
  revoke-key --name ID                  Retirar uma credencial local
  version                               Versão e plataforma
Todos os comandos de instalação aceitam --data PASTA.`)
		return nil
	}
	if args[0] == "version" {
		fmt.Println("Nexo Agent", version, platform)
		return nil
	}
	if args[0] == "self-test" {
		return selfTest()
	}
	f := flag.NewFlagSet("nexo-agent", flag.ContinueOnError)
	folder := f.String("data", defaultPath(), "pasta privada do agente")
	server := f.String("server", "", "origem HTTPS do Nexo")
	mode := f.String("mode", "", "modo para validate")
	name := f.String("name", "", "referência no cofre local")
	user := f.String("user", "", "identificação do conector")
	if err := f.Parse(args[1:]); err != nil {
		return err
	}
	if f.NArg() != 0 {
		return errors.New("use help para consultar as opções")
	}
	if !contains([]string{"validate", "run", "supervise", "supervise-once", "pair", "once", "check", "set-key", "revoke-key", "status"}, args[0]) {
		return errors.New("ação inválida. Consulte help")
	}
	dir, err := filepath.Abs(*folder)
	if err != nil {
		return err
	}
	if args[0] == "validate" {
		if !contains([]string{"network", "endpoint"}, *mode) || !exists(dir, "agent.json") {
			return errors.New("informe --mode network ou endpoint e a pasta --data com agent.json")
		}
		cfg, err := loadSettings(dir, *mode)
		if err != nil {
			return err
		}
		fmt.Printf("Configuração válida · %s · %d coletores\n", *mode, len(cfg.Targets))
		return nil
	}
	if args[0] != "pair" {
		if _, err := os.Lstat(dir); err != nil {
			return errors.New("estado local ausente. Execute pair antes do serviço")
		}
	}
	if err = prepareDirectory(dir); err != nil {
		return err
	}
	start := func(ctx context.Context) error {
		exclusive := contains([]string{"pair", "once", "run"}, args[0])
		if exclusive {
			mutex, err := os.OpenFile(filepath.Join(dir, "service.lock"), os.O_CREATE|os.O_RDWR, 0600)
			if err != nil {
				return errors.New("pasta de estado inacessível. Execute pair antes do serviço")
			}
			defer mutex.Close()
			if err = lock(mutex); err != nil {
				return errors.New("a instalação já está em uso")
			}
		}
		if args[0] == "pair" {
			if _, err := serverOrigin(*server); err != nil {
				return err
			}
			code, e := hidden("Código de pareamento: ")
			if e != nil {
				return e
			}
			if err := enroll(ctx, dir, *server, code); err != nil {
				return err
			}
			fmt.Println("Instalação pareada com sucesso.")
			return nil
		}
		var who identity
		if err := readIdentity(dir, "identity.bin", &who); err != nil {
			return err
		}
		data := storage{dir, who.Secret}
		if args[0] == "supervise" || args[0] == "supervise-once" {
			return data.supervise(ctx, who, args[0] == "supervise-once")
		}
		if args[0] == "set-key" || args[0] == "revoke-key" {
			if !tag.MatchString(*name) || *name == "portal" {
				return errors.New("nome inválido para a credencial")
			}
			filename := "vault-" + *name + ".bin"
			if args[0] == "revoke-key" {
				return removeFile(dir, filename)
			}
			password, e := hidden("Segredo do conector: ")
			if e != nil {
				return e
			}
			if len(password) == 0 || len(password) > 1024 || strings.ContainsAny(*user+password, "\r\n\x00") {
				return errors.New("credencial inválida")
			}
			return data.write(filename, secret{Username: *user, Password: password, Available: true})
		}
		cfg, err := loadSettings(dir, who.Mode)
		if err != nil {
			return err
		}
		s := installation{connection: connection{&who, offlineClient(20 * time.Second)}, cfg: cfg, q: backlog{storage: data, Limit: int64(cfg.QueueMB) << 20}}
		defer s.client.CloseIdleConnections()
		if exists(dir, "lost.bin") {
			if err = s.q.read("lost.bin", &s.q.Dropped); err != nil {
				return err
			}
		}
		if args[0] == "status" || args[0] == "check" {
			jobs, e := s.q.list()
			if e != nil {
				return e
			}
			fmt.Printf("Nexo Agent %s · %s · %s #%d · %d coletores · %d lotes na fila · %d descartes\n", version, platform, who.Mode, who.ID, len(cfg.Targets), len(jobs), s.q.Dropped)
			return nil
		}
		if args[0] == "once" {
			if e := s.cycle(ctx); e != nil {
				return e
			}
			return s.q.write("pulse.bin", pulse{s.Heartbeat, version, time.Now().UnixMilli()})
		}
		return s.serve(ctx)
	}
	if args[0] == "run" || args[0] == "supervise" {
		if ok, err := asService(start); ok {
			return err
		}
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	return start(ctx)
}
func selfTest() error {
	if e := verifySelf(); e != nil {
		return e
	}

	if _, err := serverOrigin("https://127.0.0.1"); err != nil {
		return err
	}
	fmt.Println("Nexo Agent", version, platform, "ok")
	return nil
}
func (s *installation) serve(ctx context.Context) error {
	failures := 0
	for ctx.Err() == nil {
		started := time.Now()
		if cfg, e := loadSettings(s.q.dir, s.Mode); e == nil {
			// A implantação em contêiner usa a imagem publicada. Somente o supervisor ativa pacotes.
			cfg.Release = nil
			s.cfg = cfg
			s.q.Limit = int64(cfg.QueueMB) << 20
		} else {
			fmt.Fprintln(os.Stderr, "Configuração inválida. Uso suspenso até a correção.")
			s.cfg = settings{QueueMB: 64}
		}
		err := s.cycle(ctx)
		if errors.Is(err, denied) {
			return err
		}
		if err != nil && ctx.Err() == nil {
			fmt.Fprintln(os.Stderr, "Falha de coleta ou sincronização:", err)
		}
		next := time.Duration(s.Heartbeat)*time.Second - time.Since(started)
		if err != nil {
			failures++
			next = retryDelay(failures, s.Heartbeat)
		} else {
			failures = 0
		}
		if next < time.Second {
			next = time.Second
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(next):
		}
	}
	return nil
}
func (s *installation) cycle(ctx context.Context) error {
	readings := s.collect(ctx)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err := s.q.enqueue(readings); err != nil {
		return err
	}
	offers, err := s.flush(ctx)
	if err != nil {
		return err
	}
	if len(offers) > 0 {
		made, err := s.execute(ctx, offers)
		if err != nil {
			return err
		}
		if made {
			if err = s.q.enqueue(s.collect(ctx)); err != nil {
				return err
			}
			_, err = s.flush(ctx)
			return err
		}
	}
	return nil
}
func (s *installation) flush(ctx context.Context) ([]offer, error) {
	items, err := s.q.list()
	if err != nil {
		return nil, err
	}
	// Priorizar os resultados e a coleta atual. Dados atrasados só complementam o histórico.
	var order []os.DirEntry
	var backlog []os.DirEntry
	for _, v := range items {
		if strings.HasPrefix(v.Name(), "ack-") {
			order = append(order, v)
		} else {
			backlog = append(backlog, v)
		}
	}
	for j := len(backlog) - 1; j >= 0; j-- {
		order = append(order, backlog[j])
	}
	var jobs []offer
	for i, item := range order {
		if i >= 64 {
			break
		}
		var batch record
		if err := s.q.read(item.Name(), &batch); err != nil {
			if err = os.Rename(filepath.Join(s.q.dir, item.Name()), filepath.Join(s.q.dir, item.Name()+".invalid")); err != nil {
				return nil, err
			}
			s.q.Dropped++
			if err := s.q.write("lost.bin", s.q.Dropped); err != nil {
				return nil, err
			}
			continue
		}
		if batch.Samples == nil {
			batch.Samples = []point{}
		}
		p := payload{Version: version, Platform: platform, Samples: batch.Samples, Results: batch.Results, Queued: len(order) - 1 - i, Dropped: s.q.Dropped}
		var r ack
		if err := s.post(ctx, "sync", p, &r); err != nil {
			if err == httpError(400) || err == httpError(413) {
				if len(batch.Samples) > 1 {
					mid := len(batch.Samples) / 2
					for _, part := range [][]point{batch.Samples[:mid], batch.Samples[mid:]} {
						if e := s.q.save(record{Samples: part}); e != nil {
							return nil, e
						}
					}
				} else {
					s.q.Dropped++
					if e := s.q.write("lost.bin", s.q.Dropped); e != nil {
						return nil, e
					}
				}
				if e := removeFile(s.q.dir, item.Name()); e != nil {
					return nil, e
				}
				fmt.Fprintln(os.Stderr, "Medição recusada pelo protocolo, consulte o contador de descartes.")
				continue
			}
			return nil, err
		}
		if r.Mode != s.Mode || r.Heartbeat < 15 || r.Heartbeat > 900 || r.Accepted != len(batch.Samples) {
			return nil, errors.New("o portal não confirmou o lote")
		}
		if err := removeFile(s.q.dir, item.Name()); err != nil {
			return nil, err
		}
		jobs = r.Jobs
		s.Heartbeat = r.Heartbeat
		if r.Expired > 0 {
			fmt.Fprintf(os.Stderr, "%d medições anteriores à retenção\n", r.Expired)
		}
	}
	return jobs, nil
}
