#!/usr/bin/env bash
# Static checks of the Lightsail deploy files. No server, no secrets, no network.
# Run by the workflow before it builds anything, and by hand:  bash deploy/lightsail/check.sh
# It stops the deploy when a settings file drifts from the code or from render.production.yaml,
# when a secret-looking name or value sits in git, or when the compose file loses a safety rule.
set -Eeuo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
FAILS=0
fail() { printf 'CHECK FAILED: %s\n' "$*" >&2; FAILS=$((FAILS + 1)); }
ok() { printf 'ok: %s\n' "$*"; }

val() { # FILE NAME -> value of NAME= (first match), empty when absent
  grep -m1 "^$2=" "$1" | cut -d= -f2- || true
}
names() { sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' "$1"; }
render_value() { # NAME -> the fixed value of NAME in the first web service of render.production.yaml
  awk -v k="$1" '
    $0 ~ "- key: " k "$" { found = 1; next }
    found && /value:/ { v = $0; sub(/.*value: */, "", v); gsub(/"/, "", v); print v; exit }
    found && /- key:/ { exit }' "$ROOT/render.production.yaml"
}

TEST="$HERE/settings.test.env"
LIVE="$HERE/settings.live.env"

# ---- 1. Every line is NAME=value or a comment, and every name is a name the code reads --------------
for f in "$TEST" "$LIVE"; do
  base="$(basename "$f")"
  if grep -nvE '^([[:space:]]*$|#|[A-Za-z_][A-Za-z0-9_]*=[^[:space:]"'"'"'$]*$)' "$f" >/dev/null; then
    fail "$base: a line is not NAME=value (no spaces, quotes or dollar signs): $(grep -nvE '^([[:space:]]*$|#|[A-Za-z_][A-Za-z0-9_]*=[^[:space:]"'"'"'$]*$)' "$f" | cut -d: -f1 | paste -sd, -)"
  fi
  for n in $(names "$f"); do
    if ! grep -qE "^#? ?$n=" "$ROOT/.env.example"; then fail "$base: $n is not a setting in .env.example"; fi
    if printf '%s' "$n" | grep -qE '(SECRET|TOKEN|PASSWORD|SERVICE_ROLE|API_KEY|DATABASE_URL|DIRECT_URL|(^|_)KEY($|_))'; then
      fail "$base: $n looks like a secret name. Secrets go in the GitHub secret LIGHTSAIL_SECRETS_ENV, never in git."
    fi
  done
  if grep -qiE 'postgres(ql)?://|redis://|eyJ[A-Za-z0-9_-]{10,}|sbp_|sb_secret_' "$f"; then fail "$base: a secret-looking value"; fi
  for n in TEST_SAFE_RECIPIENTS STORE_REVIEW_PHONE STORE_REVIEW_CODE; do
    if [ -n "$(val "$f" "$n")" ]; then fail "$base: $n must not be set"; fi
  done
done
ok "settings files: names exist in .env.example, no secret names or values"

# ---- 2. The test setup: everything pretends --------------------------------------------------------
[ "$(val "$TEST" LABOURA_SETUP)" = test ] || fail "settings.test.env: LABOURA_SETUP must be test"
[ "$(val "$TEST" CUSTOMER_OTP_TEST_MODE)" = on ] || fail "settings.test.env: CUSTOMER_OTP_TEST_MODE must be on"
for n in OTP_PROVIDER_MODE SMS_PROVIDER_MODE WHATSAPP_PROVIDER_MODE PAYMENT_PROVIDER_MODE TELEPHONY_PROVIDER_MODE CUSTOMER_PUSH_PROVIDER_MODE HUMAN_CHECK_PROVIDER_MODE; do
  [ "$(val "$TEST" "$n")" = mock ] || fail "settings.test.env: $n must be mock"
done
[ -z "$(val "$TEST" UIDAI_CERT_FINGERPRINTS)" ] || fail "settings.test.env: no UIDAI_CERT_FINGERPRINTS in the test setup"
[ -z "$(val "$TEST" COMPANY_UPI_VPA)" ] || fail "settings.test.env: no COMPANY_UPI_VPA in the test setup"
[ "$(val "$TEST" CLOUDFLARE_ACCESS_ENFORCED)" = false ] || fail "settings.test.env: CLOUDFLARE_ACCESS_ENFORCED must be false (Cloudflare is not in front yet)"
ok "test setup: test mode on, every vendor mock"

# ---- 3. The live setup: the fixed values of render.production.yaml --------------------------------
[ "$(val "$LIVE" LABOURA_SETUP)" = live ] || fail "settings.live.env: LABOURA_SETUP must be live"
[ "$(val "$LIVE" CUSTOMER_OTP_TEST_MODE)" = off ] || fail "settings.live.env: CUSTOMER_OTP_TEST_MODE must be off"
[ "$(val "$LIVE" HUMAN_CHECK_PROVIDER_MODE)" != mock ] || fail "settings.live.env: HUMAN_CHECK_PROVIDER_MODE must not be mock on live"
for n in SMS_PROVIDER_MODE OTP_PROVIDER_MODE WHATSAPP_PROVIDER_MODE PAYMENT_PROVIDER_MODE TELEPHONY_PROVIDER_MODE CUSTOMER_PUSH_PROVIDER_MODE \
         CARD_PAYMENTS_ENABLED HUMAN_CHECK_PROVIDER_MODE PUBLIC_APP_URL FIELD_HOST JWT_EXPIRES_IN CUSTOMER_OTP_DAILY_LIMIT \
         CANDIDATE_PHOTO_STORAGE_MODE BUSINESS_PHOTO_STORAGE_MODE AGREEMENT_STORAGE_MODE RECORDING_STORAGE_MODE; do
  want="$(render_value "$n")"
  [ -n "$want" ] || { fail "render.production.yaml: could not read $n"; continue; }
  [ "$(val "$LIVE" "$n")" = "$want" ] || fail "settings.live.env: $n is '$(val "$LIVE" "$n")' but render.production.yaml has '$want'"
done
# The two files must carry the same names, apart from the UIDAI pinning (live only).
diff <(names "$TEST" | sort) <(names "$LIVE" | grep -vx UIDAI_CERT_FINGERPRINTS | sort) >/dev/null \
  || fail "settings.test.env and settings.live.env do not define the same names (only UIDAI_CERT_FINGERPRINTS may differ)"
for n in CANDIDATE_PHOTOS_BUCKET:candidate-photos BUSINESS_PHOTOS_BUCKET:business-photos AGREEMENTS_BUCKET:agreements RECORDINGS_BUCKET:recordings; do
  for f in "$TEST" "$LIVE"; do
    [ "$(val "$f" "${n%%:*}")" = "${n##*:}" ] || fail "$(basename "$f"): ${n%%:*} must be ${n##*:}"
  done
done
# UIDAI: the line must list exactly the certificates in the code (the live server refuses to start otherwise).
want_fp="$(for c in "$ROOT"/src/modules/aadhaar-qr/certs/*.pem; do openssl x509 -in "$c" -noout -fingerprint -sha256 | sed 's/.*=//'; done | sort | paste -sd, -)"
have_fp="$(val "$LIVE" UIDAI_CERT_FINGERPRINTS | tr ',' '\n' | sort | paste -sd, -)"
if [ -z "$want_fp" ] || [ "$want_fp" != "$have_fp" ]; then fail "settings.live.env: UIDAI_CERT_FINGERPRINTS does not match the certificates in src/modules/aadhaar-qr/certs"; fi
ok "live setup: matches render.production.yaml, UIDAI fingerprints match the certificates"

# ---- 4. Both setups: one proxy (Caddy), the right addresses ----------------------------------------
for f in "$TEST" "$LIVE"; do
  [ "$(val "$f" TRUST_PROXY_HOPS)" = 1 ] || fail "$(basename "$f"): TRUST_PROXY_HOPS must be 1 (Caddy is the only proxy)"
  [ "$(val "$f" CLOUDFLARE_ACCESS_ENFORCED)" = false ] || fail "$(basename "$f"): CLOUDFLARE_ACCESS_ENFORCED must be false until Cloudflare is in front (then update this check)"
done
if ! { grep -q 'app.laboura.in' "$HERE/Caddyfile" && grep -q 'field.laboura.in' "$HERE/Caddyfile"; }; then fail "Caddyfile must serve app.laboura.in and field.laboura.in"; fi
ok "proxy hops and addresses"

# ---- 5. docker-compose.yml: the safety rules --------------------------------------------------------
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  cp "$HERE/docker-compose.yml" "$HERE/Caddyfile" "$TEST" "$LIVE" "$TMP/"
  : > "$TMP/secrets.env"
  printf 'REDIS_PASSWORD=check-only\n' > "$TMP/generated.env"
  for setup in test live; do
    JSON="$(LABOURA_IMAGE=ghcr.io/example/app:check LABOURA_SETUP=$setup docker compose --project-directory "$TMP" --env-file "$TMP/generated.env" -f "$TMP/docker-compose.yml" --profile tools config --format json 2>&1)" \
      || { fail "docker compose config ($setup): $(printf '%s' "$JSON" | head -3)"; continue; }
    q() { printf '%s' "$JSON" | jq -r "$1"; }
    [ "$(q '.services | keys | sort | join(",")')" = "caddy,migrate,redis,web,worker" ] || fail "compose ($setup): services must be exactly caddy, migrate, redis, web, worker (no database container: the database is Supabase)"
    [ "$(q '[.services | to_entries[] | select(.value.ports != null) | .key] | join(",")')" = caddy ] || fail "compose ($setup): only caddy may publish ports"
    q '.services.redis.command | join(" ")' | grep -q -- '--maxmemory-policy noeviction' || fail "compose ($setup): redis must be noeviction"
    q '.services.redis.command | join(" ")' | grep -q -- '--appendonly yes' || fail "compose ($setup): redis must use appendonly"
    [ "$(q '.services.web.environment.PROCESS_ROLE')" = web ] || fail "compose ($setup): web must be PROCESS_ROLE=web"
    [ "$(q '.services.worker.environment.PROCESS_ROLE')" = worker ] || fail "compose ($setup): worker must be PROCESS_ROLE=worker"
    [ "$(q '.services.web.image')" = "$(q '.services.worker.image')" ] || fail "compose ($setup): web and worker must run the same image"
    [ "$(q '.services.web.environment.WORKER_HEARTBEAT_CHECK')" = true ] || fail "compose ($setup): web needs WORKER_HEARTBEAT_CHECK=true"
    [ "$(q '[.services[] | select(.logging.options."max-size" == "10m")] | length')" = 5 ] || fail "compose ($setup): every service needs log rotation"
  done
  ok "docker compose config (test and live): services, ports, Redis, roles, logs"
else
  echo "skipped: docker compose is not installed here (the workflow runs this part)"
fi
# The compose file starts node directly; it must stay the same as the npm scripts.
[ "$(jq -r '.scripts["start:prod"]' "$ROOT/package.json")" = "node dist/main" ] || fail "package.json start:prod is no longer 'node dist/main': update docker-compose.yml"
[ "$(jq -r '.scripts["start:worker"]' "$ROOT/package.json")" = "node dist/worker" ] || fail "package.json start:worker is no longer 'node dist/worker': update docker-compose.yml"

# ---- 6. The workflow --------------------------------------------------------------------------------
WF="$ROOT/.github/workflows/deploy-lightsail.yml"
grep -q '^  workflow_dispatch:' "$WF" || fail "deploy-lightsail.yml must start only by hand (workflow_dispatch)"
if sed -n '/^on:/,/^[a-z]/p' "$WF" | grep -qE '^  (push|pull_request|schedule|release):'; then fail "deploy-lightsail.yml must not start by itself"; fi
grep -q 'environment: productionnew' "$WF" || fail "deploy-lightsail.yml must use environment productionnew (the owner's Approve click)"
ok "workflow: by hand only, behind the approval"

if [ "$FAILS" -gt 0 ]; then printf '\n%s check(s) failed.\n' "$FAILS" >&2; exit 1; fi
echo "All checks passed."
