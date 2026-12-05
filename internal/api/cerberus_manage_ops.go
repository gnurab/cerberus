package api

// Cerberus guest operations beyond create/configure: console, snapshots,
// backups with restore, and a few host functions (status, tasks, power).
//
// The console follows the approach of the MIT-licensed pve-panel project
// (github.com/sebastianflint/pve-panel): ask Proxmox for a VNC ticket, hand the
// browser a one-time session, then relay the websocket to Proxmox' vncwebsocket.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/rs/zerolog/log"
)

type cmConsoleSession struct {
	kind    string
	vmid    int
	port    string
	ticket  string
	expires time.Time
}

var (
	cmSnapNameRe  = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_-]{1,39}$`)
	cmBackupVolRe = regexp.MustCompile(`^([A-Za-z][A-Za-z0-9._-]{0,99}):backup/(vzdump-(lxc|qemu)-([0-9]+)-[A-Za-z0-9_.:-]{1,120})$`)
	cmSessionRe   = regexp.MustCompile(`^[a-f0-9]{32}$`)

	cmConsoleMu       sync.Mutex
	cmConsoleSessions = map[string]cmConsoleSession{}
)

// serveOps handles the routes of this file; it reports whether it took the request.
func (m *cerberusManage) serveOps(w http.ResponseWriter, req *http.Request, route string) bool {
	switch route {
	case "guest/console/open":
		m.consoleOpen(w, req)
	case "guest/snapshots":
		m.snapshotList(w, req)
	case "guest/snapshot/create":
		m.snapshotCreate(w, req)
	case "guest/snapshot/delete":
		m.snapshotAction(w, req, "delete")
	case "guest/snapshot/rollback":
		m.snapshotAction(w, req, "rollback")
	case "guest/backups":
		m.backupList(w, req)
	case "guest/backup/create":
		m.backupCreate(w, req)
	case "guest/backup/restore":
		m.backupRestore(w, req)
	case "guest/backup/delete":
		m.backupDelete(w, req)
	case "host/info":
		m.hostInfo(w, req)
	case "host/power":
		m.hostPower(w, req)
	default:
		return false
	}
	return true
}

// ------------------------------------------------------------------ console

func (m *cerberusManage) consoleOpen(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Kind string `json:"kind"`
		VMID int    `json:"vmid"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Gast")
		return
	}
	raw, err := m.pve(req.Context(), http.MethodPost, m.guestPath(in.Kind, in.VMID)+"/vncproxy", url.Values{"websocket": {"1"}})
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	var vnc struct {
		Port   json.Number `json:"port"`
		Ticket string      `json:"ticket"`
	}
	if err := json.Unmarshal(raw, &vnc); err != nil || vnc.Ticket == "" {
		cmFail(w, http.StatusBadGateway, "Proxmox hat keine Konsole geöffnet")
		return
	}
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	id := hex.EncodeToString(buf)
	cmConsoleMu.Lock()
	for key, s := range cmConsoleSessions {
		if time.Now().After(s.expires) {
			delete(cmConsoleSessions, key)
		}
	}
	cmConsoleSessions[id] = cmConsoleSession{kind: in.Kind, vmid: in.VMID, port: vnc.Port.String(), ticket: vnc.Ticket, expires: time.Now().Add(30 * time.Second)}
	cmConsoleMu.Unlock()
	log.Info().Str("component", "cerberus_manage").Str("action", "console").Str("kind", in.Kind).Int("vmid", in.VMID).Msg("guest console opened")
	// The browser's VNC client authenticates to Proxmox with the ticket as password.
	cmJSON(w, http.StatusOK, map[string]any{"session": id, "password": vnc.Ticket})
}

