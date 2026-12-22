package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"runtime"
	"strconv"
	"strings"
	"time"
)

var version = "3.0.0"

const platform = runtime.GOOS + "/" + runtime.GOARCH
const maxBytes = 1800000

var denied = errors.New("identidade revogada, assinatura inválida ou relógio fora de sincronia")

type httpError int

func (e httpError) Error() string { return fmt.Sprintf("resposta HTTP %d do portal", int(e)) }

type identity struct {
	ID        int64
	Server    string
	Key       ed25519.PrivateKey
	Secret    []byte
	Mode      string
	Heartbeat int
}
type point struct {
	etag         string
	routes       map[string]bool
	UID          string             `json:"uid"`
	ObservedAt   int64              `json:"observedAt"`
	Name         string             `json:"name"`
	Family       string             `json:"family"`
	Source       string             `json:"source"`
	State        string             `json:"state"`
	IP           string             `json:"ip,omitempty"`
	MAC          string             `json:"mac,omitempty"`
	Serial       string             `json:"serial,omitempty"`
	Parent       string             `json:"parent,omitempty"`
	Port         string             `json:"port,omitempty"`
	Metrics      map[string]float64 `json:"metrics,omitempty"`
	Facts        map[string]string  `json:"facts,omitempty"`
	Interfaces   []portReading      `json:"interfaces,omitempty"`
	Software     []string           `json:"software,omitempty"`
	Missing      []string           `json:"missing,omitempty"`
	Flows        []traffic          `json:"flows,omitempty"`
	Snapshot     []resource         `json:"snapshot,omitempty"`
	Capabilities []intent           `json:"capabilities,omitempty"`
}
type resource struct {
	Section string            `json:"section"`
	Key     string            `json:"key"`
	Values  map[string]string `json:"values"`
}
type portReading struct {
	Name   string   `json:"name"`
	Up     bool     `json:"up"`
	RX     *float64 `json:"rx,omitempty"`
	TX     *float64 `json:"tx,omitempty"`
	Errors *float64 `json:"errors,omitempty"`
	VLAN   string   `json:"vlan,omitempty"`
	PoE    string   `json:"poe,omitempty"`
}
type traffic struct {
	IP       string `json:"ip"`
	Protocol string `json:"protocol"`
	VLAN     int    `json:"vlan"`
	Bytes    int64  `json:"bytes"`
}
type intent struct {
	PackageDigest string   `json:"packageDigest,omitempty"`
	ResultDigest  string   `json:"resultDigest,omitempty"`
	RestoreDigest string   `json:"restoreDigest,omitempty"`
	ID            string   `json:"id"`
	Kind          string   `json:"kind"`
	Title         string   `json:"title"`
	Hash          string   `json:"hash"`
	Steps         []string `json:"steps"`
	Checks        []string `json:"checks"`
	Recovery      string   `json:"recovery"`
	Risk          string   `json:"risk"`
}
type offer struct {
	ID        int64  `json:"id"`
	UID       string `json:"uid"`
	Hash      string `json:"hash"`
	Action    string `json:"action"`
	ExpiresAt int64  `json:"expiresAt"`
}
type outcome struct {
	ID       int64  `json:"id"`
	Delivery string `json:"delivery"`
	State    string `json:"state"`
	Detail   string `json:"detail"`
}
type payload struct {
	Version  string    `json:"version"`
	Platform string    `json:"platform"`
	Queued   int       `json:"queued"`
	Dropped  int       `json:"dropped"`
	Samples  []point   `json:"samples"`
	Results  []outcome `json:"results,omitempty"`
}
type ack struct {
	Mode      string  `json:"mode"`
	Heartbeat int     `json:"heartbeat"`
	Accepted  int     `json:"accepted"`
	Expired   int     `json:"expired"`
	Jobs      []offer `json:"jobs"`
}
type connection struct {
	*identity
	client *http.Client
}

