package main

import (
	"context"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

func neighbors(blocks []string) []point {
	dir, err := windows.GetSystemDirectory()
	if err != nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, filepath.Join(dir, "arp.exe"), "-a")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	data, err := cmd.Output()
	if err != nil {
		return nil
	}
	return cacheEntries(string(data), blocks)
}
func listInstalled(p *point) {
	var items []string
	for _, view := range []uint32{registry.WOW64_64KEY, registry.WOW64_32KEY} {
		root, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`, registry.READ|view)
		if err != nil {
			continue
		}
		names, _ := root.ReadSubKeyNames(-1)
		for _, name := range names {
			item, err := registry.OpenKey(root, name, registry.READ|view)
			if err != nil {
				continue
			}
			title, _, err := item.GetStringValue("DisplayName")
			version, _, _ := item.GetStringValue("DisplayVersion")
			item.Close()
			if err == nil && title != "" {
				items = append(items, title+" "+version)
			}
		}
		root.Close()
	}
	if len(items) == 0 {
		p.Missing = append(p.Missing, "Lista de programas indisponível.")
	}
	softwareList(p, items)
}
func runningService(ctx context.Context, name string) (bool, error) {
	if ctx.Err() != nil {
		return false, ctx.Err()
	}
	h, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return false, err
	}
	defer windows.CloseServiceHandle(h)
	n, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return false, err
	}
	handle, err := windows.OpenService(h, n, windows.SERVICE_QUERY_STATUS)
	if err != nil {
		return false, err
	}
	defer windows.CloseServiceHandle(handle)
	var status windows.SERVICE_STATUS
	if err := windows.QueryServiceStatus(handle, &status); err != nil {
		return false, err
	}
	if status.CurrentState == uint32(svc.Running) {
		return true, nil
	}
	if status.CurrentState == uint32(svc.Stopped) {
		return false, nil
	}
	return false, errUnverified
}
func boardInfo(p *point) {
	root, e := registry.OpenKey(registry.LOCAL_MACHINE, `HARDWARE\DESCRIPTION\System\BIOS`, registry.QUERY_VALUE)
	if e != nil {
		return
	}
	defer root.Close()
	for field, label := range map[string]string{"SystemManufacturer": "manufacturer", "SystemProductName": "model", "BIOSVersion": "firmware"} {
		if raw, _, e := root.GetStringValue(field); e == nil {
			if v := boardValue(raw); v != "" {
				p.Facts[label] = v
			}
		}
	}
	if raw, _, e := root.GetStringValue("SystemSerialNumber"); e == nil {
		p.Serial = boardValue(raw)
	}
}
