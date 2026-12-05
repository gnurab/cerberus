package api

// Cerberus ↔ GitLab: keep every guest, the host and its configuration in a
// private GitLab project.
//
// This process is unprivileged and cannot read guest disks, so it only does the
// light part: check and store the access token, show what happened, and queue
// requests. The work itself (vzdump, encryption, upload) is done by the root
// helper /usr/local/sbin/cerberus-gitlab, started by cerberus-gitlab.path as
// soon as a request file appears in <dataDir>/gitlab-queue. The helper reports
// through a status file that is only read here. The token never leaves the
// server again: no endpoint returns it.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/rs/zerolog/log"
)

const (
	cmGitLabStatusPath = "/var/lib/cerberus-gitlab/status.json"
	cmGitLabHelperPath = "/usr/local/sbin/cerberus-gitlab"
	cmGitLabDefault    = "https://gitlab.com"
)

var (
	cmGitLabTargetRe  = regexp.MustCompile(`^((lxc|qemu)/[1-9][0-9]{2,8}|host|config|all)$`)
	cmGitLabVersionRe = regexp.MustCompile(`^[0-9]{8}-[0-9]{6}$`)
	cmGitLabTokenRe   = regexp.MustCompile(`^[A-Za-z0-9._=-]{20,255}$`)

	cmGitLabClient = &http.Client{Timeout: 20 * time.Second}
)

type cmGitLabConfig struct {
	Host         string `json:"host"`
	Token        string `json:"token"`
	Username     string `json:"username"`
	Name         string `json:"name"`
	TokenName    string `json:"tokenName,omitempty"`
	TokenExpires string `json:"tokenExpires,omitempty"`
	Keep         int    `json:"keep"`
	Connected    int64  `json:"connected"`
}

func (m *cerberusManage) gitlabDir() string        { return filepath.Dir(m.path) }
func (m *cerberusManage) gitlabConfigPath() string { return filepath.Join(m.gitlabDir(), "gitlab.json") }
func (m *cerberusManage) gitlabQueueDir() string   { return filepath.Join(m.gitlabDir(), "gitlab-queue") }

func (m *cerberusManage) gitlabLoad() *cmGitLabConfig {
	raw, err := os.ReadFile(m.gitlabConfigPath())
	if err != nil {
		return nil
	}
	var cfg cmGitLabConfig
	if json.Unmarshal(raw, &cfg) != nil || cfg.Host == "" || cfg.Token == "" {
		return nil
	}
	if cfg.Keep < 1 || cfg.Keep > 20 {
		cfg.Keep = 2
	}
	return &cfg
}

func (m *cerberusManage) gitlabSave(cfg *cmGitLabConfig) error {
	raw, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	tmp := m.gitlabConfigPath() + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, m.gitlabConfigPath())
}

func (m *cerberusManage) serveGitLab(w http.ResponseWriter, req *http.Request, route string) {
	switch route {
	case "gitlab/status":
		m.gitlabStatus(w, req)
	case "gitlab/connect":
		m.gitlabConnect(w, req)
	case "gitlab/disconnect":
		m.gitlabDisconnect(w, req)
	case "gitlab/settings":
		m.gitlabSettings(w, req)
	case "gitlab/backup":
		m.gitlabBackup(w, req)
	case "gitlab/fetch":
		m.gitlabFetch(w, req)
	default:
		cmFail(w, http.StatusNotFound, "Unbekannter Endpunkt")
	}
}

func (m *cerberusManage) gitlabPending() int {
	entries, err := os.ReadDir(m.gitlabQueueDir())
	if err != nil {
		return 0
	}
	return len(entries)
}

func (m *cerberusManage) gitlabStatus(w http.ResponseWriter, _ *http.Request) {
	out := map[string]any{"connected": false, "pending": m.gitlabPending()}
	if _, err := os.Stat(cmGitLabHelperPath); err == nil {
		out["helper"] = true
	}
	if cfg := m.gitlabLoad(); cfg != nil {
		out["connected"] = true
		out["host"] = cfg.Host
		out["username"] = cfg.Username
		out["name"] = cfg.Name
		out["tokenName"] = cfg.TokenName
		out["tokenExpires"] = cfg.TokenExpires
		out["keep"] = cfg.Keep
		out["since"] = cfg.Connected
	}
	if raw, err := os.ReadFile(cmGitLabStatusPath); err == nil && len(raw) < 2<<20 && json.Valid(raw) {
		out["status"] = json.RawMessage(raw)
	}
	cmJSON(w, http.StatusOK, out)
}

