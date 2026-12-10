> **UPDATE (owner decision, 10 Dec 22:35 IST): tonight uses the existing Supabase project "Laboura Production" (free plan) for database AND storage, NOT the throwaway local Postgres or the aws-test-* buckets described below. He buys Supabase Pro on Fri 11 Dec. Everything else in this plan stands. Test accounts created tonight must be wiped before Monday.**

# Laboura on AWS Lightsail: plan for tonight's customer-app test and for Monday

Written Thu 10 Dec 2026, about 22:45 IST. Planner only: nothing was changed, pushed, merged or deployed. No secrets in this file.
Based on `main` after PR #375 is merged. Checked tonight over the read-only REST API: #375 is open, `mergeable: true`, `mergeable_state: clean`, head `b50c4fb`. The worktree I read is `6bbf91a` (origin/main before #375).

---

## 0. Short answer

- **Yes, the customer app can be tested tonight without buying a database.** Run Postgres as a throwaway container on the Lightsail box. Keep uploaded files in Supabase Storage, in four *temporary* buckets inside the existing free "Laboura Production" project.
- **Tonight runs as a test setup** (`LABOURA_SETUP=test`), with every vendor set to pretend (`mock`) and the code shown on screen (`CUSTOMER_OTP_TEST_MODE=on`). The live setup cannot sign anyone in tonight: Meta is still in review and the templates are not approved.
- **Monday's live setup is a separate, clean start:** Supabase Pro database, the real buckets, `LABOURA_SETUP=live`. Tonight's database volume is deleted first.
- The deploy design: one GitHub Actions button ("Deploy to Lightsail"), approved by the owner. It builds the image on GitHub, stores it in GHCR, then connects to the server over SSH and runs `docker compose` (Caddy for HTTPS, web, worker, Redis, plus Postgres tonight only). The owner never uses a terminal. Claude never sees a secret.
- **Honest timing:** this is about 2.5 to 3.5 hours of work end to end (PR, CI, secrets, DNS, first build). The customer test starts at about **01:00 to 02:00 IST**, not before 23:00. The infra PR lands after the 23:00 freeze, so it needs the owner's OK as an exception (decision 1).

---

## 1. Feasibility: running without a bought database

### Facts from the code

