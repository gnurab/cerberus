package api

// Cerberus Docker management: list, create, start/stop, limit and delete
// containers on Docker hosts listed in manage.json. Each host is reached over
// its TLS-protected Engine API with a client certificate; the API is bound to
// the internal guest network only.

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rs/zerolog/log"
)

type cmDockerHost struct {
	Name     string `json:"name"`
	Host     string `json:"host"`
	CAFile   string `json:"caFile"`
	CertFile string `json:"certFile"`
	KeyFile  string `json:"keyFile"`
}

type cmJob struct {
	State   string    `json:"state"` // running | done | error
	Step    string    `json:"step"`
	Error   string    `json:"error,omitempty"`
	Updated time.Time `json:"-"`
}

var (
	cmDockerNameRe  = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$`)
	cmDockerImageRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,254}$`)
	cmDockerIDRe    = regexp.MustCompile(`^[a-f0-9]{12,64}$`)
	cmEnvKeyRe      = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,127}$`)
	cmPortRe        = regexp.MustCompile(`^([0-9]{1,5}):([0-9]{1,5})(/(tcp|udp))?$`)
	cmVolumeNameRe  = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$`)
	cmPathRe        = regexp.MustCompile(`^/[A-Za-z0-9._/@+-]{0,254}$`)
	cmJobIDRe       = regexp.MustCompile(`^[a-f0-9]{24}$`)

	cmDockerClients sync.Map // host name -> *http.Client
	cmJobsMu        sync.Mutex
	cmJobs          = map[string]*cmJob{}
)

func (m *cerberusManage) dockerHost(name string) (*cmDockerHost, *http.Client, error) {
	for i := range m.cfg.Docker {
		h := &m.cfg.Docker[i]
		if h.Name != name {
			continue
		}
		if c, ok := cmDockerClients.Load(name); ok {
			return h, c.(*http.Client), nil
		}
		pem, err := os.ReadFile(h.CAFile)
		pool := x509.NewCertPool()
		if err != nil || !pool.AppendCertsFromPEM(pem) {
			return nil, nil, errors.New("Docker-CA-Zertifikat konnte nicht gelesen werden")
		}
		cert, err := tls.LoadX509KeyPair(h.CertFile, h.KeyFile)
		if err != nil {
			return nil, nil, errors.New("Docker-Client-Zertifikat konnte nicht gelesen werden")
		}
		client := &http.Client{Transport: &http.Transport{
			TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: pool, Certificates: []tls.Certificate{cert}},
			Proxy:           nil,
			MaxIdleConns:    4,
			IdleConnTimeout: 60 * time.Second,
		}}
		cmDockerClients.Store(name, client)
		return h, client, nil
	}
	return nil, nil, errors.New("Unbekannter Docker-Host")
}

// docker performs one Engine API call. A nil out discards the body.
func (m *cerberusManage) docker(ctx context.Context, host, method, path string, query url.Values, body any) ([]byte, error) {
	h, client, err := m.dockerHost(host)
	if err != nil {
		return nil, err
	}
	target := strings.TrimRight(h.Host, "/") + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	var reader io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, target, reader)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("Docker-Host nicht erreichbar: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if resp.StatusCode >= 400 {
		var e struct {
			Message string `json:"message"`
		}
		_ = json.Unmarshal(raw, &e)
		if e.Message == "" {
			e.Message = resp.Status
		}
		return nil, fmt.Errorf("Docker: %s", e.Message)
	}
	return raw, nil
}

func (m *cerberusManage) serveDocker(w http.ResponseWriter, req *http.Request, route string) {
	switch route {
	case "docker/overview":
		m.dockerOverview(w, req)
	case "docker/inspect":
		m.dockerInspect(w, req)
	case "docker/job":
		m.dockerJob(w, req)
	case "docker/action":
		m.dockerAction(w, req)
	case "docker/update":
		m.dockerUpdate(w, req)
	case "docker/delete":
		m.dockerDelete(w, req)
	case "docker/create":
		m.dockerCreate(w, req)
	default:
		cmFail(w, http.StatusNotFound, "Unbekannter Endpunkt")
	}
}