// consoleWS relays the browser's websocket to Proxmox. Sessions are one-time
// and short-lived; the request itself is admin-authenticated like every route here.
func (m *cerberusManage) consoleWS(w http.ResponseWriter, req *http.Request) {
	id := req.URL.Query().Get("session")
	if !cmSessionRe.MatchString(id) {
		cmFail(w, http.StatusBadRequest, "Ungültige Sitzung")
		return
	}
	cmConsoleMu.Lock()
	s, ok := cmConsoleSessions[id]
	delete(cmConsoleSessions, id)
	cmConsoleMu.Unlock()
	if !ok || time.Now().After(s.expires) {
		cmFail(w, http.StatusGone, "Die Konsolen-Sitzung ist abgelaufen")
		return
	}

	upgrader := websocket.Upgrader{
		Subprotocols: []string{"binary"},
		// Only pages of this very site may attach to a console.
		CheckOrigin: func(r *http.Request) bool {
			origin, err := url.Parse(r.Header.Get("Origin"))
			if err != nil || origin.Host == "" {
				return false
			}
			host := r.Host
			if fwd := r.Header.Get("X-Forwarded-Host"); fwd != "" {
				host = fwd
			}
			return strings.EqualFold(origin.Host, host)
		},
	}
	client, err := upgrader.Upgrade(w, req, nil)
	if err != nil {
		return
	}
	defer client.Close()

	target, _ := url.Parse(strings.TrimRight(m.cfg.Host, "/") + "/api2/json" + m.guestPath(s.kind, s.vmid) + "/vncwebsocket")
	target.Scheme = "wss"
	target.RawQuery = url.Values{"port": {s.port}, "vncticket": {s.ticket}}.Encode()
	dialer := websocket.Dialer{TLSClientConfig: m.tlsCfg, HandshakeTimeout: 15 * time.Second, Subprotocols: []string{"binary"}}
	upstream, _, err := dialer.Dial(target.String(), http.Header{"Authorization": {"PVEAPIToken=" + m.cfg.TokenID + "=" + m.cfg.Secret}})
	if err != nil {
		_ = client.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseInternalServerErr, "Proxmox-Konsole nicht erreichbar"), time.Now().Add(time.Second))
		return
	}
	defer upstream.Close()

	done := make(chan struct{}, 2)
	relay := func(dst, src *websocket.Conn) {
		defer func() { done <- struct{}{} }()
		for {
			kind, data, err := src.ReadMessage()
			if err != nil {
				return
			}
			if err := dst.WriteMessage(kind, data); err != nil {
				return
			}
		}
	}
	go relay(upstream, client)
	go relay(client, upstream)
	<-done
}

// ------------------------------------------------------------------ snapshots

func (m *cerberusManage) guestRef(w http.ResponseWriter, req *http.Request) (string, int, bool) {
	kind := req.URL.Query().Get("kind")
	vmid, _ := strconv.Atoi(req.URL.Query().Get("vmid"))
	if !cmKind(kind) || !cmVMID(vmid) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Gast")
		return "", 0, false
	}
	return kind, vmid, true
}

func (m *cerberusManage) snapshotList(w http.ResponseWriter, req *http.Request) {
	kind, vmid, ok := m.guestRef(w, req)
	if !ok {
		return
	}
	out := map[string]any{"supported": false, "snapshots": json.RawMessage("[]")}
	if raw, err := m.pve(req.Context(), http.MethodGet, m.guestPath(kind, vmid)+"/feature", url.Values{"feature": {"snapshot"}}); err == nil {
		var f struct {
			HasFeature json.Number `json:"hasFeature"`
		}
		_ = json.Unmarshal(raw, &f)
		out["supported"] = f.HasFeature.String() == "1" || f.HasFeature.String() == "true"
	}
	if raw, err := m.pve(req.Context(), http.MethodGet, m.guestPath(kind, vmid)+"/snapshot", nil); err == nil {
		out["snapshots"] = raw
	}
	cmJSON(w, http.StatusOK, out)
}

func (m *cerberusManage) snapshotCreate(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Kind        string `json:"kind"`
		VMID        int    `json:"vmid"`
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Gast")
		return
	}
	if !cmSnapNameRe.MatchString(in.Name) || in.Name == "current" {
		cmFail(w, http.StatusBadRequest, "Name: 2–40 Zeichen, Buchstaben, Ziffern, - und _, beginnend mit einem Buchstaben")
		return
	}
	form := url.Values{"snapname": {in.Name}}
	if d := strings.TrimSpace(in.Description); d != "" {
		if len(d) > 200 || strings.ContainsAny(d, "\r\n\x00") {
			cmFail(w, http.StatusBadRequest, "Beschreibung zu lang")
			return
		}
		form.Set("description", d)
	}
	data, err := m.pve(req.Context(), http.MethodPost, m.guestPath(in.Kind, in.VMID)+"/snapshot", form)
	m.reply(w, "snapshot:create", data, err, map[string]any{"kind": in.Kind, "vmid": in.VMID, "name": in.Name})
}

