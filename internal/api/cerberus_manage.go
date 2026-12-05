package api

// Cerberus guest management: create, configure, power and delete Proxmox VE
// guests (QEMU VMs and LXC containers) on the local node.
//
// It deliberately does not reuse the monitoring connection. Monitoring keeps
// its read-only API token; this file talks to Proxmox with a separate token
// read from <dataDir>/manage.json, so write access exists only here and only
// behind an administrator session.

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rcourtman/pulse-go-rewrite/internal/config"
	"github.com/rs/zerolog/log"
)

const cerberusManagePrefix = "/api/cerberus/manage/"

const cerberusExtrasPath = "/run/cerberus-collect/status.json"

type cerberusManageConfig struct {
	Host    string `json:"host"`
	Node    string `json:"node"`
	TokenID string `json:"tokenId"`
	Secret  string `json:"secret"`
	CAFile  string `json:"caFile"`

	Docker []cmDockerHost `json:"docker"`
}

type cerberusManage struct {
	path string

	once   sync.Once
	cfg    *cerberusManageConfig
	client *http.Client
	tlsCfg *tls.Config
	err    error
}

var (
	cmNameRe     = regexp.MustCompile(`^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$`)
	cmStorageRe  = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9._-]{0,99}$`)
	cmBridgeRe   = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{0,19}$`)
	cmVolidRe    = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9._-]{0,99}:(vztmpl|iso)/[A-Za-z0-9._+-]{1,200}$`)
	cmTemplateRe = regexp.MustCompile(`^[A-Za-z0-9._+-]{1,200}$`)
	cmISONameRe  = regexp.MustCompile(`^[A-Za-z0-9._+-]{1,190}\.iso$`)
	cmUPIDRe     = regexp.MustCompile(`^UPID:[A-Za-z0-9:._@!-]{1,300}$`)
	cmSSHKeyRe   = regexp.MustCompile(`^(ssh-(ed25519|rsa)|ecdsa-sha2-nistp(256|384|521)|sk-[a-z0-9@.-]+) [A-Za-z0-9+/=]+( [^\r\n]{0,200})?$`)
)

func (r *Router) registerCerberusManageRoutes() {
	if r.config == nil {
		return
	}
	dataDir := strings.TrimSpace(r.config.DataPath)
	if dataDir == "" {
		dataDir = strings.TrimSpace(os.Getenv("PULSE_DATA_DIR"))
	}
	m := &cerberusManage{path: filepath.Join(dataDir, "manage.json")}
	r.mux.HandleFunc(cerberusManagePrefix, RequireAdmin(r.config, RequireScope(config.ScopeSettingsWrite, m.serve)))
}

func (m *cerberusManage) load() (*cerberusManageConfig, *http.Client, error) {
	m.once.Do(func() {
		raw, err := os.ReadFile(m.path)
		if err != nil {
			m.err = errors.New("Verwaltung ist nicht eingerichtet (manage.json fehlt)")
			return
		}
		var cfg cerberusManageConfig
		if err := json.Unmarshal(raw, &cfg); err != nil || cfg.Host == "" || cfg.Node == "" || cfg.TokenID == "" || cfg.Secret == "" {
			m.err = errors.New("manage.json ist unvollständig")
			return
		}
		tlsCfg := &tls.Config{MinVersion: tls.VersionTLS12}
		if cfg.CAFile != "" {
			pem, err := os.ReadFile(cfg.CAFile)
			pool := x509.NewCertPool()
			if err != nil || !pool.AppendCertsFromPEM(pem) {
				m.err = errors.New("Proxmox-CA-Zertifikat konnte nicht gelesen werden")
				return
			}
			tlsCfg.RootCAs = pool
		}
		m.cfg = &cfg
		m.tlsCfg = tlsCfg
		m.client = &http.Client{
			Timeout:   30 * time.Second,
			Transport: &http.Transport{TLSClientConfig: tlsCfg, Proxy: nil, MaxIdleConns: 4, IdleConnTimeout: 60 * time.Second},
		}
	})
	return m.cfg, m.client, m.err
}

// pve performs one Proxmox API call and returns the "data" member.
func (m *cerberusManage) pve(ctx context.Context, method, path string, form url.Values) (json.RawMessage, error) {
	cfg, client, err := m.load()
	if err != nil {
		return nil, err
	}
	target := strings.TrimRight(cfg.Host, "/") + "/api2/json" + path
	var body io.Reader
	if len(form) > 0 {
		if method == http.MethodGet || method == http.MethodDelete {
			target += "?" + form.Encode()
		} else {
			body = strings.NewReader(form.Encode())
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "PVEAPIToken="+cfg.TokenID+"="+cfg.Secret)
	if body != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("Proxmox nicht erreichbar: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	var envelope struct {
		Data    json.RawMessage   `json:"data"`
		Errors  map[string]string `json:"errors"`
		Message string            `json:"message"`
	}
	_ = json.Unmarshal(raw, &envelope)
	if resp.StatusCode >= 400 {
		msg := strings.TrimSpace(envelope.Message)
		if msg == "" {
			msg = strings.TrimSpace(strings.TrimPrefix(resp.Status, strconv.Itoa(resp.StatusCode)))
		}
		for k, v := range envelope.Errors {
			msg += fmt.Sprintf(" [%s: %s]", k, strings.TrimSpace(v))
		}
		return nil, fmt.Errorf("Proxmox: %s", msg)
	}
	return envelope.Data, nil
}

func cmJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if cmWantsEnglish(w) {
		v = cmTranslatePayload(v)
	}
	_ = json.NewEncoder(w).Encode(v)
}

func cmFail(w http.ResponseWriter, status int, msg string) {
	cmJSON(w, status, map[string]string{"error": msg})
}

func cmDecode(w http.ResponseWriter, req *http.Request, dst any) bool {
	if req.Method != http.MethodPost {
		cmFail(w, http.StatusMethodNotAllowed, "POST erforderlich")
		return false
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, req.Body, 64<<10))
	if err := dec.Decode(dst); err != nil {
		cmFail(w, http.StatusBadRequest, "Ungültige Anfrage")
		return false
	}
	return true
}

func cmKind(kind string) bool { return kind == "qemu" || kind == "lxc" }

func cmVMID(id int) bool { return id >= 100 && id <= 999999999 }

func cmRange(v, lo, hi int) bool { return v >= lo && v <= hi }

func (m *cerberusManage) guestPath(kind string, vmid int) string {
	return "/nodes/" + url.PathEscape(m.cfg.Node) + "/" + kind + "/" + strconv.Itoa(vmid)
}

func (m *cerberusManage) nodePath() string { return "/nodes/" + url.PathEscape(m.cfg.Node) }

func (m *cerberusManage) serve(w http.ResponseWriter, req *http.Request) {
	rawWriter := w // the console WebSocket needs the unwrapped writer
	w = cmWithLang(w, req)
	if _, _, err := m.load(); err != nil {
		cmFail(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	route := strings.TrimPrefix(req.URL.Path, cerberusManagePrefix)
	if route == "guest/console/ws" {
		m.consoleWS(rawWriter, req) // long-lived; must not run under the request timeout below
		return
	}
	ctx, cancel := context.WithTimeout(req.Context(), 45*time.Second)
	defer cancel()
	req = req.WithContext(ctx)

	if m.serveOps(w, req, route) {
		return
	}
	switch route {
	case "overview":
		m.overview(w, req)
	case "extras":
		m.extras(w, req)
	case "images":
		m.images(w, req)
	case "aplinfo":
		m.aplinfo(w, req)
	case "task":
		m.task(w, req)
	case "guest/power":
		m.power(w, req)
	case "guest/config":
		m.configure(w, req)
	case "guest/resize":
		m.resize(w, req)
	case "guest/delete":
		m.remove(w, req)
	case "guest/create/lxc":
		m.createLXC(w, req)
	case "guest/create/qemu":
		m.createQEMU(w, req)
	case "templates/download":
		m.downloadTemplate(w, req)
	case "iso/download":
		m.downloadISO(w, req)
	default:
		if strings.HasPrefix(route, "docker/") {
			m.serveDocker(w, req, route)
			return
		}
		if strings.HasPrefix(route, "gitlab/") {
			m.serveGitLab(w, req, route)
			return
		}
		if strings.HasPrefix(route, "ssh/") {
			m.serveSSH(w, req, route)
			return
		}
		cmFail(w, http.StatusNotFound, "Unbekannter Endpunkt")
	}
}

func (m *cerberusManage) reply(w http.ResponseWriter, action string, data json.RawMessage, err error, fields map[string]any) {
	ev := log.Info()
	if err != nil {
		ev = log.Warn().Err(err)
	}
	ev.Str("component", "cerberus_manage").Str("action", action).Fields(fields).Msg("guest management action")
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	// Asynchronous Proxmox calls answer with a task id (UPID) as a JSON string.
	var upid string
	_ = json.Unmarshal(data, &upid)
	if !strings.HasPrefix(upid, "UPID:") {
		upid = ""
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true, "upid": upid})
}

func (m *cerberusManage) overview(w http.ResponseWriter, req *http.Request) {
	ctx := req.Context()
	out := map[string]any{"node": m.cfg.Node}
	guests, err := m.pve(ctx, http.MethodGet, "/cluster/resources", url.Values{"type": {"vm"}})
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	out["guests"] = guests
	if v, err := m.pve(ctx, http.MethodGet, m.nodePath()+"/status", nil); err == nil {
		out["status"] = v
	}
	if v, err := m.pve(ctx, http.MethodGet, m.nodePath()+"/storage", nil); err == nil {
		out["storages"] = v
	}
	if v, err := m.pve(ctx, http.MethodGet, m.nodePath()+"/network", url.Values{"type": {"any_bridge"}}); err == nil {
		out["bridges"] = v
	}
	if v, err := m.pve(ctx, http.MethodGet, "/cluster/nextid", nil); err == nil {
		out["nextId"] = v
	}
	cmJSON(w, http.StatusOK, out)
}

// extras serves what the root-run collector (cerberus-collect.timer) gathered:
// databases inside the guests, the HTTPS sites nginx serves, guest addresses.
func (m *cerberusManage) extras(w http.ResponseWriter, _ *http.Request) {
	raw, err := os.ReadFile(cerberusExtrasPath)
	if err != nil || len(raw) > 2<<20 || !json.Valid(raw) {
		cmJSON(w, http.StatusOK, map[string]any{"available": false})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(raw)
}

func (m *cerberusManage) images(w http.ResponseWriter, req *http.Request) {
	storage := req.URL.Query().Get("storage")
	if !cmStorageRe.MatchString(storage) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Storage")
		return
	}
	base := m.nodePath() + "/storage/" + url.PathEscape(storage) + "/content"
	out := map[string]any{"templates": json.RawMessage("[]"), "isos": json.RawMessage("[]")}
	if v, err := m.pve(req.Context(), http.MethodGet, base, url.Values{"content": {"vztmpl"}}); err == nil {
		out["templates"] = v
	}
	if v, err := m.pve(req.Context(), http.MethodGet, base, url.Values{"content": {"iso"}}); err == nil {
		out["isos"] = v
	}
	cmJSON(w, http.StatusOK, out)
}

func (m *cerberusManage) aplinfo(w http.ResponseWriter, req *http.Request) {
	v, err := m.pve(req.Context(), http.MethodGet, m.nodePath()+"/aplinfo", nil)
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	// The catalogue also lists images for other CPU architectures; a container
	// built from one of those cannot start on this host.
	var all []map[string]any
	if json.Unmarshal(v, &all) == nil {
		fit := make([]map[string]any, 0, len(all))
		for _, entry := range all {
			if arch, _ := entry["architecture"].(string); arch == "" || arch == runtime.GOARCH {
				fit = append(fit, entry)
			}
		}
		cmJSON(w, http.StatusOK, map[string]any{"available": fit})
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"available": v})
}

func (m *cerberusManage) task(w http.ResponseWriter, req *http.Request) {
	upid := req.URL.Query().Get("upid")
	if !cmUPIDRe.MatchString(upid) {
		cmFail(w, http.StatusBadRequest, "Ungültige Task-ID")
		return
	}
	v, err := m.pve(req.Context(), http.MethodGet, m.nodePath()+"/tasks/"+url.PathEscape(upid)+"/status", nil)
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"task": v})
}

func (m *cerberusManage) power(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Kind   string `json:"kind"`
		VMID   int    `json:"vmid"`
		Action string `json:"action"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	switch in.Action {
	case "start", "stop", "shutdown", "reboot":
	default:
		cmFail(w, http.StatusBadRequest, "Ungültige Aktion")
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Gast")
		return
	}
	data, err := m.pve(req.Context(), http.MethodPost, m.guestPath(in.Kind, in.VMID)+"/status/"+in.Action, nil)
	m.reply(w, "power:"+in.Action, data, err, map[string]any{"kind": in.Kind, "vmid": in.VMID})
}

