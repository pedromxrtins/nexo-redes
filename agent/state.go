package main

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

func exists(dir, name string) bool {
	_, err := os.Stat(filepath.Join(dir, name))
	return !os.IsNotExist(err)
}
func removeFile(dir, name string) error {
	if !filepath.IsLocal(name) {
		return errors.New("arquivo fora da pasta local")
	}
	return os.Remove(filepath.Join(dir, name))
}
func atomicFile(dir, name string, b []byte) error {
	if !filepath.IsLocal(name) {
		return errors.New("arquivo inválido")
	}
	f, err := os.CreateTemp(dir, ".nexo-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(b); err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(dir, name))
}
func readIdentity(dir, name string, id *identity) error {
	data, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		return errors.New("identidade ausente ou inacessível. Use o comando pair")
	}
	clear, err := unprotect(data)
	if err != nil || json.Unmarshal(clear, id) != nil || id.ID < 1 || len(id.Key) != 64 || len(id.Secret) != 32 {
		return errors.New("identidade local inválida")
	}
	if _, err = serverOrigin(id.Server); err != nil {
		return err
	}
	return nil
}
func writeIdentity(dir, name string, id *identity) error {
	raw, err := json.Marshal(id)
	if err != nil {
		return err
	}
	b, err := protect(raw)
	if err != nil {
		return err
	}
	return atomicFile(dir, name, b)
}

type storage struct {
	dir string
	key []byte
}

func (s storage) write(name string, value any) error {
	b, err := json.Marshal(value)
	if err != nil {
		return err
	}
	block, err := aes.NewCipher(s.key)
	if err != nil {
		return err
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return err
	}
	return atomicFile(s.dir, name, gcm.Seal(nil, nil, b, []byte(name)))
}
func (s storage) read(name string, value any) error {
	b, err := os.ReadFile(filepath.Join(s.dir, name))
	if err != nil {
		return err
	}
	block, err := aes.NewCipher(s.key)
	if err != nil {
		return err
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return err
	}
	raw, err := gcm.Open(nil, nil, b, []byte(name))
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, value)
}

type backlog struct {
	storage
	Dropped int
	Limit   int64
}
type record struct {
	Samples []point
	Results []outcome
}

func (q *backlog) list() ([]fs.DirEntry, error) {
	all, err := os.ReadDir(q.dir)
	if err != nil {
		return nil, err
	}
	var items []fs.DirEntry
	for _, v := range all {
		if v.Type().IsRegular() && strings.HasSuffix(v.Name(), ".batch") {
			items = append(items, v)
		}
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Name() < items[j].Name() })
	return items, nil
}
func (q *backlog) save(r record) error {
	name := fmt.Sprintf("%019d-%x.batch", time.Now().UnixNano(), randomBytes(6))
	if len(r.Results) > 0 {
		name = "ack-" + name
	}
	if err := q.write(name, r); err != nil {
		return err
	}
	return nil
}
func (q *backlog) enqueue(points []point) error {
	temp := record{}
	size := 0
	for _, p := range points {
		data, err := json.Marshal(p)
		if err != nil || len(data) > maxBytes-2048 {
			q.Dropped++
			continue
		}
		if size+len(data) > maxBytes-2048 || len(temp.Samples) == 128 {
			if err = q.save(temp); err != nil {
				return err
			}
			temp = record{}
			size = 0
		}
		temp.Samples = append(temp.Samples, p)
		size += len(data) + 1
	}
	if len(temp.Samples) > 0 {
		if err := q.save(temp); err != nil {
			return err
		}
	}
	items, err := q.list()
	if err != nil {
		return err
	}
	var used int64
	first := len(items) - 1
	for ; first >= 0; first-- {
		it := items[first]
		info, err := it.Info()
		if err != nil {
			return err
		}
		used += info.Size()
		if (used > q.Limit || len(items)-first > 10000) && !strings.HasPrefix(it.Name(), "ack-") {
			break
		}
	}
	for _, item := range items[:first+1] {
		var old record
		if q.read(item.Name(), &old) == nil {
			q.Dropped += len(old.Samples)
		} else {
			q.Dropped++
		}
		if err := removeFile(q.dir, item.Name()); err != nil {
			return err
		}
	}
	return q.write("lost.bin", q.Dropped)
}
