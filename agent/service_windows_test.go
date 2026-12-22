package main

import (
	"context"
	"errors"
	"testing"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
)

// O teste dirige o mesmo tratador de comandos do SCM sem instalar serviços na máquina de desenvolvimento.
func TestWindowsServiceLifecycle(t *testing.T) {
	for _, signal := range []svc.Cmd{svc.Stop, svc.Shutdown} {
		t.Run(map[svc.Cmd]string{svc.Stop: "stop", svc.Shutdown: "shutdown"}[signal], func(t *testing.T) {
			done := make(chan uint32, 1)
			requests := make(chan svc.ChangeRequest, 2)
			updates := make(chan svc.Status, 4)
			stopped := make(chan struct{})
			worker := winService{start: func(ctx context.Context) error {
				<-ctx.Done()
				close(stopped)
				return nil
			}}
			go func() { _, code := worker.Execute(nil, requests, updates); done <- code }()
			next := func(state svc.State) svc.Status {
				t.Helper()
				select {
				case got := <-updates:
					if got.State != state {
						t.Fatalf("esperava %d, chegou %d", state, got.State)
					}
					return got
				case <-time.After(3 * time.Second):
					t.Fatal("tempo limite da transição do serviço")
				}
				return svc.Status{}
			}
			next(svc.StartPending)
			current := next(svc.Running)
			if current.Accepts&(svc.AcceptStop|svc.AcceptShutdown) != (svc.AcceptStop | svc.AcceptShutdown) {
				t.Fatal("não aceita parada do operador")
			}
			requests <- svc.ChangeRequest{Cmd: svc.Interrogate, CurrentStatus: current}
			next(svc.Running)
			requests <- svc.ChangeRequest{Cmd: signal, CurrentStatus: current}
			next(svc.StopPending)
			select {
			case code := <-done:
				if code != 0 {
					t.Fatal("erro na parada", code)
				}
			case <-time.After(3 * time.Second):
				t.Fatal("não encerrou")
			}
			select {
			case <-stopped:
			default:
				t.Fatal("coleta ainda rodando")
			}
		})
	}
	updates := make(chan svc.Status, 3)
	if _, code := (winService{start: func(context.Context) error { return errors.New("falha controlada") }}).Execute(nil, make(chan svc.ChangeRequest), updates); code == 0 {
		t.Fatal("falha de inicialização precisa voltar ao SCM")
	}
}
func TestWindowsServiceStatePermissions(t *testing.T) {
	sd, err := windows.SecurityDescriptorFromString(serviceDirectoryACL)
	if err != nil {
		t.Fatal(err)
	}
	owner, _, err := sd.Owner()
	if err != nil || owner.String() != "S-1-5-32-544" {
		t.Fatal("pasta do serviço sem proprietário administrativo")
	}
	acl, _, err := sd.DACL()
	if err != nil || acl.AceCount != 3 {
		t.Fatal("permissões inesperadas na pasta do serviço")
	}
}