// cmGitLabHost accepts "gitlab.com", "https://gitlab.example.org" and the like
// and returns the bare https origin.
func cmGitLabHost(in string) (string, error) {
	in = strings.TrimSpace(in)
	if in == "" {
		return cmGitLabDefault, nil
	}
	if !strings.Contains(in, "://") {
		in = "https://" + in
	}
	u, err := url.Parse(in)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
		strings.Trim(u.Path, "/") != "" || len(in) > 200 {
		return "", errors.New("Adresse bitte als https://gitlab.example.org angeben")
	}
	return "https://" + u.Host, nil
}

func cmGitLabGet(ctx context.Context, host, token, path string, dst any) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, host+"/api/v4"+path, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("PRIVATE-TOKEN", token)
	req.Header.Set("User-Agent", "cerberus-gitlab")
	resp, err := cmGitLabClient.Do(req)
	if err != nil {
		return 0, fmt.Errorf("GitLab nicht erreichbar: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return resp.StatusCode, fmt.Errorf("GitLab antwortet mit %s", resp.Status)
	}
	return resp.StatusCode, json.Unmarshal(raw, dst)
}

func (m *cerberusManage) gitlabConnect(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Host      string `json:"host"`
		Token     string `json:"token"`
		BackupNow bool   `json:"backupNow"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	host, err := cmGitLabHost(in.Host)
	if err != nil {
		cmFail(w, http.StatusBadRequest, err.Error())
		return
	}
	token := strings.TrimSpace(in.Token)
	if !cmGitLabTokenRe.MatchString(token) {
		cmFail(w, http.StatusBadRequest, "Das sieht nicht nach einem GitLab-Zugangstoken aus")
		return
	}
	var user struct {
		Username string `json:"username"`
		Name     string `json:"name"`
		State    string `json:"state"`
	}
	if code, err := cmGitLabGet(req.Context(), host, token, "/user", &user); err != nil || user.Username == "" {
		msg := "GitLab hat den Token nicht angenommen"
		if code == http.StatusUnauthorized {
			msg = "Token ungültig oder abgelaufen"
		} else if code == http.StatusForbidden {
			msg = "Dem Token fehlt der Scope „api“"
		} else if err != nil && code == 0 {
			msg = err.Error()
		}
		log.Warn().Str("component", "cerberus_manage").Str("action", "gitlab:connect").Str("host", host).Int("status", code).Msg("gitlab token rejected")
		cmFail(w, http.StatusBadGateway, msg)
		return
	}
	cfg := &cmGitLabConfig{Host: host, Token: token, Username: user.Username, Name: user.Name, Keep: 2, Connected: time.Now().Unix()}
	if old := m.gitlabLoad(); old != nil {
		cfg.Keep = old.Keep
	}
	// Personal access tokens can describe themselves; other token kinds cannot, which is fine.
	var self struct {
		Name      string   `json:"name"`
		Scopes    []string `json:"scopes"`
		ExpiresAt string   `json:"expires_at"`
	}
	if _, err := cmGitLabGet(req.Context(), host, token, "/personal_access_tokens/self", &self); err == nil {
		hasAPI := false
		for _, s := range self.Scopes {
			hasAPI = hasAPI || s == "api"
		}
		if !hasAPI {
			cmFail(w, http.StatusBadRequest, "Dem Token fehlt der Scope „api“ – bitte einen neuen Token mit „api“ anlegen")
			return
		}
		cfg.TokenName, cfg.TokenExpires = self.Name, self.ExpiresAt
	}
	if err := m.gitlabSave(cfg); err != nil {
		cmFail(w, http.StatusInternalServerError, "Zugang konnte nicht gespeichert werden")
		return
	}
	log.Info().Str("component", "cerberus_manage").Str("action", "gitlab:connect").Str("host", host).Str("user", user.Username).Msg("gitlab connected")
	queued := false
	if in.BackupNow {
		queued = m.gitlabQueue(map[string]any{"action": "backup", "targets": []string{"all"}}) == nil
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true, "username": user.Username, "queued": queued})
}

func (m *cerberusManage) gitlabDisconnect(w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		cmFail(w, http.StatusMethodNotAllowed, "POST erforderlich")
		return
	}
	if err := os.Remove(m.gitlabConfigPath()); err != nil && !os.IsNotExist(err) {
		cmFail(w, http.StatusInternalServerError, "Zugang konnte nicht entfernt werden")
		return
	}
	log.Info().Str("component", "cerberus_manage").Str("action", "gitlab:disconnect").Msg("gitlab disconnected")
	cmJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (m *cerberusManage) gitlabSettings(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Keep int `json:"keep"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	cfg := m.gitlabLoad()
	if cfg == nil {
		cmFail(w, http.StatusConflict, "GitLab ist noch nicht verbunden")
		return
	}
	if !cmRange(in.Keep, 1, 20) {
		cmFail(w, http.StatusBadRequest, "Aufbewahrung: 1 bis 20 Sicherungen")
		return
	}
	cfg.Keep = in.Keep
	if err := m.gitlabSave(cfg); err != nil {
		cmFail(w, http.StatusInternalServerError, "Einstellung konnte nicht gespeichert werden")
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// gitlabQueue hands one request to the root helper. The file is written next
// to the queue and moved in, so the helper never sees half a request.
func (m *cerberusManage) gitlabQueue(request map[string]any) error {
	if _, err := os.Stat(cmGitLabHelperPath); err != nil {
		return errors.New("Der Sicherungsdienst (cerberus-gitlab) ist auf dem Server nicht eingerichtet")
	}
	dir := m.gitlabQueueDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return errors.New("Warteschlange nicht beschreibbar")
	}
	if m.gitlabPending() >= 20 {
		return errors.New("Es warten schon viele Aufträge – bitte abwarten")
	}
	raw, err := json.Marshal(request)
	if err != nil {
		return err
	}
	id := make([]byte, 8)
	if _, err := rand.Read(id); err != nil {
		return err
	}
	name := fmt.Sprintf("%d-%s.json", time.Now().UnixNano(), hex.EncodeToString(id))
	tmp := filepath.Join(m.gitlabDir(), ".gitlab-request-"+name)
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return errors.New("Auftrag konnte nicht geschrieben werden")
	}
	if err := os.Rename(tmp, filepath.Join(dir, name)); err != nil {
		_ = os.Remove(tmp)
		return errors.New("Auftrag konnte nicht eingereiht werden")
	}
	return nil
}