func (m *cerberusManage) snapshotAction(w http.ResponseWriter, req *http.Request, action string) {
	var in struct {
		Kind string `json:"kind"`
		VMID int    `json:"vmid"`
		Name string `json:"name"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) || !cmSnapNameRe.MatchString(in.Name) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Snapshot")
		return
	}
	path := m.guestPath(in.Kind, in.VMID) + "/snapshot/" + url.PathEscape(in.Name)
	var data json.RawMessage
	var err error
	if action == "rollback" {
		data, err = m.pve(req.Context(), http.MethodPost, path+"/rollback", nil)
	} else {
		data, err = m.pve(req.Context(), http.MethodDelete, path, nil)
	}
	m.reply(w, "snapshot:"+action, data, err, map[string]any{"kind": in.Kind, "vmid": in.VMID, "name": in.Name})
}

// ------------------------------------------------------------------ backups

// backupStorages lists the storages that can hold backups.
func (m *cerberusManage) backupStorages(ctx context.Context) []string {
	raw, err := m.pve(ctx, http.MethodGet, m.nodePath()+"/storage", url.Values{"content": {"backup"}, "enabled": {"1"}})
	if err != nil {
		return nil
	}
	var list []struct {
		Storage string `json:"storage"`
	}
	_ = json.Unmarshal(raw, &list)
	out := make([]string, 0, len(list))
	for _, s := range list {
		if cmStorageRe.MatchString(s.Storage) {
			out = append(out, s.Storage)
		}
	}
	return out
}

func (m *cerberusManage) backupList(w http.ResponseWriter, req *http.Request) {
	vmid, _ := strconv.Atoi(req.URL.Query().Get("vmid"))
	if !cmVMID(vmid) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Gast")
		return
	}
	storages := m.backupStorages(req.Context())
	all := []json.RawMessage{}
	for _, s := range storages {
		raw, err := m.pve(req.Context(), http.MethodGet, m.nodePath()+"/storage/"+url.PathEscape(s)+"/content", url.Values{"content": {"backup"}, "vmid": {strconv.Itoa(vmid)}})
		if err != nil {
			continue
		}
		var items []json.RawMessage
		_ = json.Unmarshal(raw, &items)
		all = append(all, items...)
	}
	cmJSON(w, http.StatusOK, map[string]any{"storages": storages, "backups": all})
}

func (m *cerberusManage) backupCreate(w http.ResponseWriter, req *http.Request) {
	var in struct {
		VMID    int    `json:"vmid"`
		Storage string `json:"storage"`
		Mode    string `json:"mode"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if in.Mode == "" {
		in.Mode = "snapshot"
	}
	if !cmVMID(in.VMID) || !cmStorageRe.MatchString(in.Storage) || (in.Mode != "snapshot" && in.Mode != "suspend" && in.Mode != "stop") {
		cmFail(w, http.StatusBadRequest, "Ungültige Angaben")
		return
	}
	form := url.Values{
		"vmid": {strconv.Itoa(in.VMID)}, "storage": {in.Storage}, "mode": {in.Mode},
		"compress": {"zstd"}, "remove": {"0"}, "notes-template": {"Cerberus: {{guestname}}"},
	}
	data, err := m.pve(req.Context(), http.MethodPost, m.nodePath()+"/vzdump", form)
	m.reply(w, "backup:create", data, err, map[string]any{"vmid": in.VMID, "storage": in.Storage, "mode": in.Mode})
}

// backupVolume validates a backup volume id and checks that it belongs to the
// given guest: a restore must never put one guest's data over another one.
func cmBackupVolume(volid, kind string, vmid int) (storage string, ok bool) {
	match := cmBackupVolRe.FindStringSubmatch(volid)
	if match == nil || strings.Contains(volid, "..") {
		return "", false
	}
	if kind != "" && match[3] != kind {
		return "", false
	}
	if vmid != 0 && match[4] != strconv.Itoa(vmid) {
		return "", false
	}
	return match[1], true
}

func (m *cerberusManage) guestNameAndState(ctx context.Context, kind string, vmid int) (name, state string, err error) {
	cfg, err := m.guestConfig(ctx, kind, vmid)
	if err != nil {
		return "", "", err
	}
	name, _ = cfg["name"].(string)
	if kind == "lxc" {
		name, _ = cfg["hostname"].(string)
	}
	if name == "" {
		name = strconv.Itoa(vmid)
	}
	raw, err := m.pve(ctx, http.MethodGet, m.guestPath(kind, vmid)+"/status/current", nil)
	if err != nil {
		return "", "", err
	}
	var cur struct {
		Status string `json:"status"`
	}
	_ = json.Unmarshal(raw, &cur)
	return name, cur.Status, nil
}

func (m *cerberusManage) backupRestore(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Kind    string `json:"kind"`
		VMID    int    `json:"vmid"`
		Volid   string `json:"volid"`
		Confirm string `json:"confirm"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmKind(in.Kind) || !cmVMID(in.VMID) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Gast")
		return
	}
	if _, ok := cmBackupVolume(in.Volid, in.Kind, in.VMID); !ok {
		cmFail(w, http.StatusBadRequest, "Diese Sicherung gehört nicht zu diesem Gast")
		return
	}
	name, state, err := m.guestNameAndState(req.Context(), in.Kind, in.VMID)
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	if strings.TrimSpace(in.Confirm) != name {
		cmFail(w, http.StatusBadRequest, "Der eingegebene Name stimmt nicht überein")
		return
	}
	if state != "stopped" {
		cmFail(w, http.StatusConflict, "Der Gast muss vor dem Wiederherstellen gestoppt sein")
		return
	}
	form := url.Values{"vmid": {strconv.Itoa(in.VMID)}, "force": {"1"}}
	path := m.nodePath() + "/qemu"
	if in.Kind == "lxc" {
		path = m.nodePath() + "/lxc"
		form.Set("ostemplate", in.Volid)
		form.Set("restore", "1")
	} else {
		form.Set("archive", in.Volid)
	}
	data, err := m.pve(req.Context(), http.MethodPost, path, form)
	m.reply(w, "backup:restore", data, err, map[string]any{"kind": in.Kind, "vmid": in.VMID, "volid": in.Volid})
}

func (m *cerberusManage) backupDelete(w http.ResponseWriter, req *http.Request) {
	var in struct {
		VMID  int    `json:"vmid"`
		Volid string `json:"volid"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	storage, ok := cmBackupVolume(in.Volid, "", in.VMID)
	if !ok || !cmVMID(in.VMID) {
		cmFail(w, http.StatusBadRequest, "Ungültige Sicherung")
		return
	}
	data, err := m.pve(req.Context(), http.MethodDelete, m.nodePath()+"/storage/"+url.PathEscape(storage)+"/content/"+url.PathEscape(in.Volid), nil)
	m.reply(w, "backup:delete", data, err, map[string]any{"vmid": in.VMID, "volid": in.Volid})
}

// ------------------------------------------------------------------ host

func (m *cerberusManage) hostInfo(w http.ResponseWriter, req *http.Request) {
	ctx := req.Context()
	out := map[string]any{"node": m.cfg.Node}
	for key, call := range map[string]struct {
		path  string
		query url.Values
	}{
		"status":   {m.nodePath() + "/status", nil},
		"network":  {m.nodePath() + "/network", nil},
		"storages": {m.nodePath() + "/storage", nil},
		"updates":  {m.nodePath() + "/apt/update", nil},
		"tasks":    {m.nodePath() + "/tasks", url.Values{"limit": {"12"}}},
	} {
		if raw, err := m.pve(ctx, http.MethodGet, call.path, call.query); err == nil {
			out[key] = raw
		}
	}
	cmJSON(w, http.StatusOK, out)
}

func (m *cerberusManage) hostPower(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Action  string `json:"action"`
		Confirm string `json:"confirm"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if in.Action != "reboot" && in.Action != "shutdown" {
		cmFail(w, http.StatusBadRequest, "Ungültige Aktion")
		return
	}
	if strings.TrimSpace(in.Confirm) != m.cfg.Node {
		cmFail(w, http.StatusBadRequest, fmt.Sprintf("Zur Bestätigung den Servernamen %q eingeben", m.cfg.Node))
		return
	}
	data, err := m.pve(req.Context(), http.MethodPost, m.nodePath()+"/status", url.Values{"command": {in.Action}})
	m.reply(w, "host:"+in.Action, data, err, map[string]any{"node": m.cfg.Node})
}
