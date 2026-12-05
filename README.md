<p align="center">
  <img src="assets/banner.svg" alt="Cerberus – self-hosted monitoring and management for Proxmox" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-e11d48?style=flat-square&labelColor=0f0f0f"></a>
  <img alt="Version 6.10.0" src="https://img.shields.io/badge/Version-6.10.0-e11d48?style=flat-square&labelColor=0f0f0f">
  <img alt="Proxmox VE 8 and 9" src="https://img.shields.io/badge/Proxmox_VE-8_%7C_9-e57000?style=flat-square&labelColor=0f0f0f&logo=proxmox&logoColor=white">
  <img alt="Debian 12 and 13" src="https://img.shields.io/badge/Debian-12_%7C_13-a81d33?style=flat-square&labelColor=0f0f0f&logo=debian&logoColor=white">
  <img alt="Go 1.26" src="https://img.shields.io/badge/Go-1.26-00add8?style=flat-square&labelColor=0f0f0f&logo=go&logoColor=white">
  <img alt="SolidJS" src="https://img.shields.io/badge/SolidJS-TypeScript-2c4f7c?style=flat-square&labelColor=0f0f0f&logo=solid&logoColor=white">
  <img alt="Languages: English and German" src="https://img.shields.io/badge/Language-EN_%7C_DE-78716c?style=flat-square&labelColor=0f0f0f">
</p>

<p align="center">
  <a href="#-installation">Installation</a> ·
  <a href="#%EF%B8%8F-configuration">Configuration</a> ·
  <a href="#-management-managejson">Management</a> ·
  <a href="#-updating-and-removing">Updating</a> ·
  <a href="#-troubleshooting">Troubleshooting</a> ·
  <a href="#-development">Development</a> ·
  <a href="README.de.md">Deutsch</a>
</p>

---

**Cerberus** is a self-hosted web panel for a Proxmox server. It monitors Proxmox VE,
Proxmox Backup Server, Mail Gateway, Docker, Kubernetes, TrueNAS and standalone
machines – and adds a management page where you create, start, reconfigure and delete
guests, control Docker containers and look after SSH keys.

```bash
curl -fsSL https://raw.githubusercontent.com/gnurab/cerberus/main/install.sh | bash
```

One command on a Proxmox host: it builds Cerberus, connects the host, and prints the
address and the setup token. About three minutes.

## ✨ What Cerberus does

<table>
<tr>
<td width="50%" valign="top">

### 📊 Monitor

- Proxmox VE: nodes, guests, storage, backups, Ceph, replication
- Proxmox Backup Server and Mail Gateway
- Docker, Kubernetes, TrueNAS, vSphere
- standalone machines through the agent
- availability checks for websites and services
- alerts by e-mail, webhook, ntfy, Gotify and more

</td>
<td width="50%" valign="top">

### 🛠️ Manage

- create, start, stop, change and delete guests (LXC and VM); grow a disk
- download templates and ISOs, console in the browser
- back up, restore, snapshot and roll back a guest
- Docker: start, stop, create, update and remove containers on registered hosts
- look after the SSH keys of the host and all containers
- websites (nginx, certificates, response time) and databases at a glance
- restart or shut down the host itself

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🗺️ One overview

A start page for the whole server: a live diagram of what runs where, load and memory
of the host, every guest, Docker container, website, database and SSH key – each with
its own tab.

</td>
<td width="50%" valign="top">

### 🧩 Simple to set up

One installer, no Docker and no packages to add by hand. On a Proxmox host it creates
the API tokens itself. `cerberus update` brings a new version.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🌍 Bilingual

English and German, switchable in the top bar. Technical terms and proper nouns stay
untranslated. Status per area: [TRANSLATION.md](TRANSLATION.md).

</td>
<td width="50%" valign="top">

### 🔒 Restrained

The service runs without root privileges. Management uses its own, separate Proxmox
token. Telemetry and automatic updates are off by default.

</td>
</tr>
</table>

