# Laboura on AWS Lightsail: the Deploy button

For Agastya. Written 10 Dec 2026. **No command line or terminal is needed.** You click in web pages and press one button.

**Rules**

- **You type every secret yourself**, in the GitHub secret form. Never paste a secret (a password, a key, an address with a password in it) into a chat, an email or any other page. Claude never sees them.
- Read a whole step before you start clicking it.
- If a screen looks different from this guide, or a step fails, **stop and tell Claude what the screen says** (never a secret).

---

## 1. What this is, in plain words

Laboura runs on one small server in Mumbai (AWS Lightsail). Four programs run on it, started together:

| Program | What it does |
| --- | --- |
| **Caddy** | The front door. Opens `https://app.laboura.in` and `https://field.laboura.in` with the padlock, and keeps the certificate fresh by itself. |
| **web** | The Laboura software: the office app, Laboura Field and the customer app's server. |
| **worker** | The background jobs (reminders, schedules). |
| **redis** | The job queue's memory. Saved to disk, so a restart loses nothing. |

The **database** and the **uploaded photos** are not on the server. They are in Supabase, in the project **Laboura Production** (project code `fztqamrrfxxmvmzojycn`).

**The Deploy button** is a GitHub page. You press it, then you press **Approve**. GitHub builds the software, copies it to the server and starts it. Nothing else runs it. Nothing deploys by itself.

### Tonight is a TEST, on the production Supabase project

Meta (WhatsApp) is still in review, so nobody can receive a real code. Tonight the server runs in the **test setup**:

- Every outside service pretends (WhatsApp, SMS, payments, calls). **Nothing is sent to any real person.**
- The sign-in code is **shown on the phone screen** ("Test mode code: 123456").
- **Anyone who finds `app.laboura.in` can sign in as any phone number.** That is fine for one night of testing with made-up data. **It is never fine with real data.**

Because tonight uses the production Supabase project, **tonight's test accounts and photos land in the production database and the real four buckets**. They must be wiped before Monday (section 8). You do **not** have to remember: on Monday the Deploy button **refuses** the first live deploy while any customer, job seeker, business or payment record exists in the database.

The code has no rule that stops a test setup from using the production Supabase project (Claude checked: nothing in the start-up checks, the tests or the database workflow looks at which database is used). The only rules are on paper: [`docs/PRODUCTION_SETUP.md`](PRODUCTION_SETUP.md) says "no test data ever goes in production" and its go-live checklist says production must hold no test data. Section 8 is how you meet that rule.

### Free plan versus Pro

Tonight the Supabase project is on the **Free** plan, and you buy **Pro** tomorrow morning. The upgrade happens in place: the addresses and keys stay the same, so nothing here changes. Facts from Supabase itself (not from our code): Free has **no daily backups**, a **500 MB** database limit, and pauses a project that has no activity for about a week.

---

## 2. One-time set-up (do these once, before the first press of the button)

### Step 1. Supabase: four buckets and the values you will paste in step 4

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and open the project **Laboura Production**.
2. Click **Storage** (left menu), then **New bucket**. Create these four, each with **Public bucket switched OFF**, spelled exactly like this:
   - `candidate-photos`
   - `business-photos`
   - `agreements`
   - `recordings`
3. Check that the Storage page shows exactly these four and none says "Public".
4. Open a note in your password manager. You will copy four things into it:
   - **Project URL**: click the gear icon **Project Settings**, then **API** (newer screens: **API Keys** / **Data API**). Copy the **Project URL**, like `https://fztqamrrfxxmvmzojycn.supabase.co`.
   - **service_role key** (also called **secret**): on the same page, click **Reveal**, copy it. It can read every file, so treat it like a bank password.
   - **DATABASE_URL**: click **Connect** at the top, choose **Connection String**, type **URI**, then **Transaction pooler** (port **6543**). Do **not** use "Direct connection". Replace `[YOUR-PASSWORD]` (with the square brackets) by the database password, then add this to the very end, with no spaces:
     ```text
     ?pgbouncer=true&connection_limit=5&sslmode=require
     ```
   - **DIRECT_URL**: the same page, now the **Session pooler** (port **5432**). Replace `[YOUR-PASSWORD]`, add `?sslmode=require` to the end.
   - If you do not know the database password: **Project Settings**, **Database**, **Reset database password**. Choose one made of **letters and numbers only** (a symbol such as `@ # / ? % $` breaks the address). Save it in the password manager.

