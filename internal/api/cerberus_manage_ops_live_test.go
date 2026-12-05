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

	"github.com/gorilla/websocket"
)

// Live check of console, snapshots, backup and restore against the real host.
func TestCerberusManageOpsLive(t *testing.T) {
	path := os.Getenv("CERBERUS_MANAGE_LIVE")
	if path == "" {
		t.Skip("CERBERUS_MANAGE_LIVE not set")
	}
	m := &cerberusManage{path: path}
	srv := httptest.NewServer(http.HandlerFunc(m.serve))
	defer srv.Close()
	do := func(method, p string, body any) (int, map[string]any) {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req, _ := http.NewRequest(method, srv.URL+cerberusManagePrefix+p, &buf)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("%s: %v", p, err)
		}
		defer resp.Body.Close()
		out := map[string]any{}
		_ = json.NewDecoder(resp.Body).Decode(&out)
		return resp.StatusCode, out
	}
	wait := func(label string, code int, out map[string]any) {
		t.Helper()
		if code != 200 {
			t.Fatalf("%s: HTTP %d %v", label, code, out["error"])
		}
		upid, _ := out["upid"].(string)
		for i := 0; upid != "" && i < 300; i++ {
			time.Sleep(time.Second)
			_, st := do("GET", "task?upid="+strings.ReplaceAll(upid, "@", "%40"), nil)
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
	exists := func(vmid float64) bool {
		_, ov := do("GET", "overview", nil)
		for _, g := range ov["guests"].([]any) {
			if g.(map[string]any)["vmid"] == vmid {
				return true
			}
		}
		return false
	}
	const ct, vm = 9990, 9991
	if exists(ct) || exists(vm) {
		t.Fatal("test ids already in use")
	}
	_, im := do("GET", "images?storage=local", nil)
	tpl := ""
	for _, v := range im["templates"].([]any) {
		if id := v.(map[string]any)["volid"].(string); strings.Contains(id, "alpine") {
			tpl = id
		}
	}
	if tpl == "" {
		t.Fatal("alpine template missing")
	}
	c, o := do("POST", "guest/create/lxc", map[string]any{"vmid": ct, "hostname": "cerberus-selftest", "template": tpl, "storage": "local", "diskGiB": 1, "cores": 1, "memory": 128, "password": "selftest-" + time.Now().Format("150405.000"), "start": true})
	wait("create + start container", c, o)
	defer func() {
		for _, g := range []struct {
			kind, name string
			id         int
		}{{"lxc", "cerberus-selftest", ct}, {"qemu", "cerberus-selftest-vm", vm}} {
			if exists(float64(g.id)) {
				if c, o := do("POST", "guest/power", map[string]any{"kind": g.kind, "vmid": g.id, "action": "stop"}); c == 200 {
					wait("cleanup stop", c, o)
				}
				c, o := do("POST", "guest/delete", map[string]any{"kind": g.kind, "vmid": g.id, "confirm": g.name})
				if c == 200 {
					wait("cleanup delete", c, o)
				}
			}
		}
		_, bl := do("GET", "guest/backups?vmid=9990", nil)
		for _, b := range bl["backups"].([]any) {
			do("POST", "guest/backup/delete", map[string]any{"vmid": ct, "volid": b.(map[string]any)["volid"]})
		}
	}()

	// --- console: open, attach, expect the VNC greeting from the guest
	c, o = do("POST", "guest/console/open", map[string]any{"kind": "lxc", "vmid": ct})
	if c != 200 || o["session"] == nil || o["password"] == nil {
		t.Fatalf("console open: %d %v", c, o)
	}
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + cerberusManagePrefix + "guest/console/ws?session=" + o["session"].(string)
	host := strings.TrimPrefix(srv.URL, "http://")
	if _, resp, err := (&websocket.Dialer{}).Dial(wsURL, http.Header{"Origin": {"https://evil.example"}}); err == nil {
		t.Fatal("foreign origin must not attach to a console")
	} else if resp != nil {
		t.Logf("ok: foreign origin refused (%d)", resp.StatusCode)
	}
	// the refused attempt consumed the one-time session; open a fresh one
	_, o = do("POST", "guest/console/open", map[string]any{"kind": "lxc", "vmid": ct})
	wsURL = "ws" + strings.TrimPrefix(srv.URL, "http") + cerberusManagePrefix + "guest/console/ws?session=" + o["session"].(string)
	conn, _, err := (&websocket.Dialer{Subprotocols: []string{"binary"}}).Dial(wsURL, http.Header{"Origin": {"http://" + host}})
	if err != nil {
		t.Fatalf("console websocket: %v", err)
	}
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	_, greeting, err := conn.ReadMessage()
	conn.Close()
	if err != nil || !strings.HasPrefix(string(greeting), "RFB ") {
		t.Fatalf("no VNC greeting: %q %v", greeting, err)
	}
	t.Logf("ok: console attached, guest says %q", strings.TrimSpace(string(greeting)))
	if _, resp, err := (&websocket.Dialer{}).Dial(wsURL, http.Header{"Origin": {"http://" + host}}); err == nil {
		t.Fatal("a console session must be usable only once")
	} else if resp != nil {
		t.Logf("ok: session reuse refused (%d)", resp.StatusCode)
	}

	// --- snapshots: not available for a container on this storage
	_, sn := do("GET", "guest/snapshots?kind=lxc&vmid=9990", nil)
	t.Logf("container snapshot support on this storage: %v", sn["supported"])

	// --- backup, then change the guest, then restore and check the change is gone
	c, o = do("POST", "guest/backup/create", map[string]any{"vmid": ct, "storage": "local", "mode": "snapshot"})
	wait("backup container", c, o)
	_, bl := do("GET", "guest/backups?vmid=9990", nil)
	list := bl["backups"].([]any)
	if len(list) != 1 {
		t.Fatalf("expected 1 backup, got %d", len(list))
	}
	volid := list[0].(map[string]any)["volid"].(string)
	t.Logf("ok: backup listed: %s (%.1f MB)", volid, list[0].(map[string]any)["size"].(float64)/1e6)
	c, o = do("POST", "guest/config", map[string]any{"kind": "lxc", "vmid": ct, "cores": 2, "memory": 256})
	wait("change to 2 cores / 256 MB", c, o)
	if c, _ := do("POST", "guest/backup/restore", map[string]any{"kind": "lxc", "vmid": ct, "volid": volid, "confirm": "cerberus-selftest"}); c != http.StatusConflict {
		t.Fatalf("restore over a running guest must be refused, got %d", c)
	}
	if c, _ := do("POST", "guest/backup/restore", map[string]any{"kind": "lxc", "vmid": 100, "volid": volid, "confirm": "docker"}); c != http.StatusBadRequest {
		t.Fatalf("restoring another guest's backup must be refused, got %d", c)
	}
	t.Log("ok: restore refused while running and for a foreign guest")
	c, o = do("POST", "guest/power", map[string]any{"kind": "lxc", "vmid": ct, "action": "stop"})
	wait("stop", c, o)
	c, o = do("POST", "guest/backup/restore", map[string]any{"kind": "lxc", "vmid": ct, "volid": volid, "confirm": "cerberus-selftest"})
	wait("restore", c, o)
	_, ov := do("GET", "overview", nil)
	for _, g := range ov["guests"].([]any) {
		gm := g.(map[string]any)
		if gm["vmid"] == float64(ct) {
			if gm["maxcpu"] != float64(1) || gm["maxmem"] != float64(128<<20) {
				t.Fatalf("restore did not bring back the old state: cpu=%v mem=%v", gm["maxcpu"], gm["maxmem"])
			}
			t.Logf("ok: restored state is back (cpu=%v, mem=%v MB)", gm["maxcpu"], gm["maxmem"].(float64)/(1<<20))
		}
	}
	c, o = do("POST", "guest/backup/delete", map[string]any{"vmid": ct, "volid": volid})
	wait("delete backup", c, o)

	// --- VM: snapshots (disk is qcow2 now), create / list / rollback / delete
	c, o = do("POST", "guest/create/qemu", map[string]any{"vmid": vm, "name": "cerberus-selftest-vm", "storage": "local", "diskGiB": 1, "cores": 1, "memory": 256})
	wait("create VM", c, o)
	_, sn = do("GET", "guest/snapshots?kind=qemu&vmid=9991", nil)
	if sn["supported"] != true {
		t.Fatalf("VM snapshots should be supported: %v", sn)
	}
	c, o = do("POST", "guest/snapshot/create", map[string]any{"kind": "qemu", "vmid": vm, "name": "vor-test", "description": "Selbsttest"})
	wait("snapshot create", c, o)
	c, o = do("POST", "guest/config", map[string]any{"kind": "qemu", "vmid": vm, "cores": 2, "memory": 512})
	wait("change VM", c, o)
	_, sn = do("GET", "guest/snapshots?kind=qemu&vmid=9991", nil)
	names := []string{}
	for _, s := range sn["snapshots"].([]any) {
		names = append(names, s.(map[string]any)["name"].(string))
	}
	t.Logf("ok: snapshots listed: %v", names)
	c, o = do("POST", "guest/snapshot/rollback", map[string]any{"kind": "qemu", "vmid": vm, "name": "vor-test"})
	wait("snapshot rollback", c, o)
	// Proxmox refreshes its overview every few seconds; wait for the rolled-back value.
	cores := any(nil)
	for i := 0; i < 30 && cores != float64(1); i++ {
		time.Sleep(time.Second)
		_, ov = do("GET", "overview", nil)
		for _, g := range ov["guests"].([]any) {
			if gm := g.(map[string]any); gm["vmid"] == float64(vm) {
				cores = gm["maxcpu"]
			}
		}
	}
	if cores != float64(1) {
		t.Fatalf("rollback did not restore cores: %v", cores)
	}
	t.Log("ok: rollback brought the old configuration back")
	c, o = do("POST", "guest/snapshot/delete", map[string]any{"kind": "qemu", "vmid": vm, "name": "vor-test"})
	wait("snapshot delete", c, o)

	// --- host
	c, hi := do("GET", "host/info", nil)
	if c != 200 || hi["status"] == nil || hi["network"] == nil || hi["tasks"] == nil {
		t.Fatalf("host info incomplete: %d", c)
	}
	if c, _ := do("POST", "host/power", map[string]any{"action": "reboot", "confirm": "falsch"}); c != http.StatusBadRequest {
		t.Fatalf("host reboot without the right name must be refused, got %d", c)
	}
	if c, _ := do("POST", "host/power", map[string]any{"action": "format", "confirm": "wrong-host"}); c != http.StatusBadRequest {
		t.Fatalf("unknown host action must be refused, got %d", c)
	}
	t.Log("ok: host info complete; power needs the server name")
}