func (m *cerberusManage) gitlabBackup(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Targets []string `json:"targets"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if m.gitlabLoad() == nil {
		cmFail(w, http.StatusConflict, "GitLab ist noch nicht verbunden")
		return
	}
	if len(in.Targets) == 0 || len(in.Targets) > 200 {
		cmFail(w, http.StatusBadRequest, "Nichts ausgewählt")
		return
	}
	for _, t := range in.Targets {
		if !cmGitLabTargetRe.MatchString(t) {
			cmFail(w, http.StatusBadRequest, "Ungültiges Ziel")
			return
		}
	}
	err := m.gitlabQueue(map[string]any{"action": "backup", "targets": in.Targets})
	ev := log.Info()
	if err != nil {
		ev = log.Warn().Err(err)
	}
	ev.Str("component", "cerberus_manage").Str("action", "gitlab:backup").Strs("targets", in.Targets).Msg("gitlab backup requested")
	if err != nil {
		cmFail(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// gitlabFetch asks the helper to download one stored image and put it,
// decrypted, into the local backup folder, where the guest's "Sicherungen"
// dialog lists it and can restore it.
func (m *cerberusManage) gitlabFetch(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Target  string `json:"target"`
		Version string `json:"version"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if m.gitlabLoad() == nil {
		cmFail(w, http.StatusConflict, "GitLab ist noch nicht verbunden")
		return
	}
	if !cmGitLabTargetRe.MatchString(in.Target) || !strings.Contains(in.Target, "/") ||
		(in.Version != "" && !cmGitLabVersionRe.MatchString(in.Version)) {
		cmFail(w, http.StatusBadRequest, "Ungültige Sicherung")
		return
	}
	err := m.gitlabQueue(map[string]any{"action": "fetch", "target": in.Target, "version": in.Version})
	ev := log.Info()
	if err != nil {
		ev = log.Warn().Err(err)
	}
	ev.Str("component", "cerberus_manage").Str("action", "gitlab:fetch").Str("target", in.Target).Str("version", in.Version).Msg("gitlab fetch requested")
	if err != nil {
		cmFail(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true})
}
