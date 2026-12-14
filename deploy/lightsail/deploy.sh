#!/usr/bin/env bash
# Deploys one build of Laboura on this server. Runs ON the server, started by the GitHub
# workflow "Deploy to Lightsail" over SSH (docs/LIGHTSAIL_DEPLOY.md). Safe to run again.
#
#   deploy.sh deploy <image> <test|live>   pull, migrate, start, check, keep the last 3 builds
#   deploy.sh rollback <image|previous>    start an older build again (no migration)
#   deploy.sh status                       what is running
#
# It prints only statuses and names, never a setting's value. Files (all in /opt/laboura):
#   settings.<setup>.env  in git, no secrets      generated.env  made by bootstrap.sh
#   secrets.env           from the GitHub secret LIGHTSAIL_SECRETS_ENV
#   state/current, state/previous, state/current_setup, state/releases.log
#   state/LIVE            written at the first live deploy. While it exists the TEST setup
#                         can never start here again (test codes are shown on screen).
set -Eeuo pipefail

APP_DIR="${LABOURA_DIR:-/opt/laboura}"
STATE_DIR="$APP_DIR/state"
# The only Supabase project this server may use (Laboura Production). Its address,
# database addresses and keys must all belong to it. Same lock as db-migrate.yml.
EXPECTED_SUPABASE_REF="${LABOURA_SUPABASE_REF:-fztqamrrfxxmvmzojycn}"
HEALTH_WAIT_SECONDS="${LABOURA_HEALTH_WAIT:-150}"   # seconds to wait for /health/ready
START_WAIT_SECONDS="${LABOURA_START_WAIT:-120}"    # seconds to wait for /health

cd "$APP_DIR"

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo -n"; fi

say() { printf '[deploy] %s\n' "$*"; }
die() { printf '[deploy] STOPPED: %s\n' "$1" >&2; exit "${2:-1}"; }

IMAGE=""
SETUP=""

# docker compose with this deploy's image and setup. generated.env is read only to fill
# in ${REDIS_PASSWORD} in docker-compose.yml.
dc() {
  $SUDO env LABOURA_IMAGE="$IMAGE" LABOURA_SETUP="$SETUP" \
    docker compose --project-directory "$APP_DIR" --env-file "$APP_DIR/generated.env" \
    -f "$APP_DIR/docker-compose.yml" "$@"
}

read_state() { [ -f "$STATE_DIR/$1" ] && tr -d '\n' < "$STATE_DIR/$1" || true; }

# ---- secrets.env checks (names only; a value is never printed) ---------------------------
secret_value() { # NAME -> value without surrounding quotes
  local v
  v="$(grep -m1 "^$1=" secrets.env | cut -d= -f2- | tr -d '\r' || true)"
  v="${v#\"}"; v="${v%\"}"; v="${v#\'}"; v="${v%\'}"
  printf '%s' "$v"
}
has_secret() { [ -n "$(secret_value "$1")" ]; }

