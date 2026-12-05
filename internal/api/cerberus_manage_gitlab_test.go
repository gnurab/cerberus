package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Connect, queue and disconnect against a stand-in for the GitLab API.
func TestCerberusManageGitLab(t *testing.T) {
	const token = "glpat-0123456789abcdefghij"
	scopes := []string{"api"}
	gitlab := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("PRIVATE-TOKEN") != token {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch req.URL.Path {
		case "/api/v4/user":
			_ = json.NewEncoder(w).Encode(map[string]any{"username": "tester", "name": "Test Er"})
		case "/api/v4/personal_access_tokens/self":
			_ = json.NewEncoder(w).Encode(map[string]any{"name": "cerberus", "scopes": scopes, "expires_at": "2027-06-01"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer gitlab.Close()
	oldClient := cmGitLabClient
	cmGitLabClient = gitlab.Client()
	defer func() { cmGitLabClient = oldClient }()

	dir := t.TempDir()
	m := &cerberusManage{path: filepath.Join(dir, "manage.json")}
	do := func(route string, body any) (int, map[string]any) {
		t.Helper()
		method, buf := http.MethodGet, &bytes.Buffer{}
		if body != nil {
			method = http.MethodPost
			_ = json.NewEncoder(buf).Encode(body)
		}
		rec := httptest.NewRecorder()
		m.serveGitLab(rec, httptest.NewRequest(method, cerberusManagePrefix+route, buf), route)
		out := map[string]any{}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	queued := func() []string {
		entries, _ := os.ReadDir(filepath.Join(dir, "gitlab-queue"))
		var out []string
		for _, e := range entries {
			raw, _ := os.ReadFile(filepath.Join(dir, "gitlab-queue", e.Name()))
			out = append(out, string(raw))
		}
		return out
	}

	if code, out := do("gitlab/status", nil); code != 200 || out["connected"] != false {
		t.Fatalf("fresh status: %d %v", code, out)
	}
	if code, _ := do("gitlab/backup", map[string]any{"targets": []string{"all"}}); code != http.StatusConflict {
		t.Fatalf("backup without account: %d", code)
	}
	for name, body := range map[string]map[string]any{
		"http host":   {"host": "http://gitlab.example.org", "token": token},
		"host + path": {"host": gitlab.URL + "/x", "token": token},
		"userinfo":    {"host": "https://a:b@gitlab.example.org", "token": token},
		"short token": {"host": gitlab.URL, "token": "abc"},
		"odd token":   {"host": gitlab.URL, "token": token + "\nX-Evil: 1"},
	} {
		if code, _ := do("gitlab/connect", body); code != http.StatusBadRequest {
			t.Errorf("%s: want 400, got %d", name, code)
		}
	}
	if code, out := do("gitlab/connect", map[string]any{"host": gitlab.URL, "token": "glpat-wrongwrongwrongwrong"}); code != http.StatusBadGateway || !strings.Contains(out["error"].(string), "ungültig") {
		t.Fatalf("wrong token: %d %v", code, out)
	}
	scopes = []string{"read_api"}
	if code, _ := do("gitlab/connect", map[string]any{"host": gitlab.URL, "token": token}); code != http.StatusBadRequest {
		t.Fatalf("token without api scope: %d", code)
	}
	if _, err := os.Stat(filepath.Join(dir, "gitlab.json")); err == nil {
		t.Fatal("rejected token was stored")
	}
	scopes = []string{"api"}

	// The helper is not installed in a test environment unless this runs on the real host.
	_, helperErr := os.Stat(cmGitLabHelperPath)
	code, out := do("gitlab/connect", map[string]any{"host": gitlab.URL, "token": token, "backupNow": true})
	if code != 200 || out["username"] != "tester" {
		t.Fatalf("connect: %d %v", code, out)
	}
	if info, err := os.Stat(filepath.Join(dir, "gitlab.json")); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("gitlab.json: %v %v", err, info)
	}
	code, out = do("gitlab/status", nil)
	raw, _ := json.Marshal(out)
	if code != 200 || out["connected"] != true || out["username"] != "tester" || out["tokenExpires"] != "2027-06-01" || strings.Contains(string(raw), token) {
		t.Fatalf("status after connect: %d %s", code, raw)
	}
	if helperErr != nil {
		t.Log("helper not installed; queue checks skipped")
		return
	}
	if q := queued(); len(q) != 1 || q[0] != `{"action":"backup","targets":["all"]}` {
		t.Fatalf("queue after connect: %v", q)
	}
	for _, bad := range []string{"lxc/1", "../x", "lxc/101;id", "qemu/abc", ""} {
		if code, _ := do("gitlab/backup", map[string]any{"targets": []string{bad}}); code != http.StatusBadRequest {
			t.Errorf("target %q: want 400, got %d", bad, code)
		}
	}
	if code, _ := do("gitlab/backup", map[string]any{"targets": []string{"lxc/101", "host", "config"}}); code != 200 {
		t.Fatalf("backup: %d", code)
	}
	if code, _ := do("gitlab/fetch", map[string]any{"target": "host", "version": ""}); code != http.StatusBadRequest {
		t.Errorf("fetch host: want 400, got %d", code)
	}
	if code, _ := do("gitlab/fetch", map[string]any{"target": "lxc/101", "version": "1; rm"}); code != http.StatusBadRequest {
		t.Errorf("fetch bad version: want 400, got %d", code)
	}
	if code, _ := do("gitlab/fetch", map[string]any{"target": "lxc/101", "version": "20261202-233132"}); code != 200 {
		t.Fatalf("fetch: %d", code)
	}
	if q := queued(); len(q) != 3 {
		t.Fatalf("queue: %v", q)
	}
	if code, _ := do("gitlab/settings", map[string]any{"keep": 0}); code != http.StatusBadRequest {
		t.Errorf("keep 0: %d", code)
	}
	if code, _ := do("gitlab/settings", map[string]any{"keep": 5}); code != 200 || m.gitlabLoad().Keep != 5 {
		t.Fatalf("keep 5: %d", code)
	}
	if code, _ := do("gitlab/disconnect", map[string]any{}); code != 200 || m.gitlabLoad() != nil {
		t.Fatalf("disconnect: %d", code)
	}
}
