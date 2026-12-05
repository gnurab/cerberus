#!/usr/bin/env bash
# Cerberus installer for Debian 12/13 and Proxmox VE 8/9.
#
# Builds Cerberus from source and installs it as a systemd service. Run as root,
# either from a checkout or straight from the network:
#
#   ./install.sh                      # server on 0.0.0.0:7655; asks a few questions on a Proxmox host
#   ./install.sh --all --yes          # Proxmox host: connect it, enable management and helpers, no questions
#   ./install.sh --bind 127.0.0.1 --public-url https://cerberus.example.org
#   ./install.sh --update             # rebuild and replace the program, keep all data
#   ./install.sh --uninstall          # remove service and program, keep the data directory
#
#   curl -fsSL https://raw.githubusercontent.com/gnurab/cerberus/main/install.sh | bash
#
# Nothing here touches existing data in the data directory.
set -euo pipefail

GO_VERSION="1.26.11"
NODE_VERSION="24.23.0"
REPO_URL="${CERBERUS_REPO_URL:-https://github.com/gnurab/cerberus.git}"
CLONE_DIR="${CERBERUS_SRC_DIR:-/opt/cerberus-src}"

PREFIX="/opt/cerberus"; PREFIX_SET=0
DATA_DIR="/etc/cerberus"; DATA_DIR_SET=0
PORT="7655"
BIND="0.0.0.0"
PUBLIC_URL=""
TRUSTED_PROXIES=""
WITH_HELPERS=""
WITH_PROXMOX=""
WITH_MANAGEMENT=""
ASSUME_YES=0
PURGE=0
MODE="install"
SELF="${BASH_SOURCE[0]:-}"
if [ -n "$SELF" ] && [ -f "$SELF" ]; then SRC="$(cd "$(dirname "$SELF")" && pwd)"; else SRC="$PWD"; fi
CACHE="${CERBERUS_BUILD_CACHE:-/var/cache/cerberus-build}"
UNIT_DIR="/etc/systemd/system"
START_TS=$(date +%s)

usage() {
  cat <<USAGE
Cerberus installer for Debian 12/13 and Proxmox VE 8/9.

Usage: ./install.sh [options]

Where it runs:
  --port N               listening port (default $PORT)
  --bind ADDR            listening address (default $BIND; use 127.0.0.1 behind a reverse proxy)
  --public-url URL       public URL used in links and notifications
  --trusted-proxies CIDR comma-separated proxy CIDRs (default 127.0.0.1/32 when --bind is loopback)
  --prefix DIR           install prefix (default $PREFIX)
  --data-dir DIR         data directory (default $DATA_DIR)

On a Proxmox VE host (asked interactively when none of them is given):
  --with-proxmox         create a read-only API token and connect this host for monitoring
  --with-management      create a second token and write manage.json (create/change/delete guests)
  --with-helpers         install the root helpers for Websites, Databases and SSH keys
  --all                  the three options above together

Other:
  -y, --yes              ask nothing; only do what the options say
  --update               rebuild and replace the program only
  --uninstall            stop and remove service and program (data is kept)
  --purge                with --uninstall: also delete the data directory and the system user
  -h, --help             this text
USAGE
}

need_arg() { [ $# -ge 2 ] && [ -n "$2" ] || { echo "Option $1 needs a value" >&2; exit 2; }; }
ARGS=("$@")
while [ $# -gt 0 ]; do
  case "$1" in
    --prefix) need_arg "$@"; PREFIX="$2"; PREFIX_SET=1; shift 2 ;;
    --data-dir) need_arg "$@"; DATA_DIR="$2"; DATA_DIR_SET=1; shift 2 ;;
    --port) need_arg "$@"; PORT="$2"; shift 2 ;;
    --bind) need_arg "$@"; BIND="$2"; shift 2 ;;
    --public-url) need_arg "$@"; PUBLIC_URL="$2"; shift 2 ;;
    --trusted-proxies) need_arg "$@"; TRUSTED_PROXIES="$2"; shift 2 ;;
    --with-helpers) WITH_HELPERS=1; shift ;;
    --with-proxmox) WITH_PROXMOX=1; shift ;;
    --with-management) WITH_MANAGEMENT=1; shift ;;
    --all) WITH_HELPERS=1; WITH_PROXMOX=1; WITH_MANAGEMENT=1; shift ;;
    -y|--yes) ASSUME_YES=1; shift ;;
    --update) MODE="update"; shift ;;
    --uninstall) MODE="uninstall"; shift ;;
    --purge) PURGE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; echo "Try: ./install.sh --help" >&2; exit 2 ;;
  esac