func cmAudit(action string, err error, fields map[string]any) {
	ev := log.Info()
	if err != nil {
		ev = log.Warn().Err(err)
	}
	ev.Str("component", "cerberus_manage").Str("action", action).Fields(fields).Msg("docker management action")
}

func (m *cerberusManage) dockerOverview(w http.ResponseWriter, req *http.Request) {
	type hostOut struct {
		Name       string          `json:"name"`
		Error      string          `json:"error,omitempty"`
		Info       json.RawMessage `json:"info,omitempty"`
		Containers json.RawMessage `json:"containers,omitempty"`
	}
	out := make([]hostOut, 0, len(m.cfg.Docker))
	for _, h := range m.cfg.Docker {
		entry := hostOut{Name: h.Name}
		info, err := m.docker(req.Context(), h.Name, http.MethodGet, "/info", nil, nil)
		if err != nil {
			entry.Error = err.Error()
			out = append(out, entry)
			continue
		}
		// Only pass on the handful of fields the page shows.
		var full map[string]json.RawMessage
		_ = json.Unmarshal(info, &full)
		slim := map[string]json.RawMessage{}
		for _, k := range []string{"NCPU", "MemTotal", "ServerVersion", "Containers", "ContainersRunning", "Images"} {
			if v, ok := full[k]; ok {
				slim[k] = v
			}
		}
		entry.Info, _ = json.Marshal(slim)
		if list, err := m.docker(req.Context(), h.Name, http.MethodGet, "/containers/json", url.Values{"all": {"1"}}, nil); err == nil {
			entry.Containers = list
		} else {
			entry.Error = err.Error()
		}
		out = append(out, entry)
	}
	cmJSON(w, http.StatusOK, map[string]any{"hosts": out})
}

type cmDockerInspect struct {
	Name  string `json:"Name"`
	State struct {
		Running bool `json:"Running"`
	} `json:"State"`
	HostConfig struct {
		Memory   int64 `json:"Memory"`
		NanoCpus int64 `json:"NanoCpus"`
	} `json:"HostConfig"`
}

func (m *cerberusManage) inspect(ctx context.Context, host, id string) (*cmDockerInspect, error) {
	raw, err := m.docker(ctx, host, http.MethodGet, "/containers/"+id+"/json", nil, nil)
	if err != nil {
		return nil, err
	}
	var in cmDockerInspect
	if err := json.Unmarshal(raw, &in); err != nil {
		return nil, errors.New("Unerwartete Antwort vom Docker-Host")
	}
	in.Name = strings.TrimPrefix(in.Name, "/")
	return &in, nil
}

func (m *cerberusManage) dockerInspect(w http.ResponseWriter, req *http.Request) {
	host, id := req.URL.Query().Get("host"), req.URL.Query().Get("id")
	if !cmDockerIDRe.MatchString(id) {
		cmFail(w, http.StatusBadRequest, "Ungültige Container-ID")
		return
	}
	in, err := m.inspect(req.Context(), host, id)
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{
		"name":     in.Name,
		"running":  in.State.Running,
		"memoryMB": in.HostConfig.Memory >> 20,
		"cpus":     float64(in.HostConfig.NanoCpus) / 1e9,
	})
}