Cerberus is a fork of [Pulse](https://github.com/rcourtman/Pulse) 6.10.0 (MIT License)
and an independent project – see [NOTICE.md](NOTICE.md).

## 🌐 Translation status

| Area | German |
| --- | --- |
| Navigation, header and footer | yes |
| Overview and management tabs (Cerberus' own) | yes, German and English |
| Availability | yes |
| Proxmox (overview, nodes, backups, Ceph, replication, Mail Gateway) | yes |
| Docker, workloads, machines, alerts, shared building blocks | see [TRANSLATION.md](TRANSLATION.md) |
| Settings, Kubernetes, TrueNAS, vSphere | English only so far |

Technical terms and proper nouns (Container, Node, Ceph, Quorum, Sync, Prune …) are
left untranslated on purpose. Spanish and French, inherited from Pulse, fall back to
English where a text is missing.

## 📋 Requirements

- Debian 12/13 or Proxmox VE 8/9, `amd64` or `arm64`, systemd, root access
- 2 GB of free memory and 3 GB of disk space for the build
- internet access during installation (Go, Node.js and the npm packages are downloaded)

Go and Node.js do not have to be installed beforehand: the installer downloads suitable
versions to `/var/cache/cerberus-build` without changing the system. On a fresh
Debian 13 container with 4 cores the whole installation takes two to three minutes.

## 🚀 Installation

As root, either in one line (the sources go to `/opt/cerberus-src`):

```bash
curl -fsSL https://raw.githubusercontent.com/gnurab/cerberus/main/install.sh | bash
```

or from your own checkout:

```bash
git clone https://github.com/gnurab/cerberus.git cerberus
cd cerberus
./install.sh
```

The installer checks memory, disk space and the port first, builds the interface and
the server from source, creates the system user `cerberus`, installs to `/opt/cerberus`,
sets up the `cerberus.service` unit and starts it. At the end it prints the address and
the setup token for the first sign-in.

**On a Proxmox VE host** it asks three questions (all can also be given as options):

| Question | Option | What happens |
| --- | --- | --- |
| Connect this host for monitoring? | `--with-proxmox` | Creates the user `cerberus@pve` with a read-only API token and stores the connection – the host shows up right after the first sign-in. |
| Enable management? | `--with-management` | Creates `cerberus-manage@pve` with a second token and writes `manage.json` (see [Management](#-management-managejson)). |
| Install the root helpers? | `--with-helpers` | Installs the helpers for the *Websites*, *Databases* and *SSH keys* tabs (see [Root helpers](#-root-helpers---with-helpers)). |

Without questions, everything at once:

```bash
./install.sh --all --yes
```

On a plain Debian machine nothing is asked; you add your Proxmox servers in the browser.

### Options

| Option | Meaning | Default |
| --- | --- | --- |
| `--port N` | Port for interface, API and agents | `7655` |
| `--bind ADDR` | Address Cerberus listens on; use `127.0.0.1` behind a reverse proxy | `0.0.0.0` |
| `--public-url URL` | Public address used in links and notifications | detected |
| `--trusted-proxies CIDR` | Proxies whose `X-Forwarded-*` headers are trusted | `127.0.0.1/32` when `--bind` is local |
| `--prefix DIR` | Installation directory | `/opt/cerberus` |
| `--data-dir DIR` | Data directory | `/etc/cerberus` |
| `--with-proxmox` | Proxmox host: read-only token and monitoring connection | asked |
| `--with-management` | Proxmox host: second token and `manage.json` | asked |
| `--with-helpers` | Proxmox host: root helpers for *Websites*, *Databases* and *SSH keys* | asked |
| `--all` | The three options above together | – |
| `-y`, `--yes` | Ask nothing; do only what the options say | – |
| `--update` | Rebuild and replace only the program; data and settings are kept | – |
| `--uninstall` | Remove service and program; the data directory is kept | – |
| `--purge` | With `--uninstall`: also delete the data directory and the system user | – |

With the one-line installation, options go after `bash -s --`, for example
`curl -fsSL … | bash -s -- --all --yes`. Running the installer again on an existing
installation keeps its settings and only adds what the options ask for.

Example behind nginx with its own host name:

```bash
./install.sh --bind 127.0.0.1 --public-url https://cerberus.example.org --with-helpers
```

A matching nginx configuration is in
[contrib/examples/nginx-cerberus.conf](contrib/examples/nginx-cerberus.conf).

### First sign-in

1. Open the address from the installer output in your browser.
2. Paste the setup token from the installer output. If you no longer have it:

   ```bash
   cerberus bootstrap-token
   ```

3. Create the administrator account.
4. If the installer did not connect a Proxmox host for you, add your server under
   *Settings* (an API token; read-only is enough for monitoring).

### The `cerberus` command

| Command | Does |
| --- | --- |
| `cerberus update` | `git pull` in the source directory, rebuild, restart |
| `cerberus status` | State of the service |
| `cerberus logs` | Follow the log |
| `cerberus restart` | Restart the service |
| `cerberus bootstrap-token` | Show the setup token |
| `cerberus version` | Version and build time |

## ⚙️ Configuration

### Service (environment variables)

Local settings live in `/etc/systemd/system/cerberus.service.d/10-local.conf`. After a
change:

```bash
systemctl daemon-reload
```

```bash
systemctl restart cerberus
```

The file `/etc/cerberus/.env` is rewritten by the security setup in the interface, so
your own settings belong in the drop-in file.

| Variable | Meaning | Default |
| --- | --- | --- |
| `FRONTEND_PORT` | Port for interface, API and agents | `7655` |
| `BIND_ADDRESS` | Listening address | `0.0.0.0` |
| `PULSE_PUBLIC_URL` | Public address (links, notifications, OIDC) | detected |
| `PULSE_TRUSTED_PROXY_CIDRS` | Trusted reverse proxies | empty |
| `PULSE_AGENT_CONNECT_URL` | Different address under which agents reach the server | empty |
| `PULSE_DATA_DIR` | Data directory | `/etc/cerberus` |
| `HTTPS_ENABLED`, `TLS_CERT_FILE`, `TLS_KEY_FILE` | TLS in Cerberus itself instead of in the proxy | off |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error` | `info` |
| `PULSE_DISABLE_AUTO_UPDATE` | Switch off automatic updates (they would fetch the original) | `true` |
| `PULSE_TELEMETRY` | Usage statistics sent to the makers of Pulse | `false` |
| `DISCOVERY_ENABLED`, `DISCOVERY_SUBNET` | Search the network for nodes automatically | off, `auto` |
| `PULSE_AUTH_USER`, `PULSE_AUTH_PASS` | Fixed administrator account (skips the setup token) | empty |

The variables are still called `PULSE_*` because the foundation comes unchanged from
Pulse. Leave `PULSE_DISABLE_AUTO_UPDATE` on: the built-in updater would download a Pulse
release and replace Cerberus with it. Cerberus is updated with `git pull` and
`./install.sh --update`.

Everything else – polling intervals, alert thresholds, notifications (e-mail, webhooks),
users, API tokens, metric retention – is set in the interface under *Settings* and
*Alerts*.

### Data directory

`/etc/cerberus` belongs to the user `cerberus` (mode `700`) and holds all settings,
credentials (encrypted, key in `.encryption.key`) and the metrics database
`metrics.db`. Backing up this directory is enough; without `.encryption.key` the `.enc`
files cannot be read.

## 🧰 Management (`manage.json`)

Monitoring works with a read-only Proxmox token. For the management functions
(creating, changing and deleting guests) Cerberus deliberately uses a **second,
separate** token from `/etc/cerberus/manage.json`. Without that file the management
tabs report that management is not set up – monitoring works regardless.

On a Proxmox host, `./install.sh --with-management` does all of this for you. By hand:

1. In Proxmox, create a user and an API token with the privileges needed (for example
   the roles `PVEVMAdmin` and `PVEDatastoreUser` on `/`, privilege separation of the
   token off).
2. Copy the template and fill it in:

   ```bash
   install -o cerberus -g cerberus -m 600 contrib/examples/manage.json /etc/cerberus/manage.json
   ```

3. `systemctl restart cerberus`

| Field | Meaning |
| --- | --- |
| `host` | Address of the Proxmox API, e.g. `https://127.0.0.1:8006` |
| `node` | Name of the Proxmox node |
| `tokenId` | Token ID, e.g. `cerberus@pve!manage` |
| `secret` | The token's secret |
| `caFile` | CA certificate of the Proxmox API (copy `/etc/pve/pve-root-ca.pem`); empty = system CAs |
| `docker` | List of Docker hosts (`name`, `host`, `caFile`, `certFile`, `keyFile`), reached through the Docker API protected by a TLS client certificate |

Every management call requires a signed-in administrator session.

## 🔑 Root helpers (`--with-helpers`)

Cerberus itself runs without root privileges (`ProtectSystem=strict`). What needs root
is done by two small programs that talk to the panel through files only:

| Program | Job | Started by |
| --- | --- | --- |
| `cerberus-collect` | Reads websites (nginx), databases and container addresses every minute and writes `/run/cerberus-collect/status.json`. Changes nothing. | `cerberus-collect.timer` |
| `cerberus-ssh` | Reads and changes SSH keys on the host and in the containers. Requests arrive through `/etc/cerberus/ssh-queue`. | `cerberus-ssh.path` |

`/etc/cerberus-ssh.json` (writable by root only) decides whether the panel may also
change the keys **of the host itself**:

```json
{ "hostWrite": false }
```

With `true`, every Cerberus administrator is effectively root on the host. The helper
never removes Proxmox' own key and never a user's last remaining key.

The status texts these two helpers write themselves are in German.

The *Backup* tab (GitLab backups) needs a further helper that is not part of this
repository; without it the tab stays empty.

## 🛰️ Agents

For machines without a Proxmox API (single servers, Docker hosts) there is the agent:

```bash
go build -o cerberus-agent ./cmd/pulse-agent
```

Start it for example with
`cerberus-agent --url https://cerberus.example.org --token-file /etc/cerberus-agent/token --enable-host --disable-auto-update`.
Create the token in the interface under *Settings → API Access*. The install commands
the interface shows for agents still come from Pulse and download its agent – for
Cerberus, build the agent yourself as shown above.

## 🔄 Updating and removing

```bash
cerberus update
```

fetches the current sources, rebuilds and restarts; data and settings are untouched.
(The same by hand: `git pull`, then `./install.sh --update`.)

```bash
./install.sh --uninstall
```

removes the service, the program and the build cache and leaves `/etc/cerberus` in
place. `--uninstall --purge` also deletes the data directory and the system user. The
Proxmox users created by the installer stay; remove them with
`pveum user delete cerberus@pve` and `pveum user delete cerberus-manage@pve`.

## 🩺 Troubleshooting

| Symptom | What to do |
| --- | --- |
| The installer stops during the build | The last lines of the log are shown; the full log is `/var/cache/cerberus-build/install.log`. Most often memory is short – give the machine 2 GB. |
| `port 7655 is already in use` | Another program (often Pulse itself) uses the port: `./install.sh --port 7656` |
| The page does not open | `cerberus status` and `cerberus logs`; check that a firewall lets the port through |
| Sign-in behind a reverse proxy fails or links point to the wrong address | Set `PULSE_PUBLIC_URL` and `PULSE_TRUSTED_PROXY_CIDRS` in the drop-in file |
| Management tabs say "Management is not set up" | `./install.sh --with-management` on the Proxmox host |
| *Websites*, *Databases* or *SSH keys* stay empty | `./install.sh --with-helpers` on the Proxmox host |

## 💻 Development

```
cmd/pulse/                 server (built as "cerberus")
cmd/pulse-agent/           agent
internal/api/cerberus_*    Cerberus' management API
frontend-modern/           interface (SolidJS, Vite, Tailwind)
  src/components/cerberus/ management tabs
  src/i18n/                translations (messages.ts = English, messages.de.ts = German)
contrib/                   root helpers, systemd units, example configurations
```

Run the type check before every build of the interface – the build itself does not
check types:

```bash
cd frontend-modern && npx tsc --noEmit -p .
```

New texts: add the key to `src/i18n/messages.ts` (English) and
`src/i18n/messages.de.ts` (German) first, then use `t('area.key')` in the code. Never
call `t()` at module level, or the text will not follow a language switch.

The Pulse test suite is still in the source tree but has not been adapted to the renamed
texts, so some of its tests fail.

## 📄 License

MIT, see [LICENSE](LICENSE). Cerberus is based on Pulse by rcourtman; its copyright
notice is kept ([NOTICE.md](NOTICE.md)).

<p align="center">
  <img src="assets/logo.svg" alt="" width="56"><br>
  <sub>Cerberus · MIT · based on Pulse by rcourtman</sub>
</p>