func (m *cerberusManage) configure(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Kind   string `json:"kind"`
		VMID   int    `json:"vmid"`
		Cores  int    `json:"cores"`
		Memory int    `json:"memory"` // MiB
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) || !cmRange(in.Cores, 1, 512) || !cmRange(in.Memory, 64, 4194304) {
		cmFail(w, http.StatusBadRequest, "Ungültige Werte für Kerne oder Arbeitsspeicher")
		return
	}
	form := url.Values{"cores": {strconv.Itoa(in.Cores)}, "memory": {strconv.Itoa(in.Memory)}}
	data, err := m.pve(req.Context(), http.MethodPut, m.guestPath(in.Kind, in.VMID)+"/config", form)
	m.reply(w, "config", data, err, map[string]any{"kind": in.Kind, "vmid": in.VMID, "cores": in.Cores, "memory": in.Memory})
}

func (m *cerberusManage) guestConfig(ctx context.Context, kind string, vmid int) (map[string]any, error) {
	raw, err := m.pve(ctx, http.MethodGet, m.guestPath(kind, vmid)+"/config", nil)
	if err != nil {
		return nil, err
	}
	cfg := map[string]any{}
	_ = json.Unmarshal(raw, &cfg)
	return cfg, nil
}

func (m *cerberusManage) resize(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Kind   string `json:"kind"`
		VMID   int    `json:"vmid"`
		AddGiB int    `json:"addGiB"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) || !cmRange(in.AddGiB, 1, 65536) {
		cmFail(w, http.StatusBadRequest, "Ungültige Größe")
		return
	}
	disk := "rootfs"
	if in.Kind == "qemu" {
		cfg, err := m.guestConfig(req.Context(), in.Kind, in.VMID)
		if err != nil {
			cmFail(w, http.StatusBadGateway, err.Error())
			return
		}
		disk = ""
		for _, key := range []string{"scsi0", "virtio0", "sata0", "ide0"} {
			if v, ok := cfg[key].(string); ok && !strings.Contains(v, "media=cdrom") {
				disk = key
				break
			}
		}
		if disk == "" {
			cmFail(w, http.StatusConflict, "Keine Festplatte gefunden, die vergrößert werden kann")
			return
		}
	}
	form := url.Values{"disk": {disk}, "size": {"+" + strconv.Itoa(in.AddGiB) + "G"}}
	data, err := m.pve(req.Context(), http.MethodPut, m.guestPath(in.Kind, in.VMID)+"/resize", form)
	m.reply(w, "resize", data, err, map[string]any{"kind": in.Kind, "vmid": in.VMID, "disk": disk, "addGiB": in.AddGiB})
}

func (m *cerberusManage) remove(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Kind    string `json:"kind"`
		VMID    int    `json:"vmid"`
		Confirm string `json:"confirm"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Gast")
		return
	}
	cfg, err := m.guestConfig(req.Context(), in.Kind, in.VMID)
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	name, _ := cfg["name"].(string)
	if in.Kind == "lxc" {
		name, _ = cfg["hostname"].(string)
	}
	if name == "" {
		name = strconv.Itoa(in.VMID)
	}
	if strings.TrimSpace(in.Confirm) != name {
		cmFail(w, http.StatusBadRequest, "Der eingegebene Name stimmt nicht überein")
		return
	}
	raw, err := m.pve(req.Context(), http.MethodGet, m.guestPath(in.Kind, in.VMID)+"/status/current", nil)
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	var cur struct {
		Status string `json:"status"`
	}
	_ = json.Unmarshal(raw, &cur)
	if cur.Status != "stopped" {
		cmFail(w, http.StatusConflict, "Der Gast muss vor dem Löschen gestoppt sein")
		return
	}
	form := url.Values{"purge": {"1"}}
	if in.Kind == "qemu" {
		form.Set("destroy-unreferenced-disks", "1")
	}
	data, err := m.pve(req.Context(), http.MethodDelete, m.guestPath(in.Kind, in.VMID), form)
	m.reply(w, "delete", data, err, map[string]any{"kind": in.Kind, "vmid": in.VMID, "name": name})
}