check_secrets_file() {
  [ -s secrets.env ] || die "secrets.env is empty. Add the GitHub secret LIGHTSAIL_SECRETS_ENV (docs/LIGHTSAIL_DEPLOY.md, step 4)."
  local bad
  bad="$(grep -nvE '^([[:space:]]*$|#|[A-Za-z_][A-Za-z0-9_]*=)' secrets.env | cut -d: -f1 | paste -sd, - || true)"
  [ -z "$bad" ] || die "LIGHTSAIL_SECRETS_ENV: line(s) $bad are not in the form NAME=value."

  # A line typed here wins over the settings file. So it may not repeat a name the settings
  # file fixes, and it may not switch the setup, a vendor mode or the process role.
  local name settings_names
  settings_names="$(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' "settings.$SETUP.env")"
  while IFS= read -r name; do
    case "$name" in
      LABOURA_SETUP|PROCESS_ROLE|NODE_ENV|PORT|*_PROVIDER_MODE)
        die "LIGHTSAIL_SECRETS_ENV may not set $name. It is fixed in settings.$SETUP.env." ;;
    esac
    if printf '%s\n' "$settings_names" | grep -qxF "$name"; then
      die "LIGHTSAIL_SECRETS_ENV sets $name, which settings.$SETUP.env already fixes. Remove that line from the secret."
    fi
  done < <(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' secrets.env)

  local missing=""
  for name in DATABASE_URL DIRECT_URL SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY; do
    has_secret "$name" || missing="$missing $name"
  done
  if [ "$SETUP" = live ]; then
    # Keys that must never change, and the ones the owner types, are held by the owner in the
    # secret (never only on this server); WhatsApp is the only way people get a code on live.
    for name in STAFF_BOOTSTRAP_SECRET PERMANENT_BAN_HASH_KEY PAYOUT_ACCOUNT_KEY \
                WHATSAPP_ACCESS_TOKEN WHATSAPP_PHONE_NUMBER_ID WHATSAPP_BUSINESS_ACCOUNT_ID \
                WHATSAPP_APP_SECRET WHATSAPP_VERIFY_TOKEN; do
      has_secret "$name" || missing="$missing $name"
    done
  fi
  [ -z "$missing" ] || die "LIGHTSAIL_SECRETS_ENV is missing:$missing"

  local dollar
  dollar="$(grep -n '\$' secrets.env | cut -d= -f1 | paste -sd, - || true)"
  [ -z "$dollar" ] || die "LIGHTSAIL_SECRETS_ENV contains a dollar sign in: $dollar. Docker would change it. Use a password without one."

  # The database and the file storage must be the SAME project, and the right one.
  local url ref
  url="$(secret_value SUPABASE_URL)"
  case "$url" in https://*.supabase.co|https://*.supabase.co/) ;; *) die "SUPABASE_URL must look like https://<project>.supabase.co" ;; esac
  ref="${url#https://}"; ref="${ref%%.*}"
  [ "$ref" = "$EXPECTED_SUPABASE_REF" ] || die "SUPABASE_URL is not the Laboura Production project. Stopping so no other project is touched."
  local db
  for name in DATABASE_URL DIRECT_URL; do
    db="$(secret_value "$name")"
    case "$db" in postgres://*|postgresql://*) ;; *) die "$name must start with postgresql://" ;; esac
    case "$db" in *"$EXPECTED_SUPABASE_REF"*) ;; *) die "$name is not for the Laboura Production project. Stopping." ;; esac
    case "$db" in *pooler.supabase.com*) ;; *) die "$name must be a pooler address (Supabase Connect, Session/Transaction pooler), not the Direct connection." ;; esac
    case "$db" in *sslmode=require*) ;; *) die "$name must end with ?sslmode=require (or &sslmode=require)." ;; esac
    case "$db" in *"[YOUR-PASSWORD]"*) die "$name still contains [YOUR-PASSWORD]. Put the database password in its place." ;; esac
  done
  case "$(secret_value DATABASE_URL)" in
    *:6543/*) case "$(secret_value DATABASE_URL)" in *pgbouncer=true*) ;; *) die "DATABASE_URL (port 6543) must contain pgbouncer=true." ;; esac ;;
    *) die "DATABASE_URL must be the Transaction pooler address (port 6543)." ;;
  esac
  case "$(secret_value DIRECT_URL)" in
    *:5432/*) ;;
    *) die "DIRECT_URL must be the Session pooler address (port 5432)." ;;
  esac
  say "Secret file: all required names are present and point at the Laboura Production project"
}

# ---- one-off checks inside the image ----------------------------------------------------
probe() { # PATH -> prints "<http status> <status> <failed>" and succeeds on HTTP 2xx
  dc exec -T web node -e '
    fetch("http://127.0.0.1:8080" + process.argv[1]).then(async (r) => {
      const t = await r.text(); let j = {};
      try { j = JSON.parse(t); } catch (e) { /* not JSON */ }
      console.log(r.status + " " + (j.status || "") + " " + (Array.isArray(j.failed) ? j.failed.join(",") : ""));
      process.exit(r.ok ? 0 : 1);
    }).catch(() => { console.log("no-answer"); process.exit(1); });' "$1"
}

customer_config_test_mode() { # prints true or false
  dc exec -T web node -e '
    fetch("http://127.0.0.1:8080/customer-api/v1/config").then((r) => r.json())
      .then((j) => console.log(String(j.otpTestMode))).catch(() => console.log("error"));'
}

