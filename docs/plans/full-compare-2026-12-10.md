# Full compare: code on main vs test server (Render) vs tonight's AWS production deploy

Audit date: Thu 10 Dec 2026, about 23:45-00:30 IST. Read-only. No change was made on GitHub, Render, AWS, Supabase or Chrome. No secret value was read or printed.
Repo state audited: `origin/main` = `5268479` "Add AWS Lightsail deploy files (infra only) (#377)".

---

## (A) Verdict in plain language

**The code is in line. The servers are not set up yet: nothing has been installed on AWS and the production database is still empty.** The test server on Render runs exactly the same code as `main`. The new production deploy button builds that same code into one package (staff software, Laboura Field web app, link pages, customer-app server). So on the code side nothing is missing. But GitHub shows the "Deploy to Lightsail" button has **never been run** (0 runs), and neither has "Database tables (production)" (0 runs). So tonight nothing was actually "pushed" to the AWS server or to the Supabase production database. Both are still empty, waiting for the owner's secrets, DNS records and one Run + Approve click. When that first deploy does run, the production database will get every table, but some settings will be **old and wrong** (the prices from early November, see C1). The CEO must correct them by hand before any real record goes in.

### Code
- The Render test server (`laboura-test-jei0`, auto-deploys `main`) is **live on `5268479`**, the same commit as `origin/main` HEAD (deploy `dep-dcdekj3tqb8s738g3uvg`, finished 18:12 UTC). There is no gap between `main` and the test server.
- The old Render service `Labouraos` last deployed `75d6546` on 13 Nov, and that deploy failed (`update_failed`). It is stale and unused. Delete it or ignore it (owner decision).
- What the Lightsail image builds: `npm run build` = `nest build` (API `dist/main`, worker `dist/worker`, UIDAI certificates copied by `nest-cli.json` assets) + `web/dist` (staff consoles + `/p/` pages) + `field/dist` and `field/dist-root` (Laboura Field at `/field` and at the root of `field.laboura.in`). These are `Dockerfile:22`, `package.json:7` and `field/package.json:13-15`. This is the same build Render runs (Render runs it without Docker).
- Not on `main` (still open): #346 (WhatsApp reminders, merges cleanly, has one additive migration), #295 (customer app v3 business/partner, **superseded**: 10 add/add conflicts with screens already on main), #197 (Field sort-off, stale since 26 Nov, 2 conflicts), #153 (security hardening, stale since 16 Nov, history unrelated to main). The other ~360 remote branches that look "ahead" were squash-merged, verified through the closed-PR list. Only `customer/experience-needed` (#187) was closed unmerged, and it is superseded.
- CI on `5268479` was still running when checked ("Customer app" passed; "test" in progress). The previous `main` (`f633dd6`) was green.

### Database
- All **192 migrations apply cleanly in order to an empty Postgres**. I verified this tonight on a throwaway local PostgreSQL 16 by applying every `migration.sql` in name order (192/192, no error). CI applies them on `postgres:17` (`.github/workflows/test.yml:14-15, 66-70`). Row level security ended up ON on every public table (0 tables without it).
- `deploy.sh` runs `npx prisma migrate deploy` in a one-off `migrate` container (`docker-compose.yml` service `migrate`, `deploy.sh:228-236`) **before** starting the app. Prisma uses `directUrl = env("DIRECT_URL")` (`prisma/schema.prisma:18`), and `deploy.sh:101-116` requires DIRECT_URL to be a Supabase **pooler** address on **port 5432** (Session pooler) and DATABASE_URL to be port 6543 with `pgbouncer=true`. So the right URL is used.
- **The production database is still empty.** Neither the deploy workflow nor `db-migrate.yml` has ever run (GitHub API: 0 runs each).
- After migrations, an empty database has: 1 `PricingPolicy` row **with OLD money values**, 16 trades, 38 Bengaluru areas, and nothing else. No staff, holidays, company plan or statutory rates. HR letter templates and policies are created by the app itself on start. Details are in section C.