type cmNetwork struct {
	Bridge  string `json:"bridge"`
	IP      string `json:"ip"`      // "", "dhcp" or CIDR
	Gateway string `json:"gateway"` // optional with a static IP
}

func (n cmNetwork) validate() error {
	if n.Bridge == "" {
		return nil
	}
	if !cmBridgeRe.MatchString(n.Bridge) {
		return errors.New("Ungültige Bridge")
	}
	if n.IP != "" && n.IP != "dhcp" {
		if _, err := netip.ParsePrefix(n.IP); err != nil {
			return errors.New("IP-Adresse muss als CIDR angegeben werden, z. B. 10.0.0.10/24")
		}
	}
	if n.Gateway != "" {
		if _, err := netip.ParseAddr(n.Gateway); err != nil {
			return errors.New("Ungültiges Gateway")
		}
	}
	return nil
}

func cmBool(b bool) string {
	if b {
		return "1"
	}
	return "0"
}

func (m *cerberusManage) createLXC(w http.ResponseWriter, req *http.Request) {
	var in struct {
		VMID     int       `json:"vmid"`
		Hostname string    `json:"hostname"`
		Template string    `json:"template"`
		Storage  string    `json:"storage"`
		DiskGiB  int       `json:"diskGiB"`
		Cores    int       `json:"cores"`
		Memory   int       `json:"memory"`
		Swap     int       `json:"swap"`
		Password string    `json:"password"`
		SSHKey   string    `json:"sshKey"`
		Net      cmNetwork `json:"net"`
		Start    bool      `json:"start"`
		Nesting  bool      `json:"nesting"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	in.SSHKey = strings.TrimSpace(in.SSHKey)
	switch {
	case !cmVMID(in.VMID):
		cmFail(w, http.StatusBadRequest, "Ungültige ID (ab 100)")
	case !cmNameRe.MatchString(in.Hostname):
		cmFail(w, http.StatusBadRequest, "Ungültiger Name (Buchstaben, Ziffern, Bindestrich)")
	case !cmVolidRe.MatchString(in.Template) || !strings.Contains(in.Template, ":vztmpl/"):
		cmFail(w, http.StatusBadRequest, "Bitte eine Vorlage wählen")
	case !cmStorageRe.MatchString(in.Storage):
		cmFail(w, http.StatusBadRequest, "Ungültiger Storage")
	case !cmRange(in.DiskGiB, 1, 65536) || !cmRange(in.Cores, 1, 512) || !cmRange(in.Memory, 64, 4194304) || !cmRange(in.Swap, 0, 4194304):
		cmFail(w, http.StatusBadRequest, "Ungültige Werte für Platte, Kerne oder Arbeitsspeicher")
	case in.Password == "" && in.SSHKey == "":
		cmFail(w, http.StatusBadRequest, "Root-Passwort oder SSH-Schlüssel angeben")
	case in.Password != "" && (len(in.Password) < 8 || len(in.Password) > 128):
		cmFail(w, http.StatusBadRequest, "Das Passwort braucht mindestens 8 Zeichen")
	case in.SSHKey != "" && !cmSSHKeyRe.MatchString(in.SSHKey):
		cmFail(w, http.StatusBadRequest, "Ungültiger SSH-Schlüssel")
	case in.Net.validate() != nil:
		cmFail(w, http.StatusBadRequest, in.Net.validate().Error())
	default:
		form := url.Values{
			"vmid":         {strconv.Itoa(in.VMID)},
			"hostname":     {in.Hostname},
			"ostemplate":   {in.Template},
			"rootfs":       {in.Storage + ":" + strconv.Itoa(in.DiskGiB)},
			"cores":        {strconv.Itoa(in.Cores)},
			"memory":       {strconv.Itoa(in.Memory)},
			"swap":         {strconv.Itoa(in.Swap)},
			"unprivileged": {"1"},
			// Console opens a root shell directly (owner's choice): containers are
			// created without a usable root password, a login prompt would be a dead end.
			"cmode": {"shell"},
			"start": {cmBool(in.Start)},
		}
		if in.Nesting {
			form.Set("features", "nesting=1")
		}
		if in.Password != "" {
			form.Set("password", in.Password)
		}
		if in.SSHKey != "" {
			form.Set("ssh-public-keys", in.SSHKey)
		}
		if in.Net.Bridge != "" {
			net := "name=eth0,bridge=" + in.Net.Bridge
			if in.Net.IP != "" {
				net += ",ip=" + in.Net.IP
			}
			if in.Net.Gateway != "" && in.Net.IP != "dhcp" && in.Net.IP != "" {
				net += ",gw=" + in.Net.Gateway
			}
			form.Set("net0", net)
		}
		data, err := m.pve(req.Context(), http.MethodPost, m.nodePath()+"/lxc", form)
		m.reply(w, "create:lxc", data, err, map[string]any{"vmid": in.VMID, "hostname": in.Hostname, "template": in.Template})
	}
}

func (m *cerberusManage) createQEMU(w http.ResponseWriter, req *http.Request) {
	var in struct {
		VMID    int    `json:"vmid"`
		Name    string `json:"name"`
		Storage string `json:"storage"`
		DiskGiB int    `json:"diskGiB"`
		Cores   int    `json:"cores"`
		Memory  int    `json:"memory"`
		ISO     string `json:"iso"`
		Bridge  string `json:"bridge"`
		Start   bool   `json:"start"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	switch {
	case !cmVMID(in.VMID):
		cmFail(w, http.StatusBadRequest, "Ungültige ID (ab 100)")
	case !cmNameRe.MatchString(in.Name):
		cmFail(w, http.StatusBadRequest, "Ungültiger Name (Buchstaben, Ziffern, Bindestrich)")
	case !cmStorageRe.MatchString(in.Storage):
		cmFail(w, http.StatusBadRequest, "Ungültiger Storage")
	case !cmRange(in.DiskGiB, 1, 65536) || !cmRange(in.Cores, 1, 512) || !cmRange(in.Memory, 64, 4194304):
		cmFail(w, http.StatusBadRequest, "Ungültige Werte für Platte, Kerne oder Arbeitsspeicher")
	case in.ISO != "" && (!cmVolidRe.MatchString(in.ISO) || !strings.Contains(in.ISO, ":iso/")):
		cmFail(w, http.StatusBadRequest, "Ungültiges ISO-Abbild")
	case in.Bridge != "" && !cmBridgeRe.MatchString(in.Bridge):
		cmFail(w, http.StatusBadRequest, "Ungültige Bridge")
	default:
		form := url.Values{
			"vmid":    {strconv.Itoa(in.VMID)},
			"name":    {in.Name},
			"cores":   {strconv.Itoa(in.Cores)},
			"sockets": {"1"},
			"memory":  {strconv.Itoa(in.Memory)},
			"ostype":  {"l26"},
			"scsihw":  {"virtio-scsi-single"},
			"scsi0":   {in.Storage + ":" + strconv.Itoa(in.DiskGiB) + m.diskFormat(req.Context(), in.Storage)},
			"agent":   {"1"},
			"boot":    {"order=scsi0"},
			"start":   {cmBool(in.Start)},
		}
		if in.ISO != "" {
			form.Set("ide2", in.ISO+",media=cdrom")
			form.Set("boot", "order=scsi0;ide2")
		}
		if in.Bridge != "" {
			form.Set("net0", "virtio,bridge="+in.Bridge)
		}
		data, err := m.pve(req.Context(), http.MethodPost, m.nodePath()+"/qemu", form)
		m.reply(w, "create:qemu", data, err, map[string]any{"vmid": in.VMID, "name": in.Name, "iso": in.ISO})
	}
}

func (m *cerberusManage) downloadTemplate(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Storage  string `json:"storage"`
		Template string `json:"template"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmStorageRe.MatchString(in.Storage) || !cmTemplateRe.MatchString(in.Template) {
		cmFail(w, http.StatusBadRequest, "Ungültige Vorlage")
		return
	}
	data, err := m.pve(req.Context(), http.MethodPost, m.nodePath()+"/aplinfo", url.Values{"storage": {in.Storage}, "template": {in.Template}})
	m.reply(w, "template:download", data, err, map[string]any{"storage": in.Storage, "template": in.Template})
}

func (m *cerberusManage) downloadISO(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Storage  string `json:"storage"`
		URL      string `json:"url"`
		Filename string `json:"filename"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	u, err := url.Parse(strings.TrimSpace(in.URL))
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		cmFail(w, http.StatusBadRequest, "Bitte eine https-Adresse angeben")
		return
	}
	if !cmStorageRe.MatchString(in.Storage) || !cmISONameRe.MatchString(in.Filename) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Dateiname (muss auf .iso enden)")
		return
	}
	form := url.Values{"content": {"iso"}, "url": {u.String()}, "filename": {in.Filename}}
	data, err := m.pve(req.Context(), http.MethodPost, m.nodePath()+"/storage/"+url.PathEscape(in.Storage)+"/download-url", form)
	m.reply(w, "iso:download", data, err, map[string]any{"storage": in.Storage, "host": u.Host, "filename": in.Filename})
}

// diskFormat asks for qcow2 on file-based storages: their default (raw) cannot take snapshots.
func (m *cerberusManage) diskFormat(ctx context.Context, storage string) string {
	raw, err := m.pve(ctx, http.MethodGet, m.nodePath()+"/storage", nil)
	if err != nil {
		return ""
	}
	var list []struct {
		Storage string `json:"storage"`
		Type    string `json:"type"`
	}
	_ = json.Unmarshal(raw, &list)
	for _, s := range list {
		if s.Storage == storage {
			switch s.Type {
			case "dir", "nfs", "cifs", "glusterfs", "cephfs", "btrfs":
				return ",format=qcow2"
			}
		}
	}
	return ""
}