- **Postgres is required.** Prisma reads `DATABASE_URL` / `DIRECT_URL` (`prisma/schema.prisma` lines 15-19). There are 193 entries in `prisma/migrations/`, the newest `20261231000000_hr_letters_policies`.
- **The migrations run on plain Postgres.** CI applies every migration to a stock `postgres:17` service container (`.github/workflows/test.yml`, the "Deploy database migrations" step). Row level security is plain `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` with no policies. The only Supabase words in the migrations are comments (`20261115040000_enable_row_level_security`, `20261115130000_notifications`). No migration needs a Supabase role, so a local Postgres container works.
- **There is no disk fallback for uploads.** `src/common/storage/durable-storage.ts` (`assertDurableUploadStorage`) refuses to start any `NODE_ENV=production` process unless all four `*_STORAGE_MODE` settings are `supabase` and `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set. Any other mode keeps files in memory (`.env.example`: "anything else keeps them in memory (lost on restart)"). Both `src/main.ts` and `src/worker.ts` call this check. **So a Supabase project must exist for Storage, even tonight.**
- **Bucket names are settings.** `CANDIDATE_PHOTOS_BUCKET`, `BUSINESS_PHOTOS_BUCKET`, `AGREEMENTS_BUCKET` and `RECORDINGS_BUCKET` (`.env.example`) default to `candidate-photos` and so on. I found no code that creates buckets (`grep createBucket` finds nothing), so they are made by hand (docs/PRODUCTION_SETUP.md A3).
- **Running outside `NODE_ENV=production` would skip the storage, UIDAI and retired-ID checks.** I do not recommend it: it also changes the HTTPS rule for `PUBLIC_APP_URL` (`src/common/public-link.ts`) and other production behaviour, so the test would not match production.

### Options

**(a) Postgres + Redis as containers on the Lightsail box tonight. Storage in temporary buckets in the free "Laboura Production" Supabase project. (RECOMMENDED)**
- How: the `postgres:17-alpine` service runs under a compose profile `localdb`, with its own volume and no published port. The server generates its password; the owner never types it. Uploads go to four new private buckets in project `fztqamrrfxxmvmzojycn`, named `aws-test-candidate-photos`, `aws-test-business-photos`, `aws-test-agreements` and `aws-test-recordings`. The `*_BUCKET` settings point at them.
- Good:
  - The production database stays empty and clean. Test-mode accounts (signed in with codes shown on screen, so numbers are not proven) never enter it.
  - No paid service is needed.
  - It exercises the real box: Caddy, HTTPS, Redis, worker, migrations and health checks.
  - The real buckets (`candidate-photos` ...) stay empty. Making them now in the same project also does part of Monday's A3 early.
- Risks:
  - **All data from tonight is thrown away** on Monday (intended). Nothing moves later, so there is no data migration risk.
  - About 200-400 MB more RAM on a 4 GB box (fine, with swap).
  - One more thing to remove on Monday (profile `localdb` and its volume). The deploy script must refuse `localdb` once the live setup has run (see 3.6).
  - The free Supabase project pauses after about 7 days without activity (Supabase Free plan rule; not in the repo). That does not matter tonight.
  - Test selfies and ID photos land in the production *project*, in buckets that are deleted on Monday.
- Startup guards: they pass on the test setup (details in section 2). UIDAI pinning is skipped because `isTestSetup && !anyLiveVendor` (`src/modules/aadhaar-qr/uidai-certificates.ts` line 37) holds while every vendor is mock.

**(b) The empty free Supabase project for database and Storage tonight, upgraded to Pro before real data.**
- Good: the database never moves. Upgrading to Pro happens in place, with the same connection strings. `.github/workflows/db-migrate.yml` already exists, is locked to `fztqamrrfxxmvmzojycn`, and runs on `workflow_dispatch` in environment `productionnew`.
- Risks:
  - **Tonight's test-mode data lands in the production database.** It has to be removed before Monday, either with `npm run clear:test-data` (`scripts/clear-test-data.sh`, selective, "cannot be undone") or by resetting the schema. Both are risky writes to production the night before launch, against the rule "Claude never writes to the production database directly".
  - The Free plan has no daily backups (Pro does) and a 500 MB limit (Supabase plan facts, not in the repo).
  - The connection pooler has to be used, which it already is (`connection_limit=5`). Its direct address is IPv6-only on Free; the Lightsail instance is "dual-stack" per the handover, but the pooler addresses avoid the question.
  - It needs the GitHub secret `PRODUCTION_DIRECT_URL`. Whether it is already set is **unknowable from the repo**.
- Choose (b) only if the owner runs tonight in **live** mode and accepts everything created tonight as real data.

**(c) Other options:** a Lightsail managed database (~$15/month) or another hosted Postgres. Both are purchases, which the owner ruled out tonight. The test server's own Supabase project for Storage: it works technically, but it shares files with the test site, and the owner said not to touch the test setup. Not recommended.

**Recommendation: (a).**

---

## 2. Tonight's mode, sign-in, WhatsApp and Cloudflare

### What the startup guards need (verified in code)

| Guard (file) | Refuses when |
|---|---|
| `assertKnownProcessRole` (`src/common/process/process-role.ts`) | `PROCESS_ROLE` is not web / worker / all |
| `getPublicAppUrl` (`src/common/public-link.ts`) | `PUBLIC_APP_URL` is missing, or is not https in production |
| `assertDurableUploadStorage` (`src/common/storage/durable-storage.ts`) | production and any storage mode is not `supabase`, or a Supabase key is missing |
| `assertNoMockIdCheck` (`src/common/process/no-mock-id-check.ts`) | production and any `KYC_*` / `AADHAAR_QR_*` / `ID_CHECK_*` is set |
| `assertNoPretendSmsOnLive` / `assertNoPretendOtpOnLive` | `LABOURA_SETUP=live` and SMS / OTP mode is mock or unset |
| `assertStoreReviewLoginSafe` (`src/common/otp/store-review-login.ts`) | only one of `STORE_REVIEW_PHONE` / `STORE_REVIEW_CODE` is set, or the code is a weak pattern |
| `assertSafeRecipientsSafe` (`src/common/safe-recipients/safe-recipients.ts`) | `TEST_SAFE_RECIPIENTS` is set and the setup is not `test` |
| `assertUidaiCertificatesPinned` | production, and not (test setup with every vendor mock), and `UIDAI_CERT_FINGERPRINTS` is missing or does not match |
| `assertCustomerOtpTestModeSafe` / `assertHumanCheckSafe` (`customer-auth.module.ts` lines 24-25) | `CUSTOMER_OTP_TEST_MODE=on` without the test setup; `HUMAN_CHECK_PROVIDER_MODE=mock` on live |
| `CloudflareAccessVerifier.onModuleInit` | `CLOUDFLARE_ACCESS_ENFORCED=true` and the team domain or AUD is empty |
| Key length checks | `JWT_SECRET`, `LOGIN_CODE_SECRET`, `CALL_ROUTING_KEY`, `PAYOUT_ACCOUNT_KEY`, `PERMANENT_BAN_HASH_KEY`, `CUSTOMER_JWT_SECRET` shorter than 32 characters; the `.env.example` ban key is refused in production (AGENTS.md D11) |

### Sign-in in the customer app

- **The customer app has no Google sign-in screen.** `customer/app.config.js` says "Sign-in is by mobile number only (24 Nov): no Google or Apple sign-in". `signInWithGoogle` exists only in `customer/src/api/live.ts`, `mock.ts` and the tests; no screen calls it. The server endpoint exists (`POST /customer-api/v1/auth/google`, `src/modules/customer-account/customer-auth.controller.ts`), but tonight's test is **mobile + OTP only**. If the owner expects Google sign-in, that is a missing feature, not a setting.
- **The live setup tonight cannot deliver codes.** Live needs `OTP_PROVIDER_MODE=off`, `SMS_PROVIDER_MODE=off` and `WHATSAPP_PROVIDER_MODE=meta` (render.production.yaml). With Meta "in review" and the templates unapproved, every code fails with "Code not received on WhatsApp". The only way in on live is `STORE_REVIEW_PHONE` + `STORE_REVIEW_CODE`: **one** number with a fixed code, allowed on live, made for the store reviewers. Live mode would also need `UIDAI_CERT_FINGERPRINTS`, `HUMAN_CHECK_PROVIDER_MODE=none` and real WhatsApp keys.

### Recommended for tonight: the test setup, everything pretend

```
LABOURA_SETUP=test
CUSTOMER_OTP_TEST_MODE=on
OTP_PROVIDER_MODE=mock, SMS_PROVIDER_MODE=mock, WHATSAPP_PROVIDER_MODE=mock,
PAYMENT_PROVIDER_MODE=mock, TELEPHONY_PROVIDER_MODE=mock, CUSTOMER_PUSH_PROVIDER_MODE=mock
HUMAN_CHECK_PROVIDER_MODE=mock
CARD_PAYMENTS_ENABLED=false
CLOUDFLARE_ACCESS_ENFORCED=false
(no TEST_SAFE_RECIPIENTS, no UIDAI_CERT_FINGERPRINTS, no STORE_REVIEW_*)
```

- `customerOtpTestModeEnabled` (`src/common/customer-auth/customer-otp-test-mode.ts`) is true only with the test setup, the flag on, and OTP and SMS both mock. Every person then sees "Test mode code: ......" on screen, and nothing leaves the server.
- **Do not combine** `TEST_SAFE_RECIPIENTS` with real WhatsApp tonight:
  - Listed numbers would get a real WhatsApp that fails (templates unapproved).
  - Unlisted numbers get their code shown on screen (`heldCodeOnScreen`, safe-recipients.ts line 118).
  - That is no safer than plain test mode, and more confusing.
- **Public-server risk:** anyone who finds `app.laboura.in` can sign in as any number, because the code is on screen.
  - The data is throwaway and no message reaches a real person, so this is acceptable for one night.
  - It is **not** acceptable once real data exists. That is why the deploy script locks the box to live after the first live deploy (3.6).
  - The staff side is also in test mode: staff codes appear on screen through `otpTestModeEnabled`, but staff still need a password and an authenticator.
- **Leave `COMPANY_UPI_VPA` empty tonight.** Then the payment page says "UPI collection not configured" (health controller), and nobody can pay real money into the bank account from a test site.

**Alternative (only if the owner insists on live tonight):** `LABOURA_SETUP=live` with `STORE_REVIEW_PHONE` / `STORE_REVIEW_CODE` for one owner number, with option (b). This tests one identity only. Every other number fails sign-in. I do not recommend it tonight.

### Cloudflare Access tonight

- **What the code does:**
  - `CLOUDFLARE_ACCESS_ENFORCED` is read in `src/common/auth/cloudflare-access.verifier.ts` (startup: team domain and AUD required when `true`) and `src/modules/web-app/site-routing.middleware.ts` (`cloudflareAllows`).
  - It gates only the staff web *pages* (paths outside `PUBLIC_WEB_ROOTS`). It does not gate the API, `/customer-api`, `/p/...` or Laboura Field.
  - With `true` and no Cloudflare in front, every staff page answers 403, and `/` redirects to `/login`, which then answers 403. **Staff could not sign in at all.**
  - **No code forces `true` in production.** Only `render.production.yaml` and its spec (`src/jobs/deployment-config.spec.ts` "turns Cloudflare Access on from the first start", around line 654) require it.
- **laboura.in DNS is at Hostinger.** Access works only if traffic passes through Cloudflare, which means moving the nameservers to Cloudflare Free (docs/PRODUCTION_SETUP.md Part B, B1-B2). Keeping DNS at Hostinger and proxying only some names needs Cloudflare's Business plan (same section).
- **Tonight:** `CLOUDFLARE_ACCESS_ENFORCED=false`. Nothing breaks; the staff pages load, and every data call still needs a staff login with password and authenticator.
- **For Monday, the options:**
  1. Go live without it and add it in week 2. This was Claude's earlier call in `two-track-test-and-production-plan-2026-12-08.md`.
  2. Move the nameservers to Cloudflare this weekend. This changes `TRUST_PROXY_HOPS` to 2 and needs Caddy `trusted_proxies` set to Cloudflare's ranges.
  3. A Caddy-level stand-in on the staff paths: either an office IP allowlist (the office static IP is unknown) or HTTP basic auth (a shared password, weak).

  Recommendation: option 1 for Monday, option 2 in week 2.

---

## 3. Deploy design for Lightsail

### 3.1 Shape

```
Internet ──80/443──> caddy (auto HTTPS, Let's Encrypt)
                       ├─ app.laboura.in   ─┐
                       └─ field.laboura.in ─┴─> web:8080  (PROCESS_ROLE=web)
                     worker (PROCESS_ROLE=worker, `npm run start:worker`)
                     redis  (noeviction, AOF, volume)          — internal network only
                     postgres (profile `localdb`, tonight only) — internal network only
```

- One image for web and worker, the same image Render builds (`Dockerfile`: `npm ci --include=dev`, `prisma generate`, `npm run build`, so the API, web/dist and field/dist; `PORT=8080`). Web runs `npm run start:prod`, worker runs `npm run start:worker` (`package.json`).
- Host routing for `field.laboura.in` is done by the app from `FIELD_HOST` (site-routing middleware). Caddy passes the Host header through unchanged.
- **`TRUST_PROXY_HOPS=1`.** Caddy is the only proxy. By default Caddy ignores an incoming `X-Forwarded-For` unless `trusted_proxies` is set, and writes the client's address, so there is exactly one entry. Check it with `/health/proxy-check` (CEO only; `src/health/health.controller.ts`). It passes when `clientAddress` is `public` and hops ≤ `forwardedForEntries` (docs/PRODUCTION_SETUP.md Part H). With Cloudflare added later: hops = 2, plus Caddy `trusted_proxies`.

### 3.2 Where the image is built: GitHub (GHCR), not the server

- A server build of `npm run build` runs Nest + Vite (web) + an Expo web export (field) on 4 GB. That is slow (10-20 minutes) and competes for memory with the running app. A failed build on the box can also leave it half-updated.
- **GitHub Actions builds** the image and pushes `ghcr.io/agastyakancharla/labouraos:<commit sha>`. The server only pulls.
- The server logs in to GHCR **inside the deploy job** with that job's short-lived `GITHUB_TOKEN` (`permissions: packages: write` on build, `packages: read` for the pull). It logs out at the end, so no lasting GitHub credential stays on the server.

### 3.3 How a deploy is started: a GitHub Actions button (recommended)

`workflow_dispatch` with inputs `ref` (default `main`), `setup` (`test` | `live`) and `rollback_to` (optional sha). It uses environment **`productionnew`**, so it waits for the owner's **Approve** click. That environment is already used by `db-migrate.yml`. Whether it has required reviewers is **unknowable from the repo**: the API path is blocked here, so the owner checks in GitHub Settings → Environments.

Why not "a script typed in the Lightsail browser SSH": the owner has zero terminal knowledge, and any secret typed there would pass through whoever drives the terminal. The GitHub secret form is a web page he can fill in himself.

**GitHub secrets the owner adds (environment `productionnew`):**
- `LIGHTSAIL_SSH_KEY`: the private key of the instance's key pair. From Lightsail → Account → SSH keys → Default key, Mumbai → Download, opened in a text editor and pasted. **Unknown:** which key pair the instance was created with. If it was the default key, this works. If a custom key was made without being downloaded, add a new key with Claude's help through browser SSH, putting the *public* half only on the server.
- `LIGHTSAIL_SECRETS_ENV`: one secret, one `NAME=value` per line. Tonight it holds only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Monday adds the database URLs, WhatsApp, TeleCMI, Company and UPI values, and so on.
- Repository variable (not secret): `LIGHTSAIL_HOST=13.206.173.131`, and later `LIGHTSAIL_KNOWN_HOSTS`. Claude fills that in after the first run prints the host key fingerprint. The first run trusts the key once (TOFU); later runs check against the pinned value.

### 3.4 Settings in three layers (no secret in git)

On the server in `/opt/laboura/`, `chmod 600`, owned by `ubuntu`:
1. `settings.<setup>.env`: **in git**, non-secret modes and addresses. This follows how render.yaml commits `value:` lines.
2. `generated.env`: created **on the server** by `bootstrap.sh`, only if it does not exist. It uses `openssl rand -base64 48` with `umask 077` and never prints. It holds `JWT_SECRET`, `LOGIN_CODE_SECRET`, `CALL_ROUTING_KEY`, `PAYOUT_ACCOUNT_KEY`, `PERMANENT_BAN_HASH_KEY`, `CUSTOMER_JWT_SECRET`, `STAFF_BOOTSTRAP_SECRET`, `POSTGRES_PASSWORD` plus a matching local `DATABASE_URL` / `DIRECT_URL` (localdb only), and `REDIS_PASSWORD`.
3. `secrets.env`: written by the workflow from `LIGHTSAIL_SECRETS_ENV`, piped over SSH stdin, never echoed, never in logs. **It wins over the other two.**

Compose loads them in that order: `env_file: [settings.${SETUP}.env, generated.env, secrets.env]`.

- **Monday decision:** keys that must never change (`PERMANENT_BAN_HASH_KEY`, `PAYOUT_ACCOUNT_KEY`) should also live in the owner's password manager and in `LIGHTSAIL_SECRETS_ENV`. Kept only on the server, they are lost if the box and its snapshots are lost.
- **`STAFF_BOOTSTRAP_SECRET` problem:** the owner needs this value for `/setup`, and a server-generated value would need someone to read it from the server. So it should be **owner-made**, in `LIGHTSAIL_SECRETS_ENV` (decision 4).

### 3.5 Files to add to the repo

| Path | Contents (outline) |
|---|---|
| `deploy/lightsail/compose.yaml` | Services: `caddy` (`caddy:2`, ports 80/443, volumes `caddy_data`, `caddy_config`, mounts the Caddyfile); `web` (image `${LABOURA_IMAGE}`, `PROCESS_ROLE=web`, `WORKER_HEARTBEAT_CHECK=true`, `NODE_ENV=production`, no published port, healthcheck `node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"` because the slim image has no curl, `restart: unless-stopped`, `mem_limit` ~1.2g); `worker` (same image, `command: ["npm","run","start:worker"]`, `PROCESS_ROLE=worker`, `mem_limit` ~1g); `redis` (`redis:7-alpine`, `command: redis-server --maxmemory 512mb --maxmemory-policy noeviction --appendonly yes --appendfsync everysec --requirepass ${REDIS_PASSWORD}`, volume `redis_data`, healthcheck `redis-cli ping`); `postgres` (`postgres:17-alpine`, `profiles: [localdb]`, volume `pg_data`, small `shared_buffers`, healthcheck `pg_isready`); `migrate` (same image, `profiles: [tools]`, `command: ["npx","prisma","migrate","deploy"]`, run on demand). Every service gets logging `json-file`, `max-size: 10m`, `max-file: 5`. One internal network; only caddy publishes ports. `REDIS_HOST=redis`, `REDIS_PORT=6379`, `REDIS_TLS=false`. |
| `deploy/lightsail/Caddyfile` | `app.laboura.in, field.laboura.in { encode gzip; reverse_proxy web:8080 { health_uri /health } }`, a global `email` for Let's Encrypt (a non-secret address the owner picks), `servers { trusted_proxies static private_ranges }` **off** (comment explains Cloudflare later). No HSTS preload yet. |
| `deploy/lightsail/settings.test.env` | Tonight's values from section 2, plus `PUBLIC_APP_URL=https://app.laboura.in`, `FIELD_HOST=field.laboura.in`, `TRUST_PROXY_HOPS=1`, the four `*_STORAGE_MODE=supabase`, the four `*_BUCKET=aws-test-*`, `CUSTOMER_OTP_DAILY_LIMIT=3000`. |
| `deploy/lightsail/settings.live.env` | Mirrors the non-secret values of `render.production.yaml`: `LABOURA_SETUP=live`, `CUSTOMER_OTP_TEST_MODE=off`, `HUMAN_CHECK_PROVIDER_MODE=none`, `SMS_PROVIDER_MODE=off`, `OTP_PROVIDER_MODE=off`, `WHATSAPP_PROVIDER_MODE=meta`, `PAYMENT_PROVIDER_MODE=mock`, `CARD_PAYMENTS_ENABLED=false`, `TELEPHONY_PROVIDER_MODE=telecmi`, `CUSTOMER_PUSH_PROVIDER_MODE=mock`, `JWT_EXPIRES_IN=15m`, storage modes `supabase` with default bucket names, `UIDAI_CERT_FINGERPRINTS=<from the code, not secret>`, `TRUST_PROXY_HOPS=1`, `CLOUDFLARE_ACCESS_ENFORCED=false` (or true once Cloudflare is in front; decision 6). |
| `deploy/lightsail/bootstrap.sh` | Idempotent and safe to run on every deploy. Installs Docker Engine + the compose plugin from Docker's apt repo if missing. Creates a 2 GB `/swapfile` (`vm.swappiness=10`) if missing. Writes `/etc/docker/daemon.json` with log rotation. Makes sure `unattended-upgrades` is on for security updates (default on Ubuntu 24.04), with automatic reboot **off**. Creates `/opt/laboura/{releases,backups}`. Creates `generated.env` only if absent, never printing it. Enables `docker.service` at boot. |
| `deploy/lightsail/deploy.sh` | Runs on the server: `deploy.sh <image-tag> <setup>`. (1) Refuses `setup=test` or profile `localdb` if `/opt/laboura/LIVE` exists, and writes `LIVE` on the first live deploy. (2) `docker pull` the tag. (3) Before a migration with real data, a Lightsail snapshot or a Supabase backup is the safety net (manual on Monday; see 3.7). (4) `docker compose run --rm migrate`; if it fails, stop and leave the old version running. (5) `docker compose up -d --no-deps web worker caddy redis [postgres]` with the new `LABOURA_IMAGE`. (6) Poll `/health` until ok, then `/health/ready` until postgres, redis and the worker are ok (about 90 s). (7) On failure, start the previous tag again (from `releases.log`) and exit non-zero. (8) On success, append the tag to `releases.log` and remove local images other than the last 3. Prints only statuses, never settings. |
| `.github/workflows/deploy-lightsail.yml` | `on: workflow_dispatch` with inputs `ref`, `setup`, `rollback_to`. `concurrency: production-deploy` (no cancel). Job `build` (skipped on rollback): checkout ref, `docker/setup-buildx-action`, `docker/login-action` to GHCR, `docker/build-push-action` tagging `:<sha>` with a GHA cache. Job `deploy`, `environment: productionnew`: set up SSH from `LIGHTSAIL_SSH_KEY` and the host key, `scp` the `deploy/lightsail/*` files to `/opt/laboura/`, pipe `LIGHTSAIL_SECRETS_ENV` to `cat > secrets.env` with `umask 077`, run `bootstrap.sh`, `docker login ghcr.io` with the job token over stdin, run `deploy.sh <sha> <setup>`, `docker logout`. A final step curls `https://app.laboura.in/health` from the runner. |
| `src/jobs/lightsail-config.spec.ts` | CI guard in the style of `deployment-config.spec.ts`. Redis has `noeviction` and `appendonly`. Postgres is only under the `localdb` profile. Only caddy publishes ports. Web and worker run the same image with `PROCESS_ROLE` web/worker. No value in `settings.*.env` looks like a secret, and the secret names (JWT, keys, Supabase key, WhatsApp token...) never appear there. `settings.live.env` passes every startup check (reuse the "passes every start-up check of the live setup" test, around line 660). `settings.test.env` has `LABOURA_SETUP=test`. `TRUST_PROXY_HOPS=1`. The workflow is `workflow_dispatch` only and uses environment `productionnew`. |
| `docs/PRODUCTION_SETUP.md` (new section "Lightsail") | Click-by-click for the owner: add the two GitHub secrets, run and approve the workflow, add the Hostinger A records, open port 443, turn on snapshots, roll back. The old Render parts stay as the fallback. |

Optional: add the new setting names to `src/common/setting-names.spec.ts`, which today checks `.env.example` against `render.yaml` / `render.production.yaml` (line 48), so drift is caught.

### 3.6 Safety locks in the design

- **The test → live lock:** after one live deploy, `deploy.sh` refuses `setup=test` and `localdb`. A test-mode env, with codes on screen, can never run again next to real data.
- **Migrations are additive in the first month** (the owner's rule). Rollback is "start the previous image", which works because old code still fits the newer schema.
- **No `seed` ever:** only `prisma migrate deploy`, as in render.production.yaml.

### 3.7 Health, firewall, backups and upkeep

- **Health:** `/health` is the cheap liveness check (Docker healthcheck and Caddy `health_uri`). `/health/ready` checks Postgres + Redis + the worker heartbeat with `WORKER_HEARTBEAT_CHECK=true`; deploy.sh gates on it. `/health/proxy-check` is CEO-only and run by hand once.
- **Firewall (Lightsail networking):** open **TCP 443** (owner approval pending) and keep 80, needed for the Let's Encrypt HTTP-01 challenge and the redirect to https. Port 22 stays open, because GitHub's runners have no fixed addresses; Ubuntu on Lightsail allows key-only SSH (no passwords). Redis and Postgres publish no port.
- **Backups:**
  - **Lightsail automatic snapshots ON** (daily, owner click; roughly $0.05/GB-month, so a few dollars for 80 GB).
  - Redis: AOF on a volume. The queue can be rebuilt; the worker registers schedules again at start, and `/health/ready` shows `schedules` if one is missing.
  - Tonight's local Postgres: no backup (throwaway).
  - Monday: Supabase Pro daily backups, plus a manual snapshot before each release that changes the database (owner's rule).
  - Uploads: Supabase Storage. `BACKUP_SUPABASE_URL` stays empty until the second project is confirmed to exist.
- **Logs:** Docker json-file rotation, 10 MB × 5 per container. Read through `docker compose logs`; Claude reads them through browser SSH if needed.
- **Updates:** unattended security upgrades on, auto-reboot off. A kernel reboot is a planned step after 7 PM. Containers come back by themselves (`restart: unless-stopped`, docker enabled at boot); test this once tonight with a reboot.

---

## 4. Tonight's runbook

C = Claude can do it alone. O = only the owner. Times are rough.

| # | Who | Step | Time |
|---|---|---|---|
| 1 | O | Say yes to decision 1 (infra PR after the freeze) and decision 2 (test mode + local DB). | 2 min |
| 2 | O | Merge **#375** (Claude confirms its CI is green first). The Render test server auto-deploys `main`; that is expected. | 5 min + ~5 min test deploy |
| 3 | C | Write the files in 3.5 on a branch, run lint and tests locally, open the PR. The spec covers the safety rules. | 45-60 min |
| 4 | O (parallel with 3) | Lightsail → instance → Networking → **add rule HTTPS 443**. Turn **automatic snapshots on**. | 5 min |
| 5 | O (parallel) | Hostinger → laboura.in → DNS: add **A `app` → 13.206.173.131** and **A `field` → 13.206.173.131**, TTL 300. First check that no old `app` / `field` record exists (unknown from the repo); delete one if found. | 5 min (+5-30 min to spread) |
| 6 | O (parallel) | Supabase "Laboura Production" → Storage → create 4 **private** buckets `aws-test-candidate-photos`, `aws-test-business-photos`, `aws-test-agreements`, `aws-test-recordings`. Copy the Project URL and the service_role key into the password manager. | 10 min |
| 7 | O | GitHub → Settings → Environments → `productionnew` → add secrets `LIGHTSAIL_SSH_KEY` (from the Lightsail default-key download) and `LIGHTSAIL_SECRETS_ENV` (two lines: `SUPABASE_URL=...`, `SUPABASE_SERVICE_ROLE_KEY=...`). Check that "Required reviewers" includes him. Claude adds the variable `LIGHTSAIL_HOST` (not secret), or tells him where. | 10 min |
| 8 | C | When CI is green, show the PR summary. | 15-20 min of CI |
| 9 | O | Merge the infra PR ("merge it"). It changes only new files. The test server redeploys identical app code. | 2 min |
| 10 | C | Start "Deploy to Lightsail", `ref=main`, `setup=test`. | 1 min |
| 11 | O | Click **Approve** in GitHub. | 1 min |
| 12 | — | Build on GitHub (~10-15 min), then bootstrap on first run (Docker install, swap: ~5 min), migrations (~1-2 min), start. | ~20-25 min |
| 13 | C | Smoke checks (go/no-go below). Pin the host key variable. | 10 min |
| 14 | C | Start an EAS Android build with profile **`production-apk`**, which points at `https://app.laboura.in` (`customer/eas.json`). | 1 min + EAS queue/build 15-60 min |
| 15 | O | Install the APK on his phone and test (section 5). | 30-60 min |

The parallel steps (4-7) happen while Claude writes the PR. Earliest test start: about 01:00; realistic 01:30-02:00.

### Go / no-go before the owner tests

- [ ] `https://app.laboura.in/health` shows `status: ok` with a valid padlock (Let's Encrypt certificate issued).
- [ ] `https://field.laboura.in/` opens Laboura Field.
- [ ] `https://app.laboura.in/health/ready` shows `postgres: ok`, `redis: ok`, worker alive, no `schedules` error.
- [ ] `GET /customer-api/v1/config` shows `otpTestMode: true`, `smsCodes: false`, `googleSignIn: false`.
- [ ] The deploy log shows `PROCESS_ROLE=web: serving the API` and no "Refusing to start".
- [ ] A reboot of the instance (Lightsail "Reboot") brings everything back within about 3 minutes.
- [ ] `app.laboura.com` (test server) is unchanged and healthy.

No-go means stop and report, then roll back (below).

### Rollback for tonight

- A bad new version: rerun the workflow with `rollback_to=<previous sha>`. Tonight there is no previous one, so instead:
- **Take tonight down completely:** in the Lightsail console, **Stop instance** (owner, one click), or Claude runs `docker compose down` through browser SSH. Optionally delete the two Hostinger A records.
- Nothing on Render or the test server changes. The production Supabase database is untouched under option (a).

### What to test tonight

- Sign-in: mobile number, the code shown on screen, sign-out, sign back in (refresh token).
- Job seeker: registration steps, live selfie and ID photo upload (proves Supabase Storage from AWS), Aadhaar QR scan (the in-house check; UIDAI certificates load in production), profile, languages.
- Business: sign-up, shop location ("Locate me"), photos, vacancy flow as far as the app goes.
- Partner: sign-up. The "Send a lead" form shows only with `CUSTOMER_REFERRAL_LEADS=on` (off by default; decision 5).
- The `/p/...` link pages open inside the app (`linkPagesUrl` follows the API URL).
- Speed from Mumbai compared with the Singapore test server.

### What cannot be tested tonight

- Real WhatsApp or SMS codes and messages (Meta in review).
- Push notifications (`CUSTOMER_PUSH_PROVIDER_MODE=mock`, and no `google-services.json` in the build).
- Real ₹499 UPI payment and bank matching (UPI left empty on purpose).
- Card payments, calls (TeleCMI), and the human check (mock).
- Google or Apple sign-in (not in the app).
- Cloudflare Access, and the live-setup guards. Staff go-live checks (CEO setup, proxy check) can be rehearsed in the throwaway database if wanted.

### Monday switch (outline, for later)

1. Supabase Pro.
2. Run `db-migrate.yml` against Laboura Production.
3. The real 4 buckets plus the Data API off.
4. Delete the `aws-test-*` buckets.
5. Put the live secrets in `LIGHTSAIL_SECRETS_ENV`: the database pooler URLs, WhatsApp, TeleCMI, Company/UPI, `STAFF_BOOTSTRAP_SECRET`, and the fixed keys.
6. Delete `generated.env` keys that are now owner-held.
7. Deploy with `setup=live`. The script stops and removes `postgres` and the `pg_data` volume and Redis data, and writes `LIVE`.
8. Run the CEO setup and the proxy check.

---

## 5. The customer app tonight

- **The API address is fixed when the app is built,** from `EXPO_PUBLIC_API_URL` (`customer/app.config.js`, `customer/src/api/config.ts`). Profiles: `base`, `preview` and `development` → `https://app.laboura.com` (test server). `production` and **`production-apk`** → `https://app.laboura.in` (`customer/eas.json`).
- **Use `production-apk`:** an internal-distribution APK pointing at app.laboura.in. Claude can start it on EAS. Build time depends on the EAS queue and plan, which is **unknown** (free-plan queues can take an hour).
- **Not recommended:**
  - Expo Go needs a computer running `expo start`, and the owner works on a Chromebook with no terminal. The app also uses `expo-dev-client` and native modules.
  - An over-the-air update to the `preview` channel would move *every* preview install, including any testers on the test server, to AWS.
  - The customer web build is mock-only (`"web": "EXPO_PUBLIC_API_MODE=mock expo start --web"`).
- **What the owner does on his phone:**
  1. Open the EAS build link Claude sends.
  2. Download the APK.
  3. Allow "install unknown apps" for the browser if asked.
  4. If a Laboura test APK is already installed and the install says "App not installed", uninstall the old one first. Same package `com.laboura.app`; a lower version code or different channel can block an upgrade, and that is **unknown until tried**.
  5. Open the app, type his number, and use the code shown on screen.
- **Afterwards:** this APK's channel is `production`, so on Monday it keeps pointing at app.laboura.in, now the live setup. Tonight's accounts will be gone, and the app will ask for a real WhatsApp code. Fine for the owner; do not give this APK to anyone else.

---

## 6. Decisions needed from the owner (most important first)

1. **Lightsail files merge after the 23:00 freeze, as an infra-only exception?** Yes / No. *Recommend: Yes.* They add new files only, change no app code, and production still deploys only on his Approve.
2. **Tonight = test mode (codes on screen, nothing sent) on a throwaway database on the server, deleted before Monday?** A = test mode + local DB / B = live mode + the free Supabase database with one store-review number. *Recommend: A.*
3. **Merge #375 now?** Yes / No. *Recommend: Yes*, after Claude confirms CI is green. Nothing deploys to production without it.
4. **Who makes the permanent keys for Monday** (`STAFF_BOOTSTRAP_SECRET`, `PERMANENT_BAN_HASH_KEY`, `PAYOUT_ACCOUNT_KEY`, the JWT keys)? A = he makes them in his password manager and pastes them into the GitHub secret / B = the server makes them and they live only there (and in snapshots). *Recommend: A for Monday* (B is fine tonight; `STAFF_BOOTSTRAP_SECRET` must be A, because he has to type it).
5. **Open port 443 and turn on daily automatic snapshots (a few dollars a month) now?** Yes / No. *Recommend: Yes.*
6. **Monday without Cloudflare Access** (staff sign-in still needs a password + authenticator), with the move of laboura.in nameservers to Cloudflare in week 2? Yes / No. *Recommend: Yes.*
7. **Make temporary buckets `aws-test-*` in the "Laboura Production" Supabase project for tonight's photos, deleted Monday?** Yes / No. *Recommend: Yes.*
8. **Turn on the partner "Send a lead" form and the business "a worker left" report tonight for testing** (`CUSTOMER_REFERRAL_LEADS`, `CUSTOMER_WORKER_LEFT_REPORTS`)? Yes / No. *Recommend: No*, because the office software does not pick them up yet (`.env.example`).

---

## Unknowable from the repo (check, do not guess)

- Whether GitHub environment `productionnew` exists with required reviewers, and whether `PRODUCTION_DIRECT_URL` is set (API path blocked here).
- Which SSH key pair the Lightsail instance uses.
- Existing `app` / `field` DNS records at Hostinger.
- EAS build plan and queue time; whether a `production-apk` was built before and its version code.
- Whether the second (backup) Supabase project exists; Supabase plan limits are general Supabase facts, not from the repo.
- The office's fixed IP (only matters for a Caddy allowlist).
