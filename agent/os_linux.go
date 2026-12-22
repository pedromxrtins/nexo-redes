package main

import (
	"context"
	"errors"
	"golang.org/x/sys/unix"
	"os"
	"os/exec"
	"syscall"
)

func defaultPath() string { return "/var/lib/nexo-agent" }
func prepareDirectory(dir string) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	info, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !info.IsDir() || info.Mode().Perm()&0077 != 0 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		return errors.New("a pasta de estado precisa ser exclusiva do usuário do agente (0700)")
	}
	return nil
}
func protect(data []byte) ([]byte, error)                 { return data, nil }
func unprotect(data []byte) ([]byte, error)               { return data, nil }
func lock(f *os.File) error                               { return unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB) }
func asService(func(context.Context) error) (bool, error) { return false, nil }
func diskPath() string                                    { return "/" }
func hiddenWorker(_ *exec.Cmd)                            {}
