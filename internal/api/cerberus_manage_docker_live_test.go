package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

// Live end-to-end check against the real Docker host; creates and removes one container.
func TestCerberusManageDockerLive(t *testing.T) {
	path := os.Getenv("CERBERUS_MANAGE_LIVE")
	if path == "" {
		t.Skip("CERBERUS_MANAGE_LIVE not set")
	}
	m := &cerberusManage{path: path}
	do := func(method, p string, body any) (int, map[string]any) {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		rec := httptest.NewRecorder()
		m.serve(rec, httptest.NewRequest(method, cerberusManagePrefix+p, &buf))
		out := map[string]any{}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	find := func(name string) map[string]any {
		_, ov := do(http.MethodGet, "docker/overview", nil)
		host := ov["hosts"].([]any)[0].(map[string]any)
		if host["error"] != nil {
			t.Fatalf("host error: %v", host["error"])
		}
		list, _ := host["containers"].([]any)
		for _, c := range list {
			cm := c.(map[string]any)
			for _, n := range cm["Names"].([]any) {
				if n == "/"+name {
					return cm
				}
			}
		}
		return nil
	}
	const host, name = "docker", "cerberus-selftest"

	_, ov := do(http.MethodGet, "docker/overview", nil)
	t.Logf("overview: %v", ov["hosts"].([]any)[0].(map[string]any)["info"])
	if find(name) != nil {
		t.Fatalf("%s already exists, refusing to touch it", name)
	}

	base := func() map[string]any {
		return map[string]any{"host": host, "name": name, "image": "nginx:alpine", "start": true}
	}
	for label, mutate := range map[string]func(map[string]any){
		"bad image":       func(b map[string]any) { b["image"] = "nginx alpine; rm -rf /" },
		"bad port":        func(b map[string]any) { b["ports"] = []string{"80:99999"} },
		"bad env":         func(b map[string]any) { b["env"] = []string{"NO EQUALS"} },
		"volume traverse": func(b map[string]any) { b["volumes"] = []string{"/data/../etc:/x"} },
		"bad volume opt":  func(b map[string]any) { b["volumes"] = []string{"vol:/x:exec"} },
		"unknown host":    func(b map[string]any) { b["host"] = "nope" },
		"tiny memory":     func(b map[string]any) { b["memoryMB"] = 1 },
	} {
		b := base()
		mutate(b)
		if code, out := do(http.MethodPost, "docker/create", b); code != http.StatusBadRequest {
			t.Fatalf("%s: got %d (%v)", label, code, out)
		}
	}
	if find(name) != nil {
		t.Fatal("a rejected request created a container")
	}
	t.Log("ok: invalid requests rejected")

	b := base()
	b["ports"] = []string{"18080:80"}
	b["env"] = []string{"CERBERUS_TEST=a b=c"}
	b["volumes"] = []string{"cerberus-selftest-vol:/data"}
	b["memoryMB"] = 64
	b["cpus"] = 0.5
	code, out := do(http.MethodPost, "docker/create", b)
	if code != 200 {
		t.Fatalf("create: %d %v", code, out)
	}
	defer func() {
		if c := find(name); c != nil {
			id := c["Id"].(string)
			_, _ = m.docker(context.Background(), host, http.MethodDelete, "/containers/"+id, map[string][]string{"force": {"1"}}, nil)
		}
		_, _ = m.docker(context.Background(), host, http.MethodDelete, "/volumes/cerberus-selftest-vol", nil, nil)
	}()
	job := out["job"].(string)
	for i := 0; i < 300; i++ {
		time.Sleep(time.Second)
		_, st := do(http.MethodGet, "docker/job?id="+job, nil)
		j := st["job"].(map[string]any)
		if j["state"] == "error" {
			t.Fatalf("create job failed: %v", j["error"])
		}
		if j["state"] == "done" {
			break
		}
	}
	c := find(name)
	if c == nil || c["State"] != "running" {
		t.Fatalf("container not running after create: %v", c)
	}
	id := c["Id"].(string)
	t.Logf("ok: created and running, ports=%v", c["Ports"])

	_, in := do(http.MethodGet, "docker/inspect?host="+host+"&id="+id, nil)
	if in["memoryMB"] != float64(64) || in["cpus"] != 0.5 {
		t.Fatalf("limits not applied on create: %v", in)
	}
	if code, out := do(http.MethodPost, "docker/update", map[string]any{"host": host, "id": id, "memoryMB": 128, "cpus": 1}); code != 200 {
		t.Fatalf("update: %d %v", code, out)
	}
	_, in = do(http.MethodGet, "docker/inspect?host="+host+"&id="+id, nil)
	if in["memoryMB"] != float64(128) || in["cpus"] != float64(1) {
		t.Fatalf("limits not applied on update: %v", in)
	}
	t.Logf("ok: limits changed to %v MB / %v CPU", in["memoryMB"], in["cpus"])

	if code, _ := do(http.MethodPost, "docker/delete", map[string]any{"host": host, "id": id, "confirm": name}); code != http.StatusConflict {
		t.Fatalf("delete of running container must be refused, got %d", code)
	}
	t.Log("ok: delete of running container refused")
	if code, out := do(http.MethodPost, "docker/action", map[string]any{"host": host, "id": id, "action": "restart"}); code != 200 {
		t.Fatalf("restart: %d %v", code, out)
	}
	if code, out := do(http.MethodPost, "docker/action", map[string]any{"host": host, "id": id, "action": "stop"}); code != 200 {
		t.Fatalf("stop: %d %v", code, out)
	}
	if c := find(name); c["State"] == "running" {
		t.Fatal("still running after stop")
	}
	t.Log("ok: restart and stop")
	if code, _ := do(http.MethodPost, "docker/delete", map[string]any{"host": host, "id": id, "confirm": "wrong"}); code != http.StatusBadRequest {
		t.Fatalf("delete with wrong name must be refused, got %d", code)
	}
	if code, out := do(http.MethodPost, "docker/delete", map[string]any{"host": host, "id": id, "confirm": name}); code != 200 {
		t.Fatalf("delete: %d %v", code, out)
	}
	if find(name) != nil {
		t.Fatal("container still present after delete")
	}
	t.Log("ok: delete")

	// A pull that cannot succeed must surface as a job error, not a hang.
	nb := base()
	nb["image"] = "cerberus-selftest/does-not-exist:nope"
	_, out = do(http.MethodPost, "docker/create", nb)
	job = out["job"].(string)
	state := ""
	for i := 0; i < 60 && state != "error" && state != "done"; i++ {
		time.Sleep(time.Second)
		_, st := do(http.MethodGet, "docker/job?id="+job, nil)
		state, _ = st["job"].(map[string]any)["state"].(string)
	}
	if state != "error" {
		t.Fatalf("missing image should fail the job, got %q", state)
	}
	t.Log("ok: missing image reported as error")
}