### Step 2. Lightsail: open port 443, a fixed address, snapshots

1. Go to [lightsail.aws.amazon.com](https://lightsail.aws.amazon.com), click your instance.
2. Open the **Networking** tab.
   - Under **IPv4 Firewall**, click **Add rule**: Application **HTTPS**, protocol TCP, port 443. Save. Leave the existing **HTTP 80** and **SSH 22** rules as they are (80 is needed for the certificate, 22 for the Deploy button).
   - If it says **Public IP** and not **Static IP**: click **Create static IP**, attach it to this instance, name it `laboura-ip`. It is free while attached. **Why:** without it, the address changes if the instance is ever stopped and started, and everything below stops working.
3. Open the **Snapshots** tab and switch **Automatic snapshots** on (daily). It costs a few dollars a month.
4. Write down the instance's address (today `13.206.173.131`). If it differs, tell Claude: it is set in the GitHub variable `LIGHTSAIL_HOST`.

### Step 3. Hostinger: point the two names at the server

1. Log in to Hostinger (`hpanel.hostinger.com`): **Domains**, `laboura.in`, **DNS / Nameservers**.
2. **First look for existing records named `app` or `field`.** If you find one, tell Claude before changing it.
3. Add two **A** records: Name `app`, Points to `13.206.173.131`, TTL `300`. Then Name `field`, the same address, TTL `300`.
4. It can take from 5 minutes to an hour to spread.

(The website records `@` and `www` and the email records are not touched.)

### Step 4. GitHub: the two secrets

1. Open the repository on GitHub, **Settings**, **Environments**, click **productionnew**.
2. Check **Required reviewers** includes you. If it does not: tick it, add yourself, **Save protection rules**. That is what makes the Deploy button wait for **your** Approve.
3. Under **Environment secrets**, click **Add environment secret** twice:

**Secret 1, name `LIGHTSAIL_SSH_KEY`.** The key that lets GitHub log in to the server.
- Lightsail, top right **Account**, **SSH keys**, find the **Default** key for **Mumbai (ap-south-1)**, click **Download**.
- Open the downloaded file with Notepad or TextEdit. Select **everything** (it starts with `-----BEGIN` and ends with `END ... KEY-----`), copy it, paste it as the secret value.
- If the instance was made with a different key that you never downloaded, stop and ask Claude. Do not guess.

**Optional secret `GOOGLE_PLACES_API_KEY` (21 Dec 2026).** Put the Google Places (New) key here by itself (just the key, no name and no `=`). The deploy adds it to the server's secret file as `GOOGLE_PLACES_API_KEY=...`, replacing a line of that name in `LIGHTSAIL_SECRETS_ENV`, so you never need to re-paste the whole text below just to add or change this key.

**Secret 2, name `LIGHTSAIL_SECRETS_ENV`.** One line per value, exactly this shape. Tonight it has four lines:

```text
DATABASE_URL=<the full Transaction pooler address from step 1>
DIRECT_URL=<the full Session pooler address from step 1>
SUPABASE_URL=<the Project URL from step 1>
SUPABASE_SERVICE_ROLE_KEY=<the service_role key from step 1>
```

Rules for this box: one `NAME=value` per line, **no quotes**, **no spaces** around the `=`, **no dollar sign** anywhere, nothing else. Type or paste each value yourself from the password manager. (If you want to sign in to the office staff pages tonight too, add a line `STAFF_BOOTSTRAP_SECRET=` followed by a long password of letters and numbers that you make up: at least 32 characters. Without it, nobody can create the first CEO tonight; the customer app does not need it.)

The Deploy button checks this box before it changes anything. It stops with a clear message if a name is missing, or if an address belongs to **any project other than Laboura Production**.

---

## 3. Press the Deploy button

The button exists only after this change has been merged into `main`. Until then, the page does not list it.

1. Open the repository on GitHub, click **Actions** (top menu).
2. In the list on the left click **Deploy to Lightsail**.
3. On the right click **Run workflow**. A small form opens:
   - **Use workflow from**: leave **main**.
   - **ref**: leave `main`.
   - **setup**: choose **test** (tonight).
   - **live_confirmation**: leave empty.
   - **rollback_to**: leave empty.
4. Click the green **Run workflow** button. Reload the page: a new line appears, yellow, "Waiting".
5. Click that line, then **Review deployments**, tick **productionnew**, click **Approve and deploy**.
6. Wait. The first time it takes **20 to 30 minutes** (building about 10 to 15 minutes, installing Docker on the server about 5, database changes 1 to 3). Later runs are faster.
7. A **green tick** means it worked. A **red cross** means it stopped: open the red step and send Claude the lines that start with `[deploy] STOPPED` (they never contain a secret).

**After the first run, one small extra step.** Click the finished run, scroll to **Summary**. If it shows a block starting with your server's address and a long text, copy that block. Go to **Settings**, **Secrets and variables**, **Actions**, the **Variables** tab, **New repository variable**, name `LIGHTSAIL_KNOWN_HOSTS`, paste it. This is not a secret. It locks in the server's identity so nobody can pretend to be it later.

### What the button does, in order

1. Checks the deploy files and your typed answers. 2. Builds the software on GitHub (not on the small server) and stores it. 3. Logs in to the server with the SSH key and copies the files and your secret box (never printed). 4. On the server: makes sure Docker, 2 GB of swap memory, log rotation and automatic security updates are in place, and makes the random keys once (never printed). 5. Applies the database changes (**migrations only, never the test data**). If that fails, the running version is not touched. 6. Starts the new version and checks `/health`, `/health/ready` and that the customer app config matches the setup. 7. If the new version does not become healthy, it starts the previous one again. 8. Keeps the last 3 builds on the server and deletes older ones.

---

## 4. Check it worked (go / no-go before you test the app)

- [ ] `https://app.laboura.in/health` shows `"status":"ok"` and a padlock (the certificate was issued).
- [ ] `https://app.laboura.in/health/ready` shows `"status":"ready"` with `postgres` and `redis` `ok`.
- [ ] `https://field.laboura.in/` opens Laboura Field.
- [ ] `https://app.laboura.in/customer-api/v1/config` contains `"otpTestMode":true`.
- [ ] Lightsail, your instance, **Reboot**. After about 3 minutes the three pages above work again by themselves.
- [ ] `app.laboura.com` (the Render test server) still works as before. Nothing here touches it.

If a page shows an error right after the run: wait 5 minutes (DNS and the certificate may still be spreading) and reload. If it is still wrong, tell Claude which line failed.

---

## 5. Go back to the earlier version (rollback)

1. **Actions**, **Deploy to Lightsail**, **Run workflow**.
2. In **rollback_to** type the word `previous` (or a full 40-character commit code from an older run). Leave the rest.
3. Run, **Approve**. The server starts the older build again. No database changes run (old software works with the newer tables, because the first month's database changes only add things).

**Take everything down:** Lightsail, your instance, **Stop**. (Keep the static IP from step 2 so the address does not change.) Nothing on Render or the test server is affected.

---

## 6. What to test tonight, and what you cannot

Testable: sign-in with a phone number and the code shown on the screen, signing out and in again, job seeker registration (selfie and ID photo uploads prove the Supabase storage works from Mumbai), the Aadhaar QR scan, business sign-up and shop location, partner sign-up, the `/p/...` link pages, speed from Mumbai compared with Singapore.

Not testable tonight: real WhatsApp or SMS codes (Meta in review), push notifications, real ₹499 UPI payments (the UPI address is left empty on purpose so nobody can pay real money into the bank account), card payments, calls, the human check, Google or Apple sign-in (the app has none), Cloudflare Access.

The customer app must be a build that points at `https://app.laboura.in`: the EAS profile `production-apk`. Claude starts it.

---

## 7. Later changes

Every change goes to the Render test server first (it deploys `main` by itself) and is tested there. Then press this button with the **same commit** (`ref` = `main`, or that commit's code). Take a Lightsail snapshot first if the change touches the database (**Snapshots**, **Create snapshot**).

Security updates install by themselves. A kernel update needs a restart: do it after 7 PM with **Reboot** in Lightsail. Everything comes back by itself in about 3 minutes.

---

## 8. Before Monday: wipe tonight's test records (only while NO real data exists)

**Do this only when you are sure the database holds nothing but tonight's test records.** It deletes every table. It cannot be undone. On Monday morning, before the first real job seeker, business or partner exists, is the right moment. Ask Claude to confirm with you before you press anything.

1. **Supabase Pro first.** Click the organisation name (top left), **Billing**, change the plan to **Pro**.
2. **Files.** Supabase, **Storage**. Open each of the four buckets, select all files (tick the top box), **Delete**. The buckets themselves stay.
3. **Database.** Supabase, **SQL Editor**, **New query**. Paste exactly this and click **Run**:

   ```sql
   drop schema public cascade;
   create schema public;
   grant usage on schema public to postgres, anon, authenticated, service_role;
   grant all on schema public to postgres, service_role;
   alter default privileges in schema public grant all on tables to postgres, service_role;
   alter default privileges in schema public grant all on sequences to postgres, service_role;
   alter default privileges in schema public grant all on functions to postgres, service_role;
   ```

   It says "Success". The tables are gone, so the test server on Lightsail now shows errors. That is expected: the next deploy (live) builds every table again from scratch.
4. The Deploy button's **first live run** counts customers, job seekers, businesses and payments. If any exist, it **stops** and tells you. It also empties the job queue, so no test job reaches live.
5. Also check **Supabase, Authentication**: Laboura does not use it, nothing to clear.

There is a second way, `npm run clear:test-data` (see `src/scripts/clear-test-data.ts`), which keeps chosen businesses and all staff. It needs a shell on the server, so ask Claude if you want it instead.

---

## 9. Monday: switch to live

Only when all of these are true:

- [ ] Meta/WhatsApp is **approved**: the business is verified, every template in `docs/whatsapp-templates.md` is Approved, you have a permanent token (Part G of `docs/PRODUCTION_SETUP.md`). Without WhatsApp nobody receives a code on live.
- [ ] Supabase is on **Pro** and section 8 is done.
- [ ] The UIDAI check in the C2 box of `docs/PRODUCTION_SETUP.md` is done (compare the fingerprints with UIDAI's own page). The line is already in `settings.live.env`; the live server refuses to start if it does not match the code.
- [ ] A **manual Lightsail snapshot** (Snapshots, Create snapshot) and a Supabase backup are taken.

Then:

1. Open `LIGHTSAIL_SECRETS_ENV` in GitHub (the secret is edited by pasting the whole new text, you cannot read the old one back, so keep the full text in your password manager). Add these lines, each typed by you from your password manager:

   ```text
   STAFF_BOOTSTRAP_SECRET=...        (you make it up: 32+ letters and numbers; you type it on the /setup page)
   PERMANENT_BAN_HASH_KEY=...        (32+ letters and numbers; NEVER change it later: old bans would stop matching)
   PAYOUT_ACCOUNT_KEY=...            (32+ letters and numbers; never change it later)
   WHATSAPP_ACCESS_TOKEN=...
   WHATSAPP_PHONE_NUMBER_ID=...
   WHATSAPP_BUSINESS_ACCOUNT_ID=...
   WHATSAPP_APP_SECRET=...
   WHATSAPP_VERIFY_TOKEN=...
   COMPANY_LEGAL_NAME=...
   COMPANY_GSTIN=...                 (once issued)
   COMPANY_ADDRESS=...
   COMPANY_UPI_VPA=...
   COMPANY_UPI_PAYEE_NAME=...
   ```

   Add `TELECMI_APP_ID`, `TELECMI_SECRET`, `TELECMI_AGENTS`, `TELECMI_WEBHOOK_KEY`, `TOLL_FREE_NUMBER` and `ALERT_WEBHOOK_URL` when you have them. `JWT_SECRET`, `LOGIN_CODE_SECRET`, `CALL_ROUTING_KEY` and `CUSTOMER_JWT_SECRET` are made by the server unless you add them. Keep every key in your password manager as well: a key that lives only on the server is lost with the server.
2. **Actions**, **Deploy to Lightsail**, **Run workflow**: **setup** = **live** (the form starts on it since 30 Dec 2026), **live_confirmation** = `GO LIVE` (capital letters), the rest as before. Run, **Approve**.
3. **What it does differently:** it counts the records first, empties the job queue, writes a lock file, then starts. **From that moment this server can never run the test setup again** (codes on screen next to real data would be dangerous). If you ever need to test something, use the Render test server `app.laboura.com`.
4. Then follow `docs/PRODUCTION_SETUP.md`: **Part E** (first CEO, using your `STAFF_BOOTSTRAP_SECRET`), **Part H** (the visitor-address check: on this server it should say 1 forwarded entry, because only Caddy is in front), and the **go-live checklist**.

**Cloudflare Access is OFF on this server** (decision 6). Staff pages need a password and an authenticator, but no Cloudflare email check. The Deploy button prints a warning each live run. To switch it on later (week 2): move the laboura.in nameservers to Cloudflare (Part B), set `CLOUDFLARE_ACCESS_ENFORCED=true` and `TRUST_PROXY_HOPS=2` in `settings.live.env`, add `CLOUDFLARE_ACCESS_TEAM_DOMAIN` and `CLOUDFLARE_ACCESS_AUD` to the secret, and add Cloudflare's address ranges to `deploy/lightsail/Caddyfile` (the comment there says how). Claude makes that change as a normal pull request.

---

## 10. If the Deploy button stops

| The red step says | What it means, and what to do |
| --- | --- |
| `LIGHTSAIL_SSH_KEY is empty or not a readable private key` | The secret is missing or cut. Paste the whole downloaded file again (step 4). |
| `Could not reach ... on port 22` | The server is stopped, or its address changed. Start it in Lightsail, and check step 2 (static IP). |
| `LIGHTSAIL_SECRETS_ENV is missing: NAME ...` | Add the named lines to the secret (step 4 or section 9). |
| `... is not the Laboura Production project` | An address in the secret is for another Supabase project. Copy it again from Laboura Production. Nothing was changed. |
| `DATABASE_URL (port 6543) must contain pgbouncer=true` / `must be a pooler address` | Re-copy the address as step 1 says (Transaction pooler for `DATABASE_URL`, Session pooler for `DIRECT_URL`). |
| `LIGHTSAIL_SECRETS_ENV may not set ...` / `already fixes` | A line in the secret repeats something fixed in the settings file. Delete that line. |
| `the database changes failed. The running build was not touched.` | Usually a wrong password or a paused Supabase project. Check Supabase shows the project as active, then re-copy the addresses. |
| `the first live deploy needs an empty database` | Tonight's test records are still there. Do section 8. |
| `This server has run the LIVE setup ... The test setup may never run here again.` | This is the lock working: nothing was changed. Run the workflow again with **setup** = **live** and `GO LIVE`. Use the Render test server for tests. |
| `the new build did not become healthy` | The previous build was started again. Send Claude the `[web]` / `[worker]` lines printed below it (they say what the software refused). |
| Warning `... did not answer over HTTPS yet` | The app is probably fine. DNS (step 3) or port 443 (step 2) is not ready yet. |

---

## 11. What is in the repository

| File | What it is |
| --- | --- |
| `.github/workflows/deploy-lightsail.yml` | The Deploy button (by hand only, waits for your Approve). |
| `deploy/lightsail/docker-compose.yml` | The four programs, their memory limits, log rotation and health checks. |
| `deploy/lightsail/Caddyfile` | The HTTPS front door for `app.laboura.in` and `field.laboura.in`. |
| `deploy/lightsail/settings.test.env`, `settings.live.env` | Non-secret settings of each setup (modes and addresses). No secret, ever. |
| `deploy/lightsail/bootstrap.sh` | Prepares the server (Docker, swap, security updates, random keys). Safe to run again. |
| `deploy/lightsail/deploy.sh` | Starts one build: checks, database changes, health checks, rollback, the test-to-live lock. |
| `deploy/lightsail/check.sh` | Checks all of the above before anything is built (the settings against `.env.example`, `render.production.yaml` and the UIDAI certificates). |

On the server (folder `/opt/laboura`): `settings.*.env` and the compose file (copied each run), `generated.env` (random keys, made once), `secrets.env` (your secret box, rewritten each run, readable only by the server's login), `state/` (which build runs, the previous one, the `LIVE` lock).

Backups in short: Supabase Pro makes daily database backups from tomorrow; Lightsail snapshots cover the server; photos are in Supabase Storage; the job queue can be rebuilt and is saved to disk anyway. `BACKUP_SUPABASE_URL` (the nightly copy of uploaded files to a second Supabase project) is left empty until that second project exists.