func offlineClient(timeout time.Duration) *http.Client {
	return &http.Client{Timeout: timeout, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }, Transport: &http.Transport{Proxy: nil, MaxIdleConnsPerHost: 2, IdleConnTimeout: 20 * time.Second}}
}
func serverOrigin(s string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(s))
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") || (u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1"))) {
		return "", errors.New("informe somente a origem HTTPS do portal. HTTP é aceito no próprio computador")
	}
	return u.Scheme + "://" + u.Host, nil
}
func (c connection) post(ctx context.Context, method string, input, output any) error {
	data, err := json.Marshal(input)
	if err != nil {
		return errors.New("conteúdo inválido para envio")
	}
	if len(data) > maxBytes {
		return errors.New("lote acima do limite")
	}
	path := "/agent/v1/" + method
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Server+path, bytes.NewReader(data))
	if err != nil {
		return errors.New("endereço do servidor inválido")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Nexo-Agent", "1")
	req.Header.Set("User-Agent", "Nexo-Agent/"+version)
	if method != "pair" {
		id := strconv.FormatInt(c.ID, 10)
		ts := strconv.FormatInt(time.Now().UnixMilli(), 10)
		nonce := hex.EncodeToString(randomBytes(16))
		header := []byte("POST " + path + "\n" + id + "\n" + ts + "\n" + nonce + "\n")
		sig := ed25519.Sign(c.Key, append(header, data...))
		req.Header.Set("X-Agent-Id", id)
		req.Header.Set("X-Agent-Time", ts)
		req.Header.Set("X-Agent-Nonce", nonce)
		req.Header.Set("X-Agent-Signature", base64.RawURLEncoding.EncodeToString(sig))
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return errors.New("portal sem resposta. Confira TLS, endereço e conectividade")
	}
	defer resp.Body.Close()
	if resp.StatusCode == 401 {
		return denied
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return httpError(resp.StatusCode)
	}
	if bin, ok := output.(*[]byte); ok && method == "release" {
		if resp.Header.Get("Content-Type") != "application/octet-stream" || resp.ContentLength < 1 || resp.ContentLength > 96<<20 {
			return errUnverified
		}
		chunk, e := io.ReadAll(io.LimitReader(resp.Body, resp.ContentLength+1))
		if e != nil || int64(len(chunk)) != resp.ContentLength {
			return errUnverified
		}
		*bin = chunk
		return nil
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 128*1024)).Decode(output) != nil {
		return errors.New("resposta inválida do portal")
	}
	return nil
}
func randomBytes(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return b
}
func enroll(ctx context.Context, dir, server, code string) error {
	origin, err := serverOrigin(server)
	if err != nil {
		return err
	}
	idText, token, found := strings.Cut(strings.TrimSpace(code), ".")
	id, err := strconv.ParseInt(idText, 10, 64)
	if !found || id < 1 || err != nil || len(token) != 43 {
		return errors.New("código de instalação inválido")
	}
	if exists(dir, "identity.bin") {
		return errors.New("pasta já vinculada. Para outra instalação use uma pasta de estado vazia")
	}
	// O código não é armazenado. Uma resposta perdida é recuperável com a chave local.
	var person identity
	if exists(dir, "pairing.bin") {
		if err := readIdentity(dir, "pairing.bin", &person); err != nil {
			return err
		}
	}
	if person.ID != id || person.Server != origin {
		_, key, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			return err
		}
		person = identity{ID: id, Server: origin, Key: key, Secret: randomBytes(32)}
		if err = writeIdentity(dir, "pairing.bin", &person); err != nil {
			return err
		}
	}
	c := connection{&person, offlineClient(18 * time.Second)}
	defer c.client.CloseIdleConnections()
	var d ack
	err = c.post(ctx, "pair", map[string]string{"code": strings.TrimSpace(code), "publicKey": base64.RawURLEncoding.EncodeToString(person.Key.Public().(ed25519.PublicKey)), "version": version, "platform": platform}, &d)
	if errors.Is(err, denied) {
		err = c.post(ctx, "sync", payload{Version: version, Platform: platform, Samples: []point{}}, &d)
		if errors.Is(err, denied) {
			return errors.New("código vencido, inválido ou já usado")
		}
	}
	if err != nil {
		return err
	}
	if (d.Mode != "network" && d.Mode != "endpoint") || d.Heartbeat < 15 || d.Heartbeat > 900 {
		return errors.New("resposta de pareamento inválida")
	}
	person.Mode = d.Mode
	person.Heartbeat = d.Heartbeat
	if err := writeIdentity(dir, "identity.bin", &person); err != nil {
		return err
	}
	return removeFile(dir, "pairing.bin")
}
