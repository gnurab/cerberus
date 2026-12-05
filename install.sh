#!/usr/bin/env bash
# Cerberus installer for Debian 12/13 and Proxmox VE 8/9.
#
# Builds Cerberus from this source tree and installs it as a systemd service.
# Run as root from the repository root:
#
#   ./install.sh                      # server on 0.0.0.0:7655
#   ./install.sh --bind 127.0.0.1 --public-url https://cerberus.example.org
#   ./install.sh --with-helpers       # also install the root helpers (Proxmox host only)
#   ./install.sh --update             # rebuild and replace the binary, keep all data
#   ./install.sh --uninstall          # remove service and binary, keep the data directory
#
# Nothing here touches existing data in the data directory.
set -euo pipefail

GO_VERSION="1.26.11"
NODE_VERSION="24.23.0"

PREFIX="/opt/cerberus"
DATA_DIR="/etc/cerberus"
PORT="7655"
BIND="0.0.0.0"
PUBLIC_URL=""
TRUSTED_PROXIES=""
WITH_HELPERS=0
MODE="install"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CACHE="${CERBERUS_BUILD_CACHE:-/var/cache/cerberus-build}"
UNIT_DIR="/etc/systemd/system"

usage() {
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
  cat <<USAGE

Options:
  --prefix DIR           install prefix (default $PREFIX)
  --data-dir DIR         data directory (default $DATA_DIR)
  --port N               listening port (default $PORT)
  --bind ADDR            listening address (default $BIND; use 127.0.0.1 behind a reverse proxy)
  --public-url URL       public URL used in links and notifications
  --trusted-proxies CIDR comma-separated proxy CIDRs (default 127.0.0.1/32 when --bind is loopback)
  --with-helpers         install cerberus-collect and cerberus-ssh (needs Proxmox VE, python3)
  --update               rebuild + replace the binary only
  --uninstall            stop and remove the service and binary (data is kept)
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --prefix) PREFIX="$2"; shift 2 ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --bind) BIND="$2"; shift 2 ;;
    --public-url) PUBLIC_URL="$2"; shift 2 ;;
    --trusted-proxies) TRUSTED_PROXIES="$2"; shift 2 ;;
    --with-helpers) WITH_HELPERS=1; shift ;;
    --update) MODE="update"; shift ;;
    --uninstall) MODE="uninstall"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run this installer as root"
command -v systemctl >/dev/null || die "systemd is required"
case "$PORT" in ''|*[!0-9]*) die "--port must be a number" ;; esac
case "$PREFIX" in /?*) ;; *) die "--prefix must be an absolute path" ;; esac
case "$DATA_DIR" in /?*) ;; *) die "--data-dir must be an absolute path" ;; esac

if [ "$MODE" = "uninstall" ]; then
  say "Stopping and removing the Cerberus service"
  for u in cerberus.service cerberus-collect.timer cerberus-collect.service cerberus-ssh.path cerberus-ssh.service; do
    systemctl disable --now "$u" 2>/dev/null || true
    rm -f "$UNIT_DIR/$u"
  done
  rm -f "$UNIT_DIR/cerberus.service.d/10-local.conf"
  rmdir "$UNIT_DIR/cerberus.service.d" 2>/dev/null || true
  rm -f /usr/local/sbin/cerberus-collect /usr/local/sbin/cerberus-ssh /usr/local/bin/cerberus
  rm -f "${PREFIX:?}/bin/cerberus"
  systemctl daemon-reload
  say "Done. Your data is still in $DATA_DIR (delete it yourself if you no longer need it)."
  exit 0
fi

case "$(uname -m)" in
  x86_64) GOARCH=amd64; NODEARCH=x64 ;;
  aarch64) GOARCH=arm64; NODEARCH=arm64 ;;
  *) die "unsupported CPU architecture: $(uname -m)" ;;
esac

[ -f "$SRC/go.mod" ] && [ -d "$SRC/frontend-modern" ] || die "run install.sh from the Cerberus source tree"

say "Installing build prerequisites"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates tar xz-utils >/dev/null

mkdir -p "$CACHE"
version_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" = "$2" ]; }

GO_BIN="$(command -v go || true)"
if [ -z "$GO_BIN" ] || ! version_ge "$("$GO_BIN" env GOVERSION | sed 's/^go//')" "${GO_VERSION%.*}"; then
  if [ ! -x "$CACHE/go/bin/go" ]; then
    say "Downloading Go $GO_VERSION"
    curl -fsSL "https://go.dev/dl/go${GO_VERSION}.linux-${GOARCH}.tar.gz" | tar -xz -C "$CACHE"
  fi
  export PATH="$CACHE/go/bin:$PATH"
