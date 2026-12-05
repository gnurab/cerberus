package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// Live end-to-end check against the real Proxmox host. Runs only when
// CERBERUS_MANAGE_LIVE points at manage.json; creates and removes one container.
func TestCerberusManageLive(t *testing.T) {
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
		req := httptest.NewRequest(method, cerberusManagePrefix+p, &buf)
		rec := httptest.NewRecorder()
		m.serve(rec, req)
		out := map[string]any{}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}
	wait := func(label string, code int, out map[string]any) {
		t.Helper()
		if code != http.StatusOK {
			t.Fatalf("%s: HTTP %d %v", label, code, out["error"])
		}
		upid, _ := out["upid"].(string)
		for i := 0; upid != "" && i < 200; i++ {
			time.Sleep(time.Second)
			_, st := do(http.MethodGet, "task?upid="+strings.ReplaceAll(upid, "@", "%40"), nil)
			task, _ := st["task"].(map[string]any)
			if task["status"] == "stopped" {
				if task["exitstatus"] != "OK" {
					t.Fatalf("%s: task ended with %v", label, task["exitstatus"])
				}
				break
			}
		}
		t.Logf("ok: %s", label)
	}
	guest := func(vmid float64) map[string]any {
		_, ov := do(http.MethodGet, "overview", nil)
		for _, g := range ov["guests"].([]any) {
			if gm := g.(map[string]any); gm["vmid"] == vmid {
				return gm
			}
		}
		return nil
	}

	code, ov := do(http.MethodGet, "overview", nil)
	if code != 200 {
		t.Fatalf("overview: %d %v", code, ov)
	}
	t.Logf("overview: node=%v guests=%d bridges=%v nextId=%v", ov["node"], len(ov["guests"].([]any)), ov["bridges"], ov["nextId"])

	// Rejections that must never reach Proxmox as accepted work.
	for name, tc := range map[string]struct {
		p    string
		body any
		want int
	}{
		"bad action":     {"guest/power", map[string]any{"kind": "lxc", "vmid": 100, "action": "destroy"}, 400},
		"bad kind":       {"guest/power", map[string]any{"kind": "../x", "vmid": 100, "action": "start"}, 400},
		"http iso":       {"iso/download", map[string]any{"storage": "local", "url": "http://example.com/a.iso", "filename": "a.iso"}, 400},
		"template inj":   {"guest/create/lxc", map[string]any{"vmid": 990, "hostname": "x", "template": "local:vztmpl/a,b", "storage": "local", "diskGiB": 1, "cores": 1, "memory": 128, "password": "longenough1"}, 400},
		"short password": {"guest/create/lxc", map[string]any{"vmid": 990, "hostname": "x", "template": "local:vztmpl/a.tar.zst", "storage": "local", "diskGiB": 1, "cores": 1, "memory": 128, "password": "abc"}, 400},
	} {
		if code, out := do(http.MethodPost, tc.p, tc.body); code != tc.want {
			t.Fatalf("%s: got %d want %d (%v)", name, code, tc.want, out)
		}
	}
	if code, _ := do(http.MethodGet, "guest/delete", nil); code != http.StatusMethodNotAllowed {
		t.Fatalf("GET delete: %d", code)
	}
	t.Log("ok: invalid requests rejected")

	// Find a small Alpine template and make sure it is on the storage.
	_, ap := do(http.MethodGet, "aplinfo", nil)
	tpl := ""
	for _, a := range ap["available"].([]any) {
		n, _ := a.(map[string]any)["template"].(string)
		if strings.Contains(n, "arm64") {
			t.Fatalf("foreign-architecture template offered: %s", n)
		}
		if strings.HasPrefix(n, "alpine-") && n > tpl {
			tpl = n
		}
	}
	if tpl == "" {
		t.Fatal("no alpine template offered")
	}
	_, im := do(http.MethodGet, "images?storage=local", nil)
	have := false
	for _, v := range im["templates"].([]any) {
		if strings.HasSuffix(v.(map[string]any)["volid"].(string), "/"+tpl) {
			have = true
		}
	}
	if !have {
		c, o := do(http.MethodPost, "templates/download", map[string]any{"storage": "local", "template": tpl})
		wait("template download "+tpl, c, o)
	}

	const id = 9990
	if guest(id) != nil {
		t.Fatalf("vmid %d already exists, refusing to touch it", id)
	}
	c, o := do(http.MethodPost, "guest/create/lxc", map[string]any{
		"vmid": id, "hostname": "cerberus-selftest", "template": "local:vztmpl/" + tpl, "storage": "local",
		"diskGiB": 1, "cores": 1, "memory": 128, "swap": 0, "password": "selftest-" + time.Now().Format("150405.000"), "nesting": true, "start": false,
	})
	wait("create container", c, o)
	defer func() {
		// Best-effort cleanup if anything below fails.
		if g := guest(id); g != nil {
			c, o := do(http.MethodPost, "guest/power", map[string]any{"kind": "lxc", "vmid": id, "action": "stop"})
			if c == 200 {
				wait("cleanup stop", c, o)
			}
			do(http.MethodPost, "guest/delete", map[string]any{"kind": "lxc", "vmid": id, "confirm": "cerberus-selftest"})
		}
	}()

	c, o = do(http.MethodPost, "guest/config", map[string]any{"kind": "lxc", "vmid": id, "cores": 2, "memory": 256})
	wait("set 2 cores / 256 MB", c, o)
	c, o = do(http.MethodPost, "guest/resize", map[string]any{"kind": "lxc", "vmid": id, "addGiB": 1})
	wait("grow disk by 1 GB", c, o)
	g := guest(id)
	if g["maxcpu"] != float64(2) || g["maxmem"] != float64(256<<20) || g["maxdisk"].(float64) < float64(2<<30)*0.9 {
		t.Fatalf("config not applied: cpu=%v mem=%v disk=%v", g["maxcpu"], g["maxmem"], g["maxdisk"])
	}
	t.Logf("ok: applied cpu=%v mem=%vMB disk=%.1fGB", g["maxcpu"], g["maxmem"].(float64)/(1<<20), g["maxdisk"].(float64)/(1<<30))

	c, o = do(http.MethodPost, "guest/power", map[string]any{"kind": "lxc", "vmid": id, "action": "start"})
	wait("start", c, o)
	// The cluster overview is refreshed by Proxmox every few seconds.
	for i := 0; i < 30 && guest(id)["status"] != "running"; i++ {
		time.Sleep(time.Second)
	}
	if g := guest(id); g["status"] != "running" {
		t.Fatalf("not running: %v", g["status"])
	}
	if c, o := do(http.MethodPost, "guest/delete", map[string]any{"kind": "lxc", "vmid": id, "confirm": "cerberus-selftest"}); c != http.StatusConflict {
		t.Fatalf("delete of running guest must be refused, got %d %v", c, o)
	}
	t.Log("ok: delete of running guest refused")
	c, o = do(http.MethodPost, "guest/power", map[string]any{"kind": "lxc", "vmid": id, "action": "stop"})
	wait("stop", c, o)
	if c, o := do(http.MethodPost, "guest/delete", map[string]any{"kind": "lxc", "vmid": id, "confirm": "wrong-name"}); c != http.StatusBadRequest {
		t.Fatalf("delete with wrong name must be refused, got %d %v", c, o)
	}
	t.Log("ok: delete with wrong name refused")
	c, o = do(http.MethodPost, "guest/delete", map[string]any{"kind": "lxc", "vmid": id, "confirm": "cerberus-selftest"})
	wait("delete", c, o)
	if guest(id) != nil {
		t.Fatal("container still present after delete")
	}

	// VM path: create an empty VM, check, delete.
	const vm = 9991
	if guest(vm) != nil {
		t.Fatalf("vmid %d already exists", vm)
	}
	c, o = do(http.MethodPost, "guest/create/qemu", map[string]any{"vmid": vm, "name": "cerberus-selftest-vm", "storage": "local", "diskGiB": 1, "cores": 1, "memory": 256})
	wait("create VM", c, o)
	c, o = do(http.MethodPost, "guest/resize", map[string]any{"kind": "qemu", "vmid": vm, "addGiB": 1})
	wait("grow VM disk", c, o)
	c, o = do(http.MethodPost, "guest/delete", map[string]any{"kind": "qemu", "vmid": vm, "confirm": "cerberus-selftest-vm"})
	wait("delete VM", c, o)
	if guest(vm) != nil {
		t.Fatal("VM still present after delete")
	}
}