done

if [ -t 1 ]; then B=$'\033[1m'; G=$'\033[1;32m'; Y=$'\033[1;33m'; R=$'\033[1;31m'; N=$'\033[0m'; else B=""; G=""; Y=""; R=""; N=""; fi
say() { printf '%s==>%s %s\n' "$G" "$N" "$*"; }
note() { printf '    %s\n' "$*"; }
warn() { printf '%sNote:%s %s\n' "$Y" "$N" "$*" >&2; }
die() { printf '%sError:%s %s\n' "$R" "$N" "$*" >&2; exit 1; }

# Questions are read from the terminal, so they also work with "curl … | bash".
can_ask() { [ "$ASSUME_YES" -eq 0 ] && [ -t 1 ] && [ -r /dev/tty ] && [ -w /dev/tty ]; }
ask() { # ask "question" default(y|n)
  local reply hint="[y/N]"; [ "$2" = y ] && hint="[Y/n]"
  printf '%s?%s  %s %s ' "$B" "$N" "$1" "$hint" > /dev/tty
  read -r reply < /dev/tty || reply=""
  case "${reply:-$2}" in y|Y|yes|j|J|ja) return 0 ;; *) return 1 ;; esac
}

[ "$(id -u)" -eq 0 ] || die "run this installer as root (for example: sudo ./install.sh)"
command -v systemctl >/dev/null && [ -d /run/systemd/system ] || die "systemd is required"
case "$PORT" in ''|*[!0-9]*) die "--port must be a number" ;; esac
[ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "--port must be between 1 and 65535"
case "$PREFIX" in /?*) ;; *) die "--prefix must be an absolute path" ;; esac
case "$DATA_DIR" in /?*) ;; *) die "--data-dir must be an absolute path" ;; esac

# An existing installation tells us where it lives, so --update and --uninstall
# work without repeating --prefix and --data-dir.
if [ -f "$UNIT_DIR/cerberus.service" ]; then
  if [ "$PREFIX_SET" -eq 0 ]; then
    found="$(sed -n 's#^ExecStart=\(.*\)/bin/cerberus.*#\1#p' "$UNIT_DIR/cerberus.service" | head -n1)"
    [ -n "$found" ] && PREFIX="$found"
  fi
  if [ "$DATA_DIR_SET" -eq 0 ]; then
    found="$(sed -n 's#^Environment="PULSE_DATA_DIR=\(.*\)"#\1#p' "$UNIT_DIR/cerberus.service" | head -n1)"
    [ -n "$found" ] && DATA_DIR="$found"
  fi
fi

if [ "$MODE" = "uninstall" ]; then
  if [ "$PURGE" -eq 1 ] && can_ask; then
    ask "Really delete all Cerberus data in $DATA_DIR (settings, credentials, metrics)?" n || PURGE=0
  fi
  say "Stopping and removing the Cerberus service"
  for u in cerberus.service cerberus-collect.timer cerberus-collect.service cerberus-ssh.path cerberus-ssh.service; do
    systemctl disable --now "$u" 2>/dev/null || true
    rm -f "$UNIT_DIR/$u"
  done
  rm -f "$UNIT_DIR/cerberus.service.d/10-local.conf"
  rmdir "$UNIT_DIR/cerberus.service.d" 2>/dev/null || true
  rm -f /usr/local/sbin/cerberus-collect /usr/local/sbin/cerberus-ssh /usr/local/bin/cerberus
  rm -f "${PREFIX:?}/bin/cerberus"
  rmdir "$PREFIX/bin" "$PREFIX" 2>/dev/null || true
  case "$CACHE" in */cerberus-build) rm -rf "$CACHE" ;; esac
  systemctl daemon-reload
  if [ "$PURGE" -eq 1 ]; then
    case "$DATA_DIR" in /etc/cerberus|*/cerberus|*/cerberus/) rm -rf "$DATA_DIR" ;; *) warn "not deleting the unusual data directory $DATA_DIR – remove it yourself" ;; esac
    rm -f /etc/cerberus-ssh.json
    userdel cerberus 2>/dev/null || true
    say "Done. Program, data and the system user are gone."
  else
    say "Done. Your data is still in $DATA_DIR (use --uninstall --purge to delete it too)."
  fi
  if command -v pveum >/dev/null; then
    note "Proxmox users created by the installer are left alone. To remove them:"
    note "  pveum user delete cerberus@pve; pveum user delete cerberus-manage@pve"
  fi
  exit 0
