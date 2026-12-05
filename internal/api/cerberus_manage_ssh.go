package api

// Cerberus ↔ SSH keys: who may log in to the host and to every container.
//
// This process is unprivileged and cannot look into the guests, so it only
// checks requests and queues them. The root helper /usr/local/sbin/cerberus-ssh,
// started by cerberus-ssh.path as soon as a request file appears in
// <dataDir>/ssh-queue, reads and changes the key files and reports through a
// status file that is only read here. Whether the host itself may be changed
// is the helper's decision (/etc/cerberus-ssh.json, root's file), not ours.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/rs/zerolog/log"
)

const (
	cmSSHStatusPath = "/var/lib/cerberus-ssh/status.json"
	cmSSHHelperPath = "/usr/local/sbin/cerberus-ssh"
)

var (
	cmSSHTargetRe = regexp.MustCompile(`^(host|lxc/[1-9][0-9]{2,8})$`)
	cmSSHUserRe   = regexp.MustCompile(`^[a-z_][a-z0-9_-]{0,31}$`)
	cmSSHPrintRe  = regexp.MustCompile(`^SHA256:[A-Za-z0-9+/]{43}$`)
)

type cmSSHPlace struct {
	Target string `json:"target"`
	User   string `json:"user"`
}

func (m *cerberusManage) sshQueueDir() string { return filepath.Join(filepath.Dir(m.path), "ssh-queue") }

func (m *cerberusManage) serveSSH(w http.ResponseWriter, req *http.Request, route string) {
	switch route {
	case "ssh/status":
		m.sshStatus(w, req)
	case "ssh/scan":
		m.sshScan(w, req)
	case "ssh/add":
		m.sshAdd(w, req)
	case "ssh/remove":
		m.sshRemove(w, req)
	case "ssh/keygen":
		m.sshKeygen(w, req)
	default:
		cmFail(w, http.StatusNotFound, "Unbekannter Endpunkt")
	}
}

func (m *cerberusManage) sshPending() int {
	entries, err := os.ReadDir(m.sshQueueDir())
	if err != nil {
		return 0
	}
	return len(entries)
}

func (m *cerberusManage) sshStatus(w http.ResponseWriter, _ *http.Request) {
	out := map[string]any{"pending": m.sshPending()}
	if _, err := os.Stat(cmSSHHelperPath); err == nil {
		out["helper"] = true
	}
	if raw, err := os.ReadFile(cmSSHStatusPath); err == nil && len(raw) < 4<<20 && json.Valid(raw) {
		out["status"] = json.RawMessage(raw)
	}
	cmJSON(w, http.StatusOK, out)
}

// sshQueue hands one request to the root helper and returns the id under
// which the helper reports the outcome. The file is written next to the queue
// and moved in, so the helper never sees half a request.
func (m *cerberusManage) sshQueue(request map[string]any) (string, error) {
	if _, err := os.Stat(cmSSHHelperPath); err != nil {
		return "", errors.New("Der Schlüsseldienst (cerberus-ssh) ist auf dem Server nicht eingerichtet")
	}
	dir := m.sshQueueDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", errors.New("Warteschlange nicht beschreibbar")
	}
	if m.sshPending() >= 20 {
		return "", errors.New("Es warten schon viele Aufträge – bitte abwarten")
	}
	raw := make([]byte, 8)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	id := hex.EncodeToString(raw)
	request["id"] = id
	body, err := json.Marshal(request)
	if err != nil {
		return "", err
	}
	tmp := filepath.Join(filepath.Dir(m.path), ".ssh-request-"+id)
	if err := os.WriteFile(tmp, body, 0o600); err != nil {
		return "", errors.New("Auftrag konnte nicht geschrieben werden")
	}
	if err := os.Rename(tmp, filepath.Join(dir, id+".json")); err != nil {
		_ = os.Remove(tmp)
		return "", errors.New("Auftrag konnte nicht eingereiht werden")
	}
	return id, nil
}

func (m *cerberusManage) sshReply(w http.ResponseWriter, action string, request map[string]any, fields map[string]any) {
	id, err := m.sshQueue(request)
	ev := log.Info()
	if err != nil {
		ev = log.Warn().Err(err)
	}
	ev.Str("component", "cerberus_manage").Str("action", action).Str("request", id).Fields(fields).Msg("ssh key action requested")
	if err != nil {
		cmFail(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

func cmSSHPlaces(places []cmSSHPlace) ([]string, bool) {
	if len(places) == 0 || len(places) > 100 {
		return nil, false
	}
	names := make([]string, 0, len(places))
	for _, p := range places {
		if !cmSSHTargetRe.MatchString(p.Target) || !cmSSHUserRe.MatchString(p.User) {
			return nil, false
		}
		names = append(names, p.User+"@"+p.Target)
	}
	return names, true
}

func (m *cerberusManage) sshScan(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		cmFail(w, http.StatusMethodNotAllowed, "POST erforderlich")
		return
	}
	id, err := m.sshQueue(map[string]any{"action": "scan"})
	if err != nil {
		cmFail(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}

func (m *cerberusManage) sshAdd(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Targets []cmSSHPlace `json:"targets"`
		Key     string       `json:"key"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	key := strings.Join(strings.Fields(in.Key), " ")
	if len(key) > 16000 || !cmSSHKeyRe.MatchString(key) {
		cmFail(w, http.StatusBadRequest, "Das ist kein öffentlicher SSH-Schlüssel (er beginnt z. B. mit „ssh-ed25519“)")
		return
	}
	names, ok := cmSSHPlaces(in.Targets)
	if !ok {
		cmFail(w, http.StatusBadRequest, "Bitte mindestens ein Ziel wählen")
		return
	}
	m.sshReply(w, "ssh:add", map[string]any{"action": "add", "targets": in.Targets, "key": key},
		map[string]any{"targets": names, "keyType": strings.SplitN(key, " ", 2)[0]})
}

func (m *cerberusManage) sshRemove(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Targets     []cmSSHPlace `json:"targets"`
		Fingerprint string       `json:"fingerprint"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	names, ok := cmSSHPlaces(in.Targets)
	if !ok || !cmSSHPrintRe.MatchString(in.Fingerprint) {
		cmFail(w, http.StatusBadRequest, "Ungültiger Schlüssel oder Ziel")
		return
	}
	m.sshReply(w, "ssh:remove", map[string]any{"action": "remove", "targets": in.Targets, "fingerprint": in.Fingerprint},
		map[string]any{"targets": names, "fingerprint": in.Fingerprint})
}

func (m *cerberusManage) sshKeygen(w http.ResponseWriter, req *http.Request) {
	var in cmSSHPlace
	if !cmDecode(w, req, &in) {
		return
	}
	names, ok := cmSSHPlaces([]cmSSHPlace{in})
	if !ok {
		cmFail(w, http.StatusBadRequest, "Ungültiges Ziel")
		return
	}
	m.sshReply(w, "ssh:keygen", map[string]any{"action": "keygen", "targets": []cmSSHPlace{in}}, map[string]any{"targets": names})
}