database_is_empty_of_people() {
  local out
  # shellcheck disable=SC2016  # the script is JavaScript: nothing in it is for the shell
  out="$(dc run --rm --no-deps -T --entrypoint node migrate -e '
    const { PrismaClient } = require("@prisma/client");
    const p = new PrismaClient();
    (async () => {
      const bad = [];
      for (const t of ["CustomerAccount", "JobSeeker", "Business", "Payment"]) {
        const r = await p.$queryRawUnsafe("SELECT count(*)::int AS n FROM \"" + t + "\"");
        if (r[0].n > 0) bad.push(t + "=" + r[0].n);
      }
      console.log(bad.length ? "NOT_EMPTY " + bad.join(" ") : "EMPTY");
      await p.$disconnect();
    })().catch((e) => { console.error(String(e && e.message || e).split("\n").slice(-3).join(" | ")); console.log("CHECK_FAILED"); process.exit(2); });' 2>"$STATE_DIR/count.err" | tail -1 || true)"
  case "$out" in
    EMPTY) return 0 ;;
    NOT_EMPTY*) say "The database already holds records ($out)."; return 1 ;;
    *) say "Could not count the records in the database."
       # Reason only (connection addresses are masked): this log is public.
       tail -n 3 "$STATE_DIR/count.err" 2>/dev/null | sed -E 's#postgres(ql)?://[^ ]*#<address>#g' | cut -c1-300 | sed 's/^/[count] /' || true
       return 2 ;;
  esac
}

show_start_errors() { # a few error lines only, never the whole log (the repository is public)
  local svc
  for svc in web worker; do
    dc logs --no-color --tail 300 "$svc" 2>/dev/null \
      | grep -E 'Refusing to start|is required|must be|Error:|FATAL|failed to start' \
      | tail -n 4 | cut -c1-300 | sed "s/^/[$svc] /" || true
  done
}

wait_for() { # PATH, seconds -> 0 when the path answers 2xx in time
  local path="$1" limit="$2" waited=0 out=""
  while [ "$waited" -lt "$limit" ]; do
    if out="$(probe "$path" 2>/dev/null)"; then say "$path -> $out"; return 0; fi
    sleep 5; waited=$((waited + 5))
  done
  say "$path did not answer in time (last: ${out:-none})"
  return 1
}

# ---- the deploy ---------------------------------------------------------------------------
prune_images() {
  local repo keep_file
  repo="${IMAGE%:*}"
  keep_file="$(mktemp)"
  { read_state current; echo; read_state previous; echo; tac "$STATE_DIR/releases.log" 2>/dev/null | cut -f2 | awk '!s[$0]++' | head -3; } > "$keep_file"
  echo "$IMAGE" >> "$keep_file"
  # shellcheck disable=SC2086  # SUDO is "sudo -n" or empty: it must split into words
  $SUDO docker images --format '{{.Repository}}:{{.Tag}}' | grep -F "$repo:" \
    | grep -vxFf "$keep_file" | xargs -r $SUDO docker rmi >/dev/null 2>&1 || true
  $SUDO docker image prune -f >/dev/null 2>&1 || true
  rm -f "$keep_file"
}

go_back_to() { # start the previous build again after a failed deploy
  local prev="$1"
  if [ -n "$prev" ] && [ "$prev" != "$IMAGE" ]; then
    say "Going back to the previous build"
    IMAGE="$prev"
    if dc up -d --no-deps web worker caddy redis >/dev/null 2>&1 && wait_for /health "$START_WAIT_SECONDS"; then
      say "The previous build is running again"
    else
      say "WARNING: the previous build did not start either. Look at the server."
    fi
  else
    say "There is no earlier build. Stopping web and worker so nothing keeps restarting."
    dc stop web worker >/dev/null 2>&1 || true
  fi
}

