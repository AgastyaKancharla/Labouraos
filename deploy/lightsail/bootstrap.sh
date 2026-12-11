#!/usr/bin/env bash
# Prepares the Lightsail server (Ubuntu). Safe to run on every deploy: each step checks
# first and does nothing when it is already done. Run by the GitHub workflow over SSH,
# as the normal login user (it uses sudo). It never prints a secret.
#
#   - 2 GB swap file (the server has 4 GB of memory)
#   - Docker Engine + Compose plugin from Docker's own apt repository
#   - Docker log rotation (10 MB x 5 files per container)
#   - automatic security updates (no automatic reboot)
#   - /opt/laboura/state and /opt/laboura/backups
#   - generated.env: random keys and the Redis password, made once, never printed
set -Eeuo pipefail

APP_DIR="${LABOURA_DIR:-/opt/laboura}"
export DEBIAN_FRONTEND=noninteractive

say() { printf '[bootstrap] %s\n' "$*"; }

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo -n"; fi
APT_GET="$SUDO apt-get -o DPkg::Lock::Timeout=600 -y -qq"

OWNER_USER="${SUDO_USER:-$(id -un)}"
OWNER_GROUP="$(id -gn "$OWNER_USER")"

# --- The server ---------------------------------------------------------------------
if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
fi
if [ "${ID:-}" != "ubuntu" ]; then
  say "This script is written for Ubuntu (found: ${ID:-unknown}). Stopping."
  exit 1
fi
if [ "$(uname -m)" != "x86_64" ]; then
  say "WARNING: the server is $(uname -m), but the image is built for x86_64 (amd64). It will not start."
fi

# --- Folders -------------------------------------------------------------------------
$SUDO mkdir -p "$APP_DIR" "$APP_DIR/state" "$APP_DIR/backups"
$SUDO chown "$OWNER_USER:$OWNER_GROUP" "$APP_DIR" "$APP_DIR/state" "$APP_DIR/backups"
chmod 700 "$APP_DIR/state" "$APP_DIR/backups"

# --- Swap (2 GB) ---------------------------------------------------------------------
if [ -z "$($SUDO swapon --show --noheadings 2>/dev/null)" ]; then
  free_kb="$(df --output=avail -k / | tail -1 | tr -d ' ')"
  if [ "$free_kb" -lt 6000000 ]; then
    say "WARNING: less than 6 GB free on the disk; not creating the swap file."
  else
    say "Creating a 2 GB swap file"
    $SUDO fallocate -l 2G /swapfile
    $SUDO chmod 600 /swapfile
    $SUDO mkswap /swapfile >/dev/null
    $SUDO swapon /swapfile
    if ! grep -qs '^/swapfile ' /etc/fstab; then
      echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
    fi
  fi
else
  say "Swap already on"
fi
if [ ! -f /etc/sysctl.d/99-laboura.conf ]; then
  # Use swap only when memory is nearly full.
  echo 'vm.swappiness=10' | $SUDO tee /etc/sysctl.d/99-laboura.conf >/dev/null
  $SUDO sysctl -q -p /etc/sysctl.d/99-laboura.conf >/dev/null || true
fi

# --- Docker Engine and the Compose plugin --------------------------------------------
if ! $SUDO docker compose version >/dev/null 2>&1; then
  say "Installing Docker (this takes a few minutes the first time)"
  $APT_GET update
  $APT_GET install ca-certificates curl gnupg
  $SUDO install -m 0755 -d /etc/apt/keyrings
  $SUDO curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  $SUDO chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
    | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null
  $APT_GET update
  $APT_GET install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  say "Docker already installed"
fi

# Log rotation for every container, written before the first container is created.
if ! grep -qs '"max-size"' /etc/docker/daemon.json 2>/dev/null; then
  say "Setting Docker log rotation"
  if [ -s /etc/docker/daemon.json ]; then
    $SUDO cp /etc/docker/daemon.json "/etc/docker/daemon.json.bak.$(date +%s)"
  fi
  $SUDO tee /etc/docker/daemon.json >/dev/null <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "live-restore": true
}
JSON
  $SUDO systemctl restart docker
fi
# Docker starts again by itself after a reboot.
$SUDO systemctl enable --now docker >/dev/null 2>&1

# --- Automatic security updates (no automatic reboot) ----------------------------------
if ! dpkg -s unattended-upgrades >/dev/null 2>&1; then
  say "Installing unattended-upgrades"
  $APT_GET update
  $APT_GET install unattended-upgrades
fi
$SUDO tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
$SUDO tee /etc/apt/apt.conf.d/52laboura-unattended >/dev/null <<'CONF'
// A kernel update waits for a planned reboot after 7 PM. Nothing reboots by itself.
Unattended-Upgrade::Automatic-Reboot "false";
CONF

# --- generated.env: random keys, made once, never printed ----------------------------
# Hex keys: 64 characters (the app needs at least 32) and no characters that need quoting.
# secrets.env (from the GitHub secret) is read after this file and wins: a key typed there
# replaces the one made here. Keys that must never change (PERMANENT_BAN_HASH_KEY,
# PAYOUT_ACCOUNT_KEY) belong in the secret before live; see docs/LIGHTSAIL_DEPLOY.md.
GEN="$APP_DIR/generated.env"
( umask 077; touch "$GEN" )
chmod 600 "$GEN"
ensure_key() {
  if ! grep -q "^$1=" "$GEN"; then
    ( umask 077; printf '%s=%s\n' "$1" "$(openssl rand -hex 32)" >> "$GEN" )
    say "Made $1 (not shown)"
  fi
}
for name in JWT_SECRET LOGIN_CODE_SECRET CALL_ROUTING_KEY PAYOUT_ACCOUNT_KEY \
            PERMANENT_BAN_HASH_KEY CUSTOMER_JWT_SECRET STAFF_BOOTSTRAP_SECRET REDIS_PASSWORD; do
  ensure_key "$name"
done
# The secret file may not exist yet on a very first run; deploy.sh needs it to exist.
( umask 077; touch "$APP_DIR/secrets.env" )

say "Done"