### Server
- AWS Lightsail `laboura-production` (Mumbai, 13.206.173.131) exists and ports 22/80/443 are open (handover update 12). **Nothing is installed on it yet** (the deploy has never run).
- The compose stack (`deploy/lightsail/docker-compose.yml`) runs caddy (HTTPS for `app.laboura.in` and `field.laboura.in`), web (`node dist/main`, `PROCESS_ROLE=web`), worker (`node dist/worker`, `PROCESS_ROLE=worker`), redis (noeviction, appendonly, password) and an on-demand migrate container. That covers everything the staff side needs. There are no cron jobs outside the app: every scheduled job is a BullMQ scheduler started by the worker and put back by `JobScheduleKeeper`, so nothing exists only on Render.
- **One real difference:** Render's test server is a single free web service (`npm run start:prod`, build command includes `migrate:deploy`) with no separate worker service. Lightsail runs a separate worker, which is the design in `render.yaml`. I could not check which `PROCESS_ROLE` the Render test server uses, because that would mean reading its env vars.
- The 7 follow-up fixes from tonight's review are **not done** (section D, group G1). None of them blocks a first test deploy.

---

## (B) Item table

| Item | On main? | On test server (Render)? | Installed by tonight's deploy? | Gap / what to do |
|---|---|---|---|---|
| API `dist/main` (staff + customer API `/customer-api/v1`, `/p/` pages, health) | Yes | Yes (5268479) | Will be, on first run (not run yet) | Owner runs the deploy (secrets + DNS first) |
| Worker `dist/worker`, all BullMQ jobs | Yes | Yes (in-process; role unverified) | Will be (separate `worker` container) | None. `/health/ready` checks the worker heartbeat (`WORKER_HEARTBEAT_CHECK=true`) |
| Staff web `web/dist` | Yes | Yes | Will be (built in image) | None |
| Laboura Field web `field/dist` + `field/dist-root` at field.laboura.in | Yes | Yes (`/field`) | Will be. Caddy serves both hosts, app picks by `FIELD_HOST=field.laboura.in` | Hostinger A record `field` -> 13.206.173.131 must exist before the deploy |
| UIDAI certificates | Yes | Yes | Yes (nest assets). Live fingerprints in `settings.live.env:56` | Owner checks them against UIDAI on Monday |
| Database tables (192 migrations) | Yes | Yes (applied at build) | Will be applied by `deploy.sh` step 3 | Verified to apply cleanly on empty PG16. CI uses PG17 |
| PricingPolicy current values (15%, GST 0, ₹150, ₹0) | Values only in `prisma/seed.ts:129-137` (dev-only) | Set by hand on test (per PRODUCTION_SETUP F1) | **NO**: migration row has 50% / 18% GST / ₹200 / ₹200 | CEO sets them at `/ceo/pricing` before any real record (C1) |
| First CEO account | Code yes (`/setup`, `staff.service.ts:243`) | Exists on test | **NO** staff rows | Owner adds `STAFF_BOOTSTRAP_SECRET` to `LIGHTSAIL_SECRETS_ENV`. The copy `bootstrap.sh:131` generates sits only on the server and the owner cannot read it |
| WhatsApp templates | In code/docs (`docs/whatsapp-templates.md`), not DB | n/a | n/a (test setup is all mock) | Meta approval pending. Live needs the 5 WhatsApp secrets (`deploy.sh:84-88`) |
| TeleCMI calling | Yes | Unknown (env not read) | Test setup: mock. Live: `telecmi`, but no TELECMI_* keys yet | Add `TELECMI_APP_ID/SECRET/AGENTS/WEBHOOK_KEY` before Monday. Check whether `TELECMI_PLATFORM=chub` is needed (C, env list) |
| File storage (Supabase, 4 buckets) | Yes | Yes (test project) | Yes, needs 4 private buckets in Laboura Production | Owner creates buckets. Use the **legacy `eyJ...` service_role key** (G1 item 2) |
| Nightly file backup (#364) | Yes | ? | Off (no `BACKUP_SUPABASE_*`) | Second Supabase project later |
| Customer push notifications | Yes | mock | mock on both setups (`settings.live.env`) | No push on live until `CUSTOMER_PUSH_PROVIDER_MODE=expo`. Customer launch is later |
| Customer app APK (production-apk -> app.laboura.in) | `customer/eas.json` yes | n/a | Not a server item | Owner builds EAS `production-apk` (section 4 of this audit, below in E/D) |
| Field app APK | `field/eas.json` (preview -> app.laboura.in) | n/a | n/a | Monday: use the web app at field.laboura.in (no build needed). APK optional, see D/G7 |
| #346 WhatsApp journey | No (open, clean merge, 1 additive migration `20261231000100_public_link_last_seen`) | No | No | Owner decision + Meta template resubmission |
| #295 customer v3 business/partner | No (superseded) | No | No | Close or reconcile (screens already on main) |
| #197 Field sort-off | No (stale, conflicts) | No | No | Rebase or close |
| #153 security platform | No (stale, unrelated history) | No | No | Close. Re-raise any missing fix as a new PR |
| Ring-next / hold queue | **Not built** (no code) | No | No | Needs TeleCMI setup + landline details (G4) |
| Number prefill from call/WhatsApp | **Dead wiring**: `resolveRegistrationPrefill` (`src/modules/whatsapp-inbox/lead-call.service.ts:44`) is never called; `?incomingCall=` from `CA17b-UnknownCaller/index.tsx:25` is read by no screen | Same | Same | G3 |
| Complaint WhatsApp acknowledgement + "complaint" topic in customer Help | Not built (AGENTS.md §7 Complaints) | No | No | G5/G6 |
| Cloudflare Access | Code yes | n/a | OFF on Lightsail (`CLOUDFLARE_ACCESS_ENFORCED=false`, deliberate) | Week 2: DNS to Cloudflare, add `/quality*` and HR routes |
| 7 review follow-ups | No | n/a | No | G1 |

---

## (C) Missing reference data and settings on an empty production database

Checked by applying all migrations to an empty database and counting rows.

| # | What | After migrations | How it gets created | Status |
|---|---|---|---|---|
| C1 | **PricingPolicy money values** | 1 row: activation ₹499, **placement fee 50%, GST 18%, referral ₹200, joining reward ₹200**, no-bypass penalty 50, first hire ₹499/15/2, `goLiveDate` null (`prisma/migrations/20261102090000_add_pricing_policy/migration.sql:46-110`; no later migration changes these columns) | CEO types them at `/ceo/pricing` (PRODUCTION_SETUP.md Part F1) | **Owner must do it.** Set 15 / 0 / ₹150 / ₹0 / penalty **50** (AGENTS.md §6, owner 5 Dec). Note: `PRODUCTION_SETUP.md:353` wrongly says penalty "0"; checklist line 632 says 50. A Monday `drop schema` wipe resets these again, so they must be retyped after the wipe |
| C2 | Go-live date | null | CEO, same screen (F2) | Owner. `PRODUCTION_SETUP.md:362` still says "7 or 8 Dec"; it should be **14 Dec 2026** |
| C3 | Company details (CIN, address, GSTIN, Grievance Officer, UPI) | `companyLegalName` default only | CEO at C-Privacy (F3); UPI/legal name also via the secret box (`LIGHTSAIL_DEPLOY.md:225-229`) | Owner |
| C4 | First CEO (and second CEO) | 0 staff | `/setup` with `STAFF_BOOTSTRAP_SECRET` (`staff.service.ts:243-258`), then every other account by hand | Owner. Secret must be in `LIGHTSAIL_SECRETS_ENV` (`LIGHTSAIL_DEPLOY.md:105`), otherwise the random one in `generated.env` is unreachable |
| C5 | Trades | 16 (migration `20261113100000_trades`, levels by `20261203100000_minimum_wage_zones`) | Migration | OK. Compare with the test server's `/ceo/pricing/trades` for any hand edits |
| C6 | Areas | 38 (migration `20261115150000_areas_and_team_names`) | Migration | OK. Compare with test `/ceo/pricing/areas` |
| C7 | Minimum wage figures | In the PricingPolicy row (migration updates) | Migration | OK. Compare with test `/ceo/pricing/minimum-wage` |
| C8 | Statutory rates PF/ESI/PT/LWF | 0 rows = OFF | CEO later, after CA confirms | OK by design |
| C9 | Holidays | 0 | CEO/HR adds the 2026-27 list | **Missing** (attendance and payroll treat no day as a holiday). Owner or HR types it |
| C10 | Company plan / targets | 0 | CEO sets the month plan (auto target split) | Owner, before agents' targets mean anything |
| C11 | HR letter templates and HR policies | 0 in DB | App creates them on start (`src/modules/hr-letters/hr-letters-seed.service.ts:16-34`) | OK (automatic) |
| C12 | Settlement settings | 0 rows | Code defaults (`settlement.service.ts:88-91`) | OK |
| C13 | Training courses | 0 | HR creates | Optional |
| C14 | TeleCMI agents | none | CEO "Calling agents" screen (#350) + `TELECMI_*` keys | Owner, before Monday calls |
| C15 | Quality targets, review/chat windows | null = code defaults (`quality.ts`) | Automatic | OK |
| C16 | Feature switches (`CUSTOMER_REFERRAL_LEADS`, `CUSTOMER_WORKER_LEFT_REPORTS`, `TELEPHONY_THREE_WAY`) | env, not DB. Unset = off | Owner adds to the secret box if wanted | Off on production. Check whether the test server has them on |

### Env vars the code reads that are NOT set by `settings.test.env`, `settings.live.env`, `generated.env`, compose, or named in `docs/LIGHTSAIL_DEPLOY.md`

Found by grepping `src/` (non-spec files) for `process.env.X`, `config.get('X')` and names in `.env.example`, then subtracting those sources.
- **Matter for Monday (live):**
  - `TELECMI_PLATFORM`: if the TeleCMI account is the newer "chub" platform (branch `fix/call-refused-shown-7dec` suggests the test used `chub`), click-to-call fails without it (`telecmi.ts:197`, `call.service.ts:1262`). It is not in `.env.example`, so `check.sh` would refuse it in a settings file. It must go in the secret box. **Unverified** which platform the account is on.
  - `TELEPHONY_WEBHOOK_SECRET`, `MESSAGE_WEBHOOK_SECRET`: webhook checks in `telephony.service.ts:59`, `call.service.ts:169`, `messaging.service.ts:374`. Check which ones the TeleCMI/Meta set-up needs beside the documented `TELECMI_WEBHOOK_KEY` / `WHATSAPP_APP_SECRET`.
  - `SUPPORT_PHONE`, `SUPPORT_EMAIL`: customer app "Contact Laboura" shows nothing without them.
- **Optional / later:** `GOOGLE_PLACES_API_KEY` (falls back to public OpenStreetMap search, which is rate-limited), `NOMINATIM_URL`, `PHOTON_URL`, `EXPO_ACCESS_TOKEN` (push is mock anyway), `GOOGLE_CLIENT_ID_*`, `APPLE_CLIENT_ID_*` and `GOOGLE_NONCE_REQUIRED` (no Google/Apple sign-in in the app), `BACKUP_SUPABASE_SERVICE_ROLE_KEY` (backup off), `TELEPHONY_THREE_WAY`, `TELEPHONY_LINE_CAPACITY` (CEO ops shows 60 by default), `HR_RETENTION_DRY_RUN` (unset = dry run, the safe default).
- **Not used on this setup:** RAZORPAY*/PAYMENT_* (payment mode mock = manual UPI), SMS_*/DLT_* (SMS off), `TEST_SAFE_RECIPIENTS`, `STORE_REVIEW_*`, `OTP_TEST_MODE`, `PAYMENT_PROVIDER` (legacy).
- **Tuning with safe defaults:** `REDIS_*` timeouts/budget, `JOB_SCHEDULE_CHECK_INTERVAL_MS`, `SWEEP_MONITOR_INTERVAL_MS`, `PUBLIC_RATE_LIMIT*`, `OTP_TTL_SECONDS`, `CUSTOMER_ACCESS_TOKEN_MINUTES`, `GEOFENCE_RADIUS_METERS`, `PHOTO_PIN_WARNING_METERS`, `WEB_DIST_DIR`, `FIELD_DIST_DIR`, `FIELD_ROOT_DIST_DIR`.
- No Sentry or email provider exists in the code. Staff alerts go through `ALERT_WEBHOOK_URL` (documented as "when you have it").

---

## (D) Work groups for tomorrow night (after 23:30 IST). File areas do not overlap.

| Group | Goal | Main files (owns them) | Depends on | Risk | Size |
|---|---|---|---|---|---|
| **G1 Lightsail follow-ups** | The 7 review fixes: (1) recreate Caddy when the Caddyfile hash changes (`deploy.sh:256`; `Caddyfile:6` has `admin off`, so it never reloads); (2) document the legacy `eyJ` service_role key (`LIGHTSAIL_DEPLOY.md:59`; storage code sends the key as `Authorization: Bearer` plus `apikey`, e.g. `photo-storage.ts:44`, `storefront-photo.storage.ts:57`, `object-store.ts:38`); (3) refuse two `?` or spaces in DB URLs (`deploy.sh:101-116`); (4) step numbers in `deploy-lightsail.yml:134` ("step 3", should be step 4) and `:226`; (5) DNS-readiness note (check dnschecker before Deploy; `LIGHTSAIL_DEPLOY.md:145`); (6) `servers { protocols h1 h2 }` in Caddyfile; (7) update the outdated plan `docs/plans/lightsail-plan-2026-12-10.md` (still describes the `localdb` profile, `compose.yaml`, a `lightsail-config.spec.ts` that does not exist, a PRODUCTION_SETUP Lightsail section, base64 keys). Plus: run `check.sh` in `test.yml`, `vm.overcommit_memory=1` in `bootstrap.sh`, and allow `TELECMI_PLATFORM` (add it to `.env.example`) | `deploy/lightsail/*`, `.github/workflows/deploy-lightsail.yml`, `.github/workflows/test.yml`, `docs/LIGHTSAIL_DEPLOY.md`, `docs/plans/lightsail-plan-2026-12-10.md`, `.env.example` (one line) | None | Medium (deploy path). Test with a `test` deploy before Monday's live run | S-M |
| **G2 Production settings guide** | Fix `PRODUCTION_SETUP.md` F1 (penalty 50 not 0, line 353), F2 (go-live 14 Dec, lines 362 and 706), and a Lightsail note in Part E (bootstrap secret comes from the secret box). Optional, **owner decision first** (money rule, AGENTS §11 "ask first"): an additive data migration that moves the PricingPolicy row from the Nov defaults to the 1 Dec values only when no Staff row exists. That way production and post-wipe databases start right, and the test server is untouched | `docs/PRODUCTION_SETUP.md`; optionally one new `prisma/migrations/2026121x_pricing_current_defaults/` | Owner OK for the migration | Low (docs). Medium if the migration is done | S |
| **G3 Number prefill** | Make the number from the Call tab / WhatsApp / unknown caller fill the registration forms: forms send `prefillRef`, server calls `resolveRegistrationPrefill`, CA17b passes a usable ref, and the OTP still proves the number | `web/src/screens/call-agent/{CA08-Register,CA13-BusinessLead,CA15-RegisterReferral,CA17b-UnknownCaller,_registration}`, `src/modules/whatsapp-inbox/lead-call.service.ts`, the create endpoints in `src/modules/{job-seeker,business,referral}` controllers/DTOs | None | Medium (phone/OTP security; masking must hold) | M |
| **G4 Ring-next + hold queue** | Incoming call rings the next free agent, leaves a missed-call footprint, holds when all are busy; landline auto-connect | `src/modules/telephony/*` (InboundCallRouter, MissedCallAssigner), `web/src/phone/*` | TeleCMI sticky-agent/queue API, an extra channel, landline details (all pending outside) | High (vendor unknowns). **Do not start** without TeleCMI's answer | L |
| **G5 WhatsApp journey (#346) + complaint ack** | Bring #346 up to date with main, re-run CI, prepare Meta resubmission text; later the complaint WhatsApp acknowledgement (new template) | `src/modules/{message,signup-tracker}`, `src/jobs/{signup-tracker,whatsapp-inbox}.job.ts`, `src/jobs/job-schedules.ts`, `src/modules/whatsapp-inbox/whatsapp-events.service.ts`, `src/common/public-link-store.service.ts`, `docs/whatsapp-templates.md`, its migration | Owner "ship" + Meta approval | Medium (adds a migration; WhatsApp is the only live code channel) | M (built) |
| **G6 Customer app** | Close or reconcile #295 (superseded); add "complaint" topic to customer Help; owner builds `production-apk` | `customer/**`, `src/modules/customer-app/*help*` | Owner decision on #295 | Low | S-M |
| **G7 Laboura Field** | Close or rebase #197; give Field an EAS project (`field/app.json` has no `extra.eas.projectId`) and a `production-apk`-style profile, if an APK is wanted | `field/**` | Owner: web app or APK for Monday | Low | S |
| **G8 Owner-only (no code)** | Supabase buckets + keys; GitHub `productionnew` secrets and required reviewers; Hostinger A records; run deploy (`test`); `LIGHTSAIL_KNOWN_HOSTS`; first CEO; pricing F1/F2/F3; holidays; company plan; TeleCMI keys + agents; Meta templates; Supabase Pro; snapshots; Monday wipe then `GO LIVE` | n/a | n/a | n/a | n/a |

G1 and G2 do not share files: G1 owns `LIGHTSAIL_DEPLOY.md`, G2 owns `PRODUCTION_SETUP.md`. G3 and G5 share the `whatsapp-inbox` folder but not the same files: G3 owns `lead-call.service.ts`, G5 owns `whatsapp-events.service.ts`. Only one group may touch `prisma/migrations` at a time (G2 optional, G5). Merge them one after the other, and give the folders different timestamps.

**For tonight's customer test:** build EAS profile `production-apk` (`customer/eas.json`: extends `production`, `EXPO_PUBLIC_API_URL=https://app.laboura.in`, APK, `autoIncrement:false`; app version `1.0.0`, versionCode counted remotely). Uninstall any earlier test APK first (same package `com.laboura.app`). It only works once the Lightsail deploy has run and `app.laboura.in` resolves. A "Test mode code" banner means it is talking to the test-mode server.
**For Monday's Field app:** no build is needed. Staff open `https://field.laboura.in` on the phone and use Add to Home Screen. An APK is optional: `field/eas.json` `preview` points at `https://app.laboura.in`, but the Field app has no EAS project id yet (G7).

---

## (E) Could not verify

- Render test server env vars (`PROCESS_ROLE`, TeleCMI platform, feature switches): not read, on purpose.
- Whether CI "test" on `5268479` passed (still running at check time).
- The first Docker build of the `Dockerfile` (never run anywhere; Render does not use Docker). The first deploy run is also the first image build.
- GitHub environment `productionnew` and its required reviewers (API path blocked by the proxy).
- The production Supabase project's actual state (not touched). The "empty" status comes from the handover and from 0 runs of both workflows. A manual `prisma migrate deploy` from someone's own computer cannot be excluded.
- Whether the Lightsail server has anything installed by hand over SSH (not checked; the handover says nothing is installed).
- The migration check used PostgreSQL 16 locally. Supabase is likely PG17 (CI covers 17).
- Whether EAS's `production` environment variables on expo.dev override `EXPO_PUBLIC_API_URL` from `eas.json` for `production-apk` (check the banner or address after install).
- The exact Supabase behaviour with new `sb_secret_` keys sent as Bearer (from tonight's review; the code sends both headers). Use the legacy key to be safe.
- Hostinger DNS records for `app` / `field`.