cmd_deploy() {
  IMAGE="${1:-}"; SETUP="${2:-}"; local skip_migrate="${3:-}"
  [ -n "$IMAGE" ] || die "usage: deploy.sh deploy <image> <test|live>"
  case "$SETUP" in test|live) ;; *) die "setup must be test or live" ;; esac

  # 1. The lock: a test setup (codes on screen) may never run next to real data.
  if [ "$SETUP" = test ] && [ -f "$STATE_DIR/LIVE" ]; then
    die "This server has run the LIVE setup (state/LIVE exists). The test setup may never run here again. Nothing was changed." 3
  fi
  [ -f "settings.$SETUP.env" ] || die "settings.$SETUP.env is missing"
  grep -qx "LABOURA_SETUP=$SETUP" "settings.$SETUP.env" || die "settings.$SETUP.env does not say LABOURA_SETUP=$SETUP"
  [ -f generated.env ] || die "generated.env is missing: bootstrap.sh has not run"
  check_secrets_file
  if [ "$SETUP" = live ] && grep -qx 'CLOUDFLARE_ACCESS_ENFORCED=false' settings.live.env; then
    say "WARNING: Cloudflare Access is OFF on this live setup. Staff pages need only a password and an authenticator."
  fi

  local prev
  prev="$(read_state current)"
  say "Deploying $IMAGE as the $SETUP setup (running now: ${prev:-nothing})"

  # 2. Get the build.
  $SUDO docker pull "$IMAGE" >/dev/null || die "could not pull $IMAGE (is the GitHub login to ghcr.io done?)"

  # 3. Database changes first. If this fails nothing else was touched: the old build keeps running.
  if [ -z "$skip_migrate" ]; then
    say "Applying database changes (migrations only, never the seed)"
    if ! dc run --rm --no-deps -T migrate > "$STATE_DIR/migrate.out" 2>&1; then
      grep -E 'Error|P[0-9]{4}|Migration' "$STATE_DIR/migrate.out" | tail -n 5 | cut -c1-250 || true
      die "the database changes failed. The running build was not touched."
    fi
    tail -n 2 "$STATE_DIR/migrate.out" | cut -c1-200
  fi

  # 4. The first live deploy starts from a clean slate. No test record may reach live.
  if [ "$SETUP" = live ] && [ ! -f "$STATE_DIR/LIVE" ]; then
    local rc=0
    database_is_empty_of_people || rc=$?
    [ "$rc" -eq 0 ] || die "the first live deploy needs an empty database (no customers, job seekers, businesses or payments). Wipe the test records first: docs/LIGHTSAIL_DEPLOY.md, Monday." 4
    say "First live deploy: starting with an empty job queue"
    dc down --remove-orphans >/dev/null 2>&1 || true
    $SUDO docker volume rm laboura_redis_data >/dev/null 2>&1 || true
    touch "$STATE_DIR/LIVE"
    say "Wrote state/LIVE: the test setup can no longer run on this server"
  fi

  # 5. Start. Redis first (the app waits for it), then web and worker, then Caddy.
  say "Starting"
  if ! dc up -d --no-deps redis >/dev/null || ! dc up -d --no-deps web worker >/dev/null || ! dc up -d --no-deps caddy >/dev/null; then
    show_start_errors
    go_back_to "$prev"
    die "docker compose could not start the stack"
  fi

  # 6. Checks from inside the server, so they do not depend on DNS or the certificate.
  local ok=1
  wait_for /health "$START_WAIT_SECONDS" || ok=0
  [ "$ok" -eq 1 ] && { wait_for /health/ready "$HEALTH_WAIT_SECONDS" || ok=0; }
  if [ "$ok" -eq 1 ]; then
    local mode expect
    mode="$(customer_config_test_mode || true)"
    expect=false; [ "$SETUP" = test ] && expect=true
    if [ "$mode" = "$expect" ]; then
      say "Customer app config: otpTestMode=$mode (right for the $SETUP setup)"
    else
      say "Customer app config says otpTestMode=${mode:-unknown}, expected $expect for the $SETUP setup"
      ok=0
    fi
  fi
  if [ "$ok" -ne 1 ]; then
    show_start_errors
    go_back_to "$prev"
    die "the new build did not become healthy"
  fi

  # 7. Remember it. Keep the last 3 builds on disk.
  if [ -n "$prev" ] && [ "$prev" != "$IMAGE" ]; then printf '%s' "$prev" > "$STATE_DIR/previous"; fi
  printf '%s' "$IMAGE" > "$STATE_DIR/current"
  printf '%s' "$SETUP" > "$STATE_DIR/current_setup"
  printf '%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$IMAGE" "$SETUP" >> "$STATE_DIR/releases.log"
  prune_images
  say "DONE: $IMAGE is running as the $SETUP setup"
}

cmd_rollback() {
  local target="${1:-previous}"
  SETUP="$(read_state current_setup)"
  [ -n "$SETUP" ] || die "nothing has been deployed yet, so there is nothing to go back to"
  if [ "$target" = previous ]; then
    target="$(read_state previous)"
    [ -n "$target" ] || die "there is no previous build on record"
  fi
  say "Rolling back to $target (no database changes are run)"
  cmd_deploy "$target" "$SETUP" skip-migrate
}

cmd_status() {
  say "setup:    $(read_state current_setup)"
  say "image:    $(read_state current)"
  say "previous: $(read_state previous)"
  if [ -f "$STATE_DIR/LIVE" ]; then say "lock:     LIVE (the test setup can no longer start here)"; else say "lock:     none yet"; fi
  IMAGE="$(read_state current)"; SETUP="$(read_state current_setup)"
  if [ -n "$IMAGE" ]; then dc ps; fi
}

case "${1:-}" in
  deploy)   shift; cmd_deploy "$@" ;;
  rollback) shift; cmd_rollback "$@" ;;
  status)   cmd_status ;;
  *) die "usage: deploy.sh deploy <image> <test|live> | rollback <image|previous> | status" ;;
esac