func (m *cerberusManage) dockerAction(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Host   string `json:"host"`
		ID     string `json:"id"`
		Action string `json:"action"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	switch in.Action {
	case "start", "stop", "restart":
	default:
		cmFail(w, http.StatusBadRequest, "Ungültige Aktion")
		return
	}
	if !cmDockerIDRe.MatchString(in.ID) {
		cmFail(w, http.StatusBadRequest, "Ungültige Container-ID")
		return
	}
	_, err := m.docker(req.Context(), in.Host, http.MethodPost, "/containers/"+in.ID+"/"+in.Action, nil, nil)
	cmAudit("docker:"+in.Action, err, map[string]any{"host": in.Host, "id": in.ID})
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// cmLimits turns the form values into Engine API resource fields.
// Zero means "no limit" on create and "leave unchanged" on update.
func cmLimits(memoryMB int, cpus float64) (map[string]any, error) {
	out := map[string]any{}
	if memoryMB != 0 {
		if memoryMB < 16 || memoryMB > 4194304 {
			return nil, errors.New("Arbeitsspeicher muss mindestens 16 MB betragen")
		}
		out["Memory"] = int64(memoryMB) << 20
		out["MemorySwap"] = int64(memoryMB) << 20
	}
	if cpus != 0 {
		if cpus < 0.1 || cpus > 512 {
			return nil, errors.New("CPU-Anteil muss mindestens 0.1 betragen")
		}
		out["NanoCpus"] = int64(cpus * 1e9)
	}
	return out, nil
}

func (m *cerberusManage) dockerUpdate(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Host     string  `json:"host"`
		ID       string  `json:"id"`
		MemoryMB int     `json:"memoryMB"`
		CPUs     float64 `json:"cpus"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmDockerIDRe.MatchString(in.ID) {
		cmFail(w, http.StatusBadRequest, "Ungültige Container-ID")
		return
	}
	limits, err := cmLimits(in.MemoryMB, in.CPUs)
	if err != nil {
		cmFail(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(limits) == 0 {
		cmFail(w, http.StatusBadRequest, "Keine Änderung angegeben")
		return
	}
	_, err = m.docker(req.Context(), in.Host, http.MethodPost, "/containers/"+in.ID+"/update", nil, limits)
	cmAudit("docker:update", err, map[string]any{"host": in.Host, "id": in.ID, "memoryMB": in.MemoryMB, "cpus": in.CPUs})
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (m *cerberusManage) dockerDelete(w http.ResponseWriter, req *http.Request) {
	var in struct {
		Host    string `json:"host"`
		ID      string `json:"id"`
		Confirm string `json:"confirm"`
	}
	if !cmDecode(w, req, &in) {
		return
	}
	if !cmDockerIDRe.MatchString(in.ID) {
		cmFail(w, http.StatusBadRequest, "Ungültige Container-ID")
		return
	}
	cur, err := m.inspect(req.Context(), in.Host, in.ID)
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	if strings.TrimSpace(in.Confirm) != cur.Name {
		cmFail(w, http.StatusBadRequest, "Der eingegebene Name stimmt nicht überein")
		return
	}
	if cur.State.Running {
		cmFail(w, http.StatusConflict, "Der Container muss vor dem Löschen gestoppt sein")
		return
	}
	_, err = m.docker(req.Context(), in.Host, http.MethodDelete, "/containers/"+in.ID, nil, nil)
	cmAudit("docker:delete", err, map[string]any{"host": in.Host, "id": in.ID, "name": cur.Name})
	if err != nil {
		cmFail(w, http.StatusBadGateway, err.Error())
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type cmDockerCreate struct {
	Host     string   `json:"host"`
	Name     string   `json:"name"`
	Image    string   `json:"image"`
	Ports    []string `json:"ports"`   // "8080:80" or "53:53/udp"
	Env      []string `json:"env"`     // "KEY=value"
	Volumes  []string `json:"volumes"` // "name:/path" or "/host/path:/path", optional ":ro"
	Restart  string   `json:"restart"`
	MemoryMB int      `json:"memoryMB"`
	CPUs     float64  `json:"cpus"`
	Start    bool     `json:"start"`
}

// spec validates the request and builds the Engine API create body.
func (in *cmDockerCreate) spec() (map[string]any, error) {
	if !cmDockerNameRe.MatchString(in.Name) {
		return nil, errors.New("Ungültiger Name (Buchstaben, Ziffern, Punkt, Binde- und Unterstrich)")
	}
	if !cmDockerImageRe.MatchString(in.Image) || strings.Contains(in.Image, "..") {
		return nil, errors.New("Ungültiges Image, z. B. nginx:alpine")
	}
	switch in.Restart {
	case "":
		in.Restart = "unless-stopped"
	case "no", "always", "unless-stopped", "on-failure":
	default:
		return nil, errors.New("Ungültige Neustart-Regel")
	}
	if len(in.Ports) > 50 || len(in.Env) > 200 || len(in.Volumes) > 50 {
		return nil, errors.New("Zu viele Einträge")
	}
	exposed := map[string]any{}
	bindings := map[string]any{}
	for _, p := range in.Ports {
		match := cmPortRe.FindStringSubmatch(strings.TrimSpace(p))
		if match == nil {
			return nil, fmt.Errorf("Ungültiger Port %q – erwartet z. B. 8080:80", p)
		}
		hostPort, _ := strconv.Atoi(match[1])
		ctrPort, _ := strconv.Atoi(match[2])
		if hostPort < 1 || hostPort > 65535 || ctrPort < 1 || ctrPort > 65535 {
			return nil, fmt.Errorf("Port außerhalb des gültigen Bereichs: %q", p)
		}
		proto := match[4]
		if proto == "" {
			proto = "tcp"
		}
		key := strconv.Itoa(ctrPort) + "/" + proto
		exposed[key] = map[string]any{}
		bindings[key] = []map[string]string{{"HostPort": strconv.Itoa(hostPort)}}
	}
	env := make([]string, 0, len(in.Env))
	for _, e := range in.Env {
		key, value, ok := strings.Cut(e, "=")
		if !ok || !cmEnvKeyRe.MatchString(key) || len(value) > 8192 || strings.ContainsAny(value, "\x00\r\n") {
			return nil, fmt.Errorf("Ungültige Umgebungsvariable %q – erwartet NAME=Wert", key)
		}
		env = append(env, key+"="+value)
	}
	binds := make([]string, 0, len(in.Volumes))
	for _, v := range in.Volumes {
		parts := strings.Split(strings.TrimSpace(v), ":")
		if len(parts) < 2 || len(parts) > 3 || (len(parts) == 3 && parts[2] != "ro" && parts[2] != "rw") {
			return nil, fmt.Errorf("Ungültiges Volume %q – erwartet name:/pfad", v)
		}
		source, target := parts[0], parts[1]
		sourceOK := cmVolumeNameRe.MatchString(source) || (cmPathRe.MatchString(source) && !strings.Contains(source, ".."))
		if !sourceOK || !cmPathRe.MatchString(target) || strings.Contains(target, "..") {
			return nil, fmt.Errorf("Ungültiges Volume %q – erwartet name:/pfad", v)
		}
		binds = append(binds, strings.Join(parts, ":"))
	}
	hostConfig, err := cmLimits(in.MemoryMB, in.CPUs)
	if err != nil {
		return nil, err
	}
	hostConfig["PortBindings"] = bindings
	hostConfig["RestartPolicy"] = map[string]any{"Name": in.Restart}
	hostConfig["Binds"] = binds
	return map[string]any{"Image": in.Image, "Env": env, "ExposedPorts": exposed, "HostConfig": hostConfig}, nil
}

func cmSetJob(id string, mutate func(*cmJob)) {
	cmJobsMu.Lock()
	defer cmJobsMu.Unlock()
	job, ok := cmJobs[id]
	if !ok {
		job = &cmJob{State: "running"}
		cmJobs[id] = job
	}
	mutate(job)
	job.Updated = time.Now()
	for key, other := range cmJobs {
		if time.Since(other.Updated) > time.Hour {
			delete(cmJobs, key)
		}
	}
}

func (m *cerberusManage) dockerJob(w http.ResponseWriter, req *http.Request) {
	id := req.URL.Query().Get("id")
	if !cmJobIDRe.MatchString(id) {
		cmFail(w, http.StatusBadRequest, "Ungültige Job-ID")
		return
	}
	cmJobsMu.Lock()
	job, ok := cmJobs[id]
	var copyJob cmJob
	if ok {
		copyJob = *job
	}
	cmJobsMu.Unlock()
	if !ok {
		cmFail(w, http.StatusNotFound, "Job nicht gefunden")
		return
	}
	cmJSON(w, http.StatusOK, map[string]any{"job": copyJob})
}

// dockerCreate validates, then pulls the image and creates the container in
// the background: a pull can outlast the proxy's response timeout.
func (m *cerberusManage) dockerCreate(w http.ResponseWriter, req *http.Request) {
	var in cmDockerCreate
	if !cmDecode(w, req, &in) {
		return
	}
	spec, err := in.spec()
	if err != nil {
		cmFail(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, _, err := m.dockerHost(in.Host); err != nil {
		cmFail(w, http.StatusBadRequest, err.Error())
		return
	}
	buf := make([]byte, 12)
	_, _ = rand.Read(buf)
	jobID := hex.EncodeToString(buf)
	cmSetJob(jobID, func(j *cmJob) { j.Step = "Image wird geladen" })

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
		defer cancel()
		err := m.dockerCreateRun(ctx, jobID, &in, spec)
		cmAudit("docker:create", err, map[string]any{"host": in.Host, "name": in.Name, "image": in.Image})
		cmSetJob(jobID, func(j *cmJob) {
			if err != nil {
				j.State, j.Error = "error", err.Error()
				return
			}
			j.State, j.Step = "done", "Fertig"
		})
	}()
	cmJSON(w, http.StatusOK, map[string]any{"ok": true, "job": jobID})
}

func (m *cerberusManage) dockerCreateRun(ctx context.Context, jobID string, in *cmDockerCreate, spec map[string]any) error {
	if err := m.dockerPull(ctx, jobID, in.Host, in.Image); err != nil {
		return err
	}
	cmSetJob(jobID, func(j *cmJob) { j.Step = "Container wird erstellt" })
	raw, err := m.docker(ctx, in.Host, http.MethodPost, "/containers/create", url.Values{"name": {in.Name}}, spec)
	if err != nil {
		return err
	}
	var created struct {
		ID string `json:"Id"`
	}
	_ = json.Unmarshal(raw, &created)
	if !in.Start {
		return nil
	}
	cmSetJob(jobID, func(j *cmJob) { j.Step = "Container wird gestartet" })
	if _, err := m.docker(ctx, in.Host, http.MethodPost, "/containers/"+created.ID+"/start", nil, nil); err != nil {
		return fmt.Errorf("Container wurde erstellt, startet aber nicht: %w", err)
	}
	return nil
}

func (m *cerberusManage) dockerPull(ctx context.Context, jobID, host, image string) error {
	h, client, err := m.dockerHost(host)
	if err != nil {
		return err
	}
	query := url.Values{"fromImage": {image}}
	if !strings.Contains(image, "@") {
		lastSlash := strings.LastIndex(image, "/")
		if colon := strings.LastIndex(image, ":"); colon > lastSlash {
			query.Set("fromImage", image[:colon])
			query.Set("tag", image[colon+1:])
		} else {
			query.Set("tag", "latest")
		}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(h.Host, "/")+"/images/create?"+query.Encode(), nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("Docker-Host nicht erreichbar: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		var e struct {
			Message string `json:"message"`
		}
		_ = json.Unmarshal(raw, &e)
		return fmt.Errorf("Image konnte nicht geladen werden: %s", strings.TrimSpace(e.Message))
	}
	dec := json.NewDecoder(resp.Body)
	for {
		var line struct {
			Status string `json:"status"`
			Error  string `json:"error"`
		}
		if err := dec.Decode(&line); err != nil {
			if errors.Is(err, io.EOF) {
				return nil
			}
			return fmt.Errorf("Image-Download abgebrochen: %w", err)
		}
		if line.Error != "" {
			return fmt.Errorf("Image konnte nicht geladen werden: %s", line.Error)
		}
		if line.Status != "" {
			status := line.Status
			cmSetJob(jobID, func(j *cmJob) { j.Step = "Image wird geladen: " + status })
		}
	}
}