fi

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ] || ! version_ge "$("$NODE_BIN" -v | sed 's/^v//')" "22.0.0"; then
  if [ ! -x "$CACHE/node/bin/node" ]; then
    say "Downloading Node.js $NODE_VERSION"
    mkdir -p "$CACHE/node"
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${NODEARCH}.tar.xz" \
      | tar -xJ -C "$CACHE/node" --strip-components=1
  fi
  export PATH="$CACHE/node/bin:$PATH"
fi
export GOCACHE="$CACHE/gocache" GOPATH="$CACHE/gopath" GOFLAGS="-buildvcs=false"

say "Building the web interface (this takes a few minutes)"
cd "$SRC/frontend-modern"
npm ci --no-audit --no-fund --loglevel=error
npm run build

say "Building the server"
cd "$SRC"
VERSION="$(cat VERSION)"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo cerberus)"
LDFLAGS="$(./scripts/release_ldflags.sh server --version "$VERSION" \
  --build-time "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --git-commit "$COMMIT")"
CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o "$CACHE/cerberus" ./cmd/pulse

say "Installing to $PREFIX"
getent group cerberus >/dev/null || groupadd --system cerberus
getent passwd cerberus >/dev/null || useradd --system --gid cerberus --home-dir "$PREFIX" --shell /usr/sbin/nologin cerberus
install -d -o cerberus -g cerberus -m 750 "$PREFIX"
install -d -o root -g cerberus -m 750 "$PREFIX/bin"
install -d -o cerberus -g cerberus -m 700 "$DATA_DIR"
install -o root -g cerberus -m 750 "$CACHE/cerberus" "$PREFIX/bin/cerberus"

# Small wrapper so that `cerberus bootstrap-token` works from a root shell.
cat > /usr/local/bin/cerberus <<WRAP
#!/bin/sh
export PULSE_DATA_DIR="$DATA_DIR"
exec "$PREFIX/bin/cerberus" "\$@"
WRAP
chmod 755 /usr/local/bin/cerberus

if [ "$MODE" = "update" ] && [ -f "$UNIT_DIR/cerberus.service" ]; then
  systemctl restart cerberus.service
  say "Cerberus $VERSION rebuilt and restarted."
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
fi

if [ "$WITH_HELPERS" -eq 1 ]; then
  command -v pct >/dev/null || die "--with-helpers needs a Proxmox VE host (pct not found)"
  say "Installing root helpers (cerberus-collect, cerberus-ssh)"
  apt-get install -y -qq python3 >/dev/null
  install -m 755 "$SRC/contrib/helpers/cerberus-collect" /usr/local/sbin/cerberus-collect
  install -m 755 "$SRC/contrib/helpers/cerberus-ssh" /usr/local/sbin/cerberus-ssh
  install -m 644 "$SRC/contrib/systemd/cerberus-collect.service" "$SRC/contrib/systemd/cerberus-collect.timer" \
    "$SRC/contrib/systemd/cerberus-ssh.service" "$SRC/contrib/systemd/cerberus-ssh.path" "$UNIT_DIR/"
  install -d -o cerberus -g cerberus -m 700 "$DATA_DIR/ssh-queue"
  [ -f /etc/cerberus-ssh.json ] || install -m 600 "$SRC/contrib/examples/cerberus-ssh.json" /etc/cerberus-ssh.json
fi

systemctl daemon-reload
systemctl enable --now cerberus.service
if [ "$WITH_HELPERS" -eq 1 ]; then
  systemctl enable --now cerberus-collect.timer cerberus-ssh.path
fi

for _ in $(seq 1 30); do
  curl -fsS -o /dev/null "http://127.0.0.1:$PORT/api/health" 2>/dev/null && break
  sleep 1
done
curl -fsS -o /dev/null "http://127.0.0.1:$PORT/api/health" \
  || die "the service did not come up — see: journalctl -u cerberus -n 50"

HOSTIP="$(hostname -I 2>/dev/null | awk '{print $1}')"
say "Cerberus $VERSION is running."
echo
echo "  Open:            ${PUBLIC_URL:-http://${HOSTIP:-localhost}:$PORT}"
echo "  First login:     run 'cerberus bootstrap-token' and paste the token in the browser"
echo "  Settings:        $DROPIN"
echo "  Data:            $DATA_DIR"
echo "  Logs:            journalctl -u cerberus -f"
if [ "$WITH_HELPERS" -ne 1 ]; then
  echo "  Host management: see README (manage.json, --with-helpers)"
fi