fi

case "$(uname -m)" in
  x86_64) GOARCH=amd64; NODEARCH=x64 ;;
  aarch64) GOARCH=arm64; NODEARCH=arm64 ;;
  *) die "unsupported CPU architecture: $(uname -m) (amd64 and arm64 are supported)" ;;
esac
command -v apt-get >/dev/null || die "this installer needs a Debian-based system (apt-get not found)"

export DEBIAN_FRONTEND=noninteractive

# Started without a source tree (curl … | bash): fetch the sources, then continue there.
if [ ! -f "$SRC/go.mod" ] || [ ! -d "$SRC/frontend-modern" ]; then
  say "Fetching the Cerberus sources to $CLONE_DIR"
  apt-get update -qq
  apt-get install -y -qq git ca-certificates >/dev/null
  if [ -d "$CLONE_DIR/.git" ]; then
    git -C "$CLONE_DIR" pull --ff-only --quiet
  else
    git clone --quiet "$REPO_URL" "$CLONE_DIR"
  fi
  exec bash "$CLONE_DIR/install.sh" ${ARGS[@]+"${ARGS[@]}"}
fi

IS_PVE=0; command -v pveum >/dev/null && command -v pct >/dev/null && IS_PVE=1
FRESH=1; [ -f "$UNIT_DIR/cerberus.service" ] && FRESH=0
if [ "$MODE" = "update" ] && [ "$FRESH" -eq 1 ]; then
  warn "no existing installation found – doing a full installation instead"
  MODE="install"
fi

# ---- checks before anything is changed ---------------------------------------
if [ "$MODE" = "install" ] && [ "$FRESH" -eq 1 ] && command -v ss >/dev/null; then
  if ss -Hltn "sport = :$PORT" 2>/dev/null | grep -q .; then
    die "port $PORT is already in use – pick another one with --port"
  fi
fi
mem_kb="$(awk '/^MemAvailable:/{print $2}' /proc/meminfo 2>/dev/null || echo 0)"
if [ "${mem_kb:-0}" -gt 0 ] && [ "$mem_kb" -lt 1400000 ]; then
  warn "only $((mem_kb / 1024)) MB of memory are free; the build needs about 2 GB and may be killed"
fi
mkdir -p "$CACHE"
free_kb() { df -Pk "$1" | awk 'NR==2{print $4}'; }
need_kb=3000000; [ -d "$SRC/frontend-modern/node_modules" ] && [ -x "$CACHE/go/bin/go" ] && need_kb=500000
if [ "$(free_kb "$CACHE")" -lt "$need_kb" ] || [ "$(free_kb "$SRC")" -lt 400000 ]; then
  die "not enough disk space: the build needs about 3 GB under $CACHE and 1 GB under $SRC"
fi

# ---- what to set up on a Proxmox host ----------------------------------------
if [ "$MODE" = "install" ]; then
  if [ "$IS_PVE" -eq 1 ]; then
    if [ -z "$WITH_PROXMOX$WITH_MANAGEMENT$WITH_HELPERS" ] && can_ask; then
      echo
      echo "${B}This is a Proxmox VE host.${N} Cerberus can set itself up for it:"
      ask "Connect this host for monitoring (creates a read-only API token)?" y && WITH_PROXMOX=1
      ask "Enable management – create, change and delete guests from the panel (second token)?" y && WITH_MANAGEMENT=1
      ask "Install the root helpers for the Websites, Databases and SSH keys tabs?" y && WITH_HELPERS=1
      echo
    fi
  elif [ -n "$WITH_PROXMOX$WITH_MANAGEMENT$WITH_HELPERS" ]; then
    die "--with-proxmox, --with-management and --with-helpers need a Proxmox VE host (pveum/pct not found)"
  fi
fi
WITH_PROXMOX="${WITH_PROXMOX:-0}"; WITH_MANAGEMENT="${WITH_MANAGEMENT:-0}"; WITH_HELPERS="${WITH_HELPERS:-0}"

LOG="$CACHE/install.log"
: > "$LOG"
run() { # run "what failed" command…  – output goes to the log, shown only on failure
  local what="$1"; shift
  if ! "$@" >>"$LOG" 2>&1; then
    echo; tail -n 25 "$LOG" >&2
    die "$what failed – full log: $LOG"
  fi
}

say "Installing build prerequisites"
run "apt-get update" apt-get update -qq
run "installing packages" apt-get install -y -qq curl ca-certificates tar xz-utils openssl iproute2

version_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" = "$2" ]; }

GO_BIN="$(command -v go || true)"
if [ -z "$GO_BIN" ] || ! version_ge "$("$GO_BIN" env GOVERSION | sed 's/^go//')" "${GO_VERSION%.*}"; then
  if [ ! -x "$CACHE/go/bin/go" ]; then
    say "Downloading Go $GO_VERSION"
    rm -rf "$CACHE/go"
    curl -fsSL "https://go.dev/dl/go${GO_VERSION}.linux-${GOARCH}.tar.gz" | tar -xz -C "$CACHE" \
      || die "could not download Go – is the internet reachable?"
  fi
  export PATH="$CACHE/go/bin:$PATH"
fi

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ] || ! version_ge "$("$NODE_BIN" -v | sed 's/^v//')" "22.0.0"; then
  if [ ! -x "$CACHE/node/bin/node" ]; then
    say "Downloading Node.js $NODE_VERSION"
    rm -rf "$CACHE/node"; mkdir -p "$CACHE/node"
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${NODEARCH}.tar.xz" \
      | tar -xJ -C "$CACHE/node" --strip-components=1 \
      || die "could not download Node.js – is the internet reachable?"
  fi
  export PATH="$CACHE/node/bin:$PATH"
fi
export GOCACHE="$CACHE/gocache" GOPATH="$CACHE/gopath" GOFLAGS="-buildvcs=false"

say "Building the web interface (2–5 minutes)"
cd "$SRC/frontend-modern"
run "installing the npm packages" npm ci --no-audit --no-fund --loglevel=error
run "building the web interface" npm run build

say "Building the server (2–5 minutes on the first run)"
cd "$SRC"
VERSION="$(cat VERSION)"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo cerberus)"
LDFLAGS="$(./scripts/release_ldflags.sh server --version "$VERSION" \
  --build-time "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --git-commit "$COMMIT")"
run "building the server" env CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o "$CACHE/cerberus" ./cmd/pulse
if [ "$WITH_PROXMOX" -eq 1 ]; then
  run "building cerberus-addnode" env CGO_ENABLED=0 go build -trimpath -o "$CACHE/cerberus-addnode" ./cmd/cerberus-addnode
fi

say "Installing to $PREFIX"
getent group cerberus >/dev/null || groupadd --system cerberus
getent passwd cerberus >/dev/null || useradd --system --gid cerberus --home-dir "$PREFIX" --shell /usr/sbin/nologin cerberus
install -d -o cerberus -g cerberus -m 750 "$PREFIX"
install -d -o root -g cerberus -m 750 "$PREFIX/bin"
install -d -o cerberus -g cerberus -m 700 "$DATA_DIR"
# Replace the program in one step so a running service never sees half a file.
install -o root -g cerberus -m 750 "$CACHE/cerberus" "$PREFIX/bin/cerberus.new"
mv -f "$PREFIX/bin/cerberus.new" "$PREFIX/bin/cerberus"

# "cerberus" in a root shell: a few shortcuts, everything else goes to the program
# itself (as the service user, against the service's data directory).
cat > /usr/local/bin/cerberus <<WRAP
#!/bin/sh
case "\${1:-}" in
  update)
    cd "$SRC" || { echo "The source directory $SRC is gone – clone the repository again and run ./install.sh --update" >&2; exit 1; }
    if [ -d .git ]; then git pull --ff-only || exit 1; fi
    exec ./install.sh --update ;;
  logs) exec journalctl -u cerberus -n 100 -f ;;
  status) exec systemctl status cerberus ;;
  restart) exec systemctl restart cerberus ;;
esac
exec runuser -u cerberus -- env PULSE_DATA_DIR="$DATA_DIR" HOME="$PREFIX" "$PREFIX/bin/cerberus" "\$@"
WRAP
chmod 755 /usr/local/bin/cerberus

if [ "$MODE" = "update" ]; then
  systemctl restart cerberus.service
  say "Cerberus $VERSION rebuilt and restarted ($(( $(date +%s) - START_TS )) s)."
  exit 0
fi

if [ -z "$TRUSTED_PROXIES" ]; then
  case "$BIND" in 127.*|::1|localhost) TRUSTED_PROXIES="127.0.0.1/32" ;; esac
fi

cat > "$UNIT_DIR/cerberus.service" <<UNIT
[Unit]
Description=Cerberus Monitoring Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=cerberus
Group=cerberus
WorkingDirectory=$PREFIX
ExecStart=$PREFIX/bin/cerberus
Restart=always
RestartSec=3
SyslogLevelPrefix=true
Environment="HOME=$PREFIX"
Environment="PULSE_DATA_DIR=$DATA_DIR"
Environment="PULSE_DEPLOYMENT_METHOD=binary_other"
Environment="PULSE_LOG_JOURNAL_LEVEL_PREFIX=true"
EnvironmentFile=-$DATA_DIR/.env
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA_DIR $PREFIX

[Install]
WantedBy=multi-user.target
UNIT

# Local settings live in a drop-in: the in-app security setup rewrites
# $DATA_DIR/.env, so anything placed there by hand can be lost.
install -d "$UNIT_DIR/cerberus.service.d"
DROPIN="$UNIT_DIR/cerberus.service.d/10-local.conf"
if [ ! -f "$DROPIN" ] && ! ls "$UNIT_DIR"/cerberus.service.d/*.conf >/dev/null 2>&1; then
  {
    echo "# Local Cerberus settings. Edit, then: systemctl daemon-reload && systemctl restart cerberus"
    echo "[Service]"
    echo "Environment=\"FRONTEND_PORT=$PORT\""
    echo "Environment=\"BIND_ADDRESS=$BIND\""
    echo "Environment=\"PULSE_DISABLE_AUTO_UPDATE=true\""
    echo "Environment=\"PULSE_TELEMETRY=false\""
    if [ -n "$PUBLIC_URL" ]; then echo "Environment=\"PULSE_PUBLIC_URL=$PUBLIC_URL\""; fi
    if [ -n "$TRUSTED_PROXIES" ]; then echo "Environment=\"PULSE_TRUSTED_PROXY_CIDRS=$TRUSTED_PROXIES\""; fi
  } > "$DROPIN"
else
  say "Keeping the existing settings in $UNIT_DIR/cerberus.service.d/"
  note "(--port, --bind, --public-url and --trusted-proxies only apply to a first installation; edit that file to change them)"
fi
systemctl daemon-reload

# ---- Proxmox host: tokens, connection, management ------------------------------
PVE_NOTES=()
pve_role() { # name privileges – tolerate privileges this Proxmox version does not know
  pveum role add "$1" -privs "$2" >/dev/null 2>&1 || pveum role modify "$1" -privs "$2" >/dev/null 2>&1 || return 1
}
pve_token() { # user tokenname -> prints the secret
  pveum user token add "$1" "$2" --privsep 0 --output-format json 2>/dev/null \
    | sed -n 's/.*"value"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p'
}

if [ "$WITH_PROXMOX" -eq 1 ]; then
  if ls "$DATA_DIR"/nodes.enc >/dev/null 2>&1; then
    say "Proxmox connections already exist – leaving them as they are"
  else
    say "Connecting this Proxmox host for monitoring"
    systemctl stop cerberus.service 2>/dev/null || true
    pveum user add cerberus@pve --comment "Cerberus monitoring (read-only)" >/dev/null 2>&1 || true
    pveum acl modify / --users cerberus@pve --roles PVEAuditor >/dev/null
    if pve_role CerberusMonitor "VM.GuestAgent.Audit" || pve_role CerberusMonitor "VM.Monitor"; then
      pveum acl modify / --users cerberus@pve --roles CerberusMonitor >/dev/null
    fi
    pveum user token remove cerberus@pve cerberus >/dev/null 2>&1 || true
    secret="$(pve_token cerberus@pve cerberus)"
    [ -n "$secret" ] || die "could not create the API token cerberus@pve!cerberus"
    fp="$(openssl x509 -in /etc/pve/local/pve-ssl.pem -noout -fingerprint -sha256 2>/dev/null | cut -d= -f2)"
    printf '%s\n' "$secret" | runuser -u cerberus -- "$CACHE/cerberus-addnode" \
      "$DATA_DIR" "$(hostname -s)" "https://127.0.0.1:8006" "cerberus@pve!cerberus" "$fp" >>"$LOG" 2>&1 \
      || die "could not store the Proxmox connection – see $LOG"
    unset secret
    PVE_NOTES+=("Monitoring:      connected as cerberus@pve (read-only)")
  fi
fi

if [ "$WITH_MANAGEMENT" -eq 1 ]; then
  if [ -f "$DATA_DIR/manage.json" ]; then
    say "manage.json already exists – leaving it as it is"
  else
    say "Setting up management (second API token, manage.json)"
    pveum user add cerberus-manage@pve --comment "Cerberus management" >/dev/null 2>&1 || true
    pve_role CerberusManage "Sys.AccessNetwork,Sys.PowerMgmt" || die "could not create the role CerberusManage"
    pveum acl modify /nodes --users cerberus-manage@pve --roles CerberusManage,PVEAuditor >/dev/null
    pveum acl modify /vms --users cerberus-manage@pve --roles PVEVMAdmin >/dev/null
    pveum acl modify /storage --users cerberus-manage@pve --roles PVEDatastoreAdmin >/dev/null
    pveum acl modify /sdn --users cerberus-manage@pve --roles PVESDNUser >/dev/null 2>&1 || true
    pveum user token remove cerberus-manage@pve manage >/dev/null 2>&1 || true
    secret="$(pve_token cerberus-manage@pve manage)"
    [ -n "$secret" ] || die "could not create the API token cerberus-manage@pve!manage"
    install -o cerberus -g cerberus -m 644 /etc/pve/pve-root-ca.pem "$DATA_DIR/pve-root-ca.pem"
    umask_old="$(umask)"; umask 077
    cat > "$DATA_DIR/manage.json" <<JSON
{
  "host": "https://127.0.0.1:8006",
  "node": "$(hostname -s)",
  "tokenId": "cerberus-manage@pve!manage",
  "secret": "$secret",
  "caFile": "$DATA_DIR/pve-root-ca.pem",
  "docker": []
}
JSON
    umask "$umask_old"; unset secret
    chown cerberus:cerberus "$DATA_DIR/manage.json"; chmod 600 "$DATA_DIR/manage.json"
    PVE_NOTES+=("Management:      enabled as cerberus-manage@pve ($DATA_DIR/manage.json)")
  fi
fi

if [ "$WITH_HELPERS" -eq 1 ]; then
  say "Installing the root helpers (cerberus-collect, cerberus-ssh)"
  run "installing python3" apt-get install -y -qq python3
  install -m 755 "$SRC/contrib/helpers/cerberus-collect" /usr/local/sbin/cerberus-collect
  install -m 755 "$SRC/contrib/helpers/cerberus-ssh" /usr/local/sbin/cerberus-ssh
  install -m 644 "$SRC/contrib/systemd/cerberus-collect.service" "$SRC/contrib/systemd/cerberus-collect.timer" \
    "$SRC/contrib/systemd/cerberus-ssh.service" "$SRC/contrib/systemd/cerberus-ssh.path" "$UNIT_DIR/"
  install -d -o cerberus -g cerberus -m 700 "$DATA_DIR/ssh-queue"
  [ -f /etc/cerberus-ssh.json ] || install -m 600 "$SRC/contrib/examples/cerberus-ssh.json" /etc/cerberus-ssh.json
  PVE_NOTES+=("Root helpers:    installed (host SSH keys read-only, see /etc/cerberus-ssh.json)")
fi

systemctl daemon-reload
systemctl enable --quiet cerberus.service
systemctl restart cerberus.service
if [ "$WITH_HELPERS" -eq 1 ]; then
  systemctl enable --quiet --now cerberus-collect.timer cerberus-ssh.path
fi

# Ask the running unit where it listens: an older drop-in may say something else
# than this run's options.
unit_env() { systemctl show cerberus.service -p Environment --value | tr ' ' '\n' | sed -n "s/^$1=//p" | tail -n1; }
RUN_PORT="$(unit_env FRONTEND_PORT)"; RUN_PORT="${RUN_PORT:-$PORT}"
RUN_BIND="$(unit_env BIND_ADDRESS)"; RUN_BIND="${RUN_BIND:-$BIND}"
RUN_URL="$(unit_env PULSE_PUBLIC_URL)"; RUN_URL="${RUN_URL:-$PUBLIC_URL}"
case "$RUN_BIND" in 0.0.0.0|::|'') PROBE="127.0.0.1" ;; *) PROBE="$RUN_BIND" ;; esac

say "Waiting for the service"
up=0
for _ in $(seq 1 45); do
  if curl -fsS -o /dev/null "http://$PROBE:$RUN_PORT/api/health" 2>/dev/null; then up=1; break; fi
  sleep 1
done
if [ "$up" -ne 1 ]; then
  journalctl -u cerberus -n 20 --no-pager >&2 || true
  die "the service did not come up – more with: journalctl -u cerberus -n 50"
fi

if [ -n "$RUN_URL" ]; then OPEN="$RUN_URL"
else
  case "$RUN_BIND" in
    0.0.0.0|::|'') OPEN="http://$(hostname -I 2>/dev/null | awk '{print $1}'):$RUN_PORT" ;;
    127.*|::1|localhost) OPEN="http://127.0.0.1:$RUN_PORT (local only – put a reverse proxy in front, see contrib/examples/nginx-cerberus.conf)" ;;
    *) OPEN="http://$RUN_BIND:$RUN_PORT" ;;
  esac
fi
TOKEN="$(/usr/local/bin/cerberus bootstrap-token 2>/dev/null | grep -Eo '[A-Za-z0-9_-]{24,}' | head -n1 || true)"

echo
say "${B}Cerberus $VERSION is running.${N} ($(( $(date +%s) - START_TS )) s)"
echo
echo "  Open:            $OPEN"
if [ -n "$TOKEN" ]; then
  echo "  Setup token:     $TOKEN"
  echo "                   paste it in the browser, then create your administrator account"
else
  echo "  First sign-in:   run 'cerberus bootstrap-token' if the browser asks for a setup token"
fi
for line in ${PVE_NOTES[@]+"${PVE_NOTES[@]}"}; do echo "  $line"; done
echo
echo "  Settings:        $DROPIN"
echo "  Data:            $DATA_DIR  (back this directory up)"
echo "  Logs:            cerberus logs"
echo "  Update:          cerberus update"
if [ "$IS_PVE" -eq 1 ] && [ "$WITH_PROXMOX$WITH_MANAGEMENT$WITH_HELPERS" != "111" ]; then
  echo "  More:            ./install.sh --help  (--with-proxmox, --with-management, --with-helpers can be added later)"
elif [ "$IS_PVE" -eq 0 ]; then
  echo "  Next:            add your Proxmox server in the browser under Settings (README: First sign-in)"
fi
