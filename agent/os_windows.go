package main

import (
	"context"
	"errors"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const serviceName = "NexoAgent"
const serviceDirectoryACL = "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;LS)"

func defaultPath() string {
	return filepath.Join(os.Getenv("ProgramData"), "TechPF", "NexoAgent", "state")
}
func prepareDirectory(dir string) error {
	info, err := os.Lstat(dir)
	if os.IsNotExist(err) {
		if err = os.MkdirAll(filepath.Dir(dir), 0700); err != nil {
			return err
		}
		token := windows.GetCurrentProcessToken()
		owner, err := token.GetTokenUser()
		if err != nil {
			return err
		}
		acl := "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;LS)(A;OICI;FA;;;" + owner.User.Sid.String() + ")"
		if strings.EqualFold(filepath.Clean(dir), filepath.Clean(defaultPath())) && token.IsElevated() {
			// A conta LocalService deve reconhecer a pasta criada pelo instalador elevado após o reinício.
			acl = serviceDirectoryACL
		}
		sd, err := windows.SecurityDescriptorFromString(acl)
		if err != nil {
			return err
		}
		path, err := windows.UTF16PtrFromString(dir)
		if err != nil {
			return err
		}
		return windows.CreateDirectory(path, &windows.SecurityAttributes{Length: uint32(unsafe.Sizeof(windows.SecurityAttributes{})), SecurityDescriptor: sd})
	}
	if err != nil {
		return err
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 || info.Sys().(*syscall.Win32FileAttributeData).FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return errors.New("use uma pasta local exclusiva")
	}
	invalid := errors.New("use uma pasta de estado nova ou exclusiva do agente")
	sd, err := windows.GetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	mask, _, e := sd.Control()
	if e != nil || mask&windows.SE_DACL_PROTECTED == 0 {
		return invalid
	}
	acl, _, e := sd.DACL()
	if e != nil || acl == nil || acl.AceCount == 0 {
		return invalid
	}
	token, e := windows.GetCurrentProcessToken().GetTokenUser()
	if e != nil {
		return e
	}
	permitted := map[string]bool{"S-1-5-18": true, "S-1-5-19": true, "S-1-5-32-544": true, token.User.Sid.String(): true}
	owner, _, e := sd.Owner()
	if e != nil || owner == nil || !permitted[owner.String()] {
		return invalid
	}
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if windows.GetAce(acl, i, &ace) != nil || ace == nil || ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return invalid
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart))
		if !permitted[sid.String()] {
			return invalid
		}
	}
	return nil
}
func dataProtection(data []byte, seal bool) ([]byte, error) {
	if len(data) == 0 {
		return nil, errors.New("identidade vazia")
	}
	var dst windows.DataBlob
	src := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
	var err error
	if seal {
		err = windows.CryptProtectData(&src, nil, nil, 0, nil, windows.CRYPTPROTECT_LOCAL_MACHINE|windows.CRYPTPROTECT_UI_FORBIDDEN, &dst)
	} else {
		err = windows.CryptUnprotectData(&src, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &dst)
	}
	if err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(dst.Data)))
	return append([]byte(nil), unsafe.Slice(dst.Data, dst.Size)...), nil
}
func protect(data []byte) ([]byte, error)   { return dataProtection(data, true) }
func unprotect(data []byte) ([]byte, error) { return dataProtection(data, false) }
func lock(f *os.File) error {
	return windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &windows.Overlapped{})
}

type winService struct{ start func(context.Context) error }

func (s winService) Execute(_ []string, requests <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	status <- svc.Status{State: svc.StartPending}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- s.start(ctx) }()
	status <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for {
		select {
		case err := <-done:
			if err != nil {
				return false, 1
			}
			return false, 0
		case r := <-requests:
			switch r.Cmd {
			case svc.Interrogate:
				status <- r.CurrentStatus
			case svc.Stop, svc.Shutdown:
				status <- svc.Status{State: svc.StopPending, WaitHint: 30000}
				cancel()
				select {
				case <-done:
				case <-time.After(28 * time.Second):
				}
				return false, 0
			}
		}
	}
}
func asService(start func(context.Context) error) (bool, error) {
	ok, err := svc.IsWindowsService()
	if err != nil || !ok {
		return false, nil
	}
	return true, svc.Run(serviceName, winService{start})
}
func diskPath() string           { return filepath.VolumeName(os.Getenv("SystemRoot")) + `\` }
func hiddenWorker(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }
