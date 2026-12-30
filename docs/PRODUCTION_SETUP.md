# Production setup: Laboura live at app.laboura.in

This guide sets up the **live** Laboura system, the one that holds real staff, real job seekers and real businesses. Agastya follows it step by step, in a web browser. **No command line or terminal is needed.**

Written 3 Dec 2026, for staff starting on Mon 7 / Tue 8 Dec 2026. Customers (the Laboura app) start later, after the Play Store approves the app.

**Rules for this guide**

- **Agastya types every secret himself**, in the Render, Supabase, Cloudflare and Meta dashboards. Never paste a secret into a chat, an email, WhatsApp or any other website. Claude never sees secrets.
- Read a whole step before you start clicking it.
- Keep a password manager (or a private note) open. You will copy several long values from one website into another.
- If a screen looks different from what this guide says, or something fails, **stop and ask Claude**. Tell Claude what the screen says (never a secret).
- Things that are still undecided are marked **(open question N)**. The list is at the end: [Open questions](#open-questions-for-agastya).

---

## What you are building

There are two separate Laboura systems. The test server stays exactly as it is.

| | **Test server** (stays as it is) | **Production** (new, this guide) |
| --- | --- | --- |
| Web address | app.laboura.com, field.laboura.com | **app.laboura.in**, **field.laboura.in** |
| Render | `laboura-test-jei0` | `laboura-prod-api` (web), `laboura-prod-worker` (scheduled jobs), `laboura-prod-redis` (job queue) |
| Render blueprint file | (unchanged) | `render.production.yaml` |
| Deploys | **Automatically**, every time code reaches `main` | **Only by hand**, a commit that was tested on the test server |
| Database | Supabase test project | Supabase **`laboura-production`**, on the **Pro** plan (daily backups) |
| Data | Made-up test data | Real data only. Never test data |
| `LABOURA_SETUP` | `test` | `live` |
| Messages | Pretend | **Real WhatsApp through Meta**. SMS switched **off** |
| Cloudflare Access | Off | **On** from the first start |

Laboura Field (the field agents' app) opens at **field.laboura.in** on production. The code reads this address from the setting `FIELD_HOST`; nothing in the server is fixed to `field.laboura.com` (it only appears in comments and in Field's map tile header). The office app and Laboura Field also keep working at `app.laboura.in/field`.

**What it costs each month (approx.):** Render web $7 + worker $7 + Key Value about $10, Supabase Pro $25, Cloudflare free.

### The order of the parts

The production server refuses to start without some values from other websites, so the order matters:

1. **Part A**: Supabase (database and files)
2. **Part B**: Cloudflare (the domain laboura.in and the staff login protection)
3. **Part C**: Render (the servers), from `render.production.yaml`
4. **Part D**: Connect app.laboura.in and field.laboura.in
5. **Part E**: The first CEO and the second CEO
6. **Part F**: Settings the database does not have yet (prices, go-live date, company details)
7. **Part G**: WhatsApp (Meta)
8. **Part H**: The visitor-address check
9. **Part I**: Test one restore
10. **Part J**: The [go-live checklist](#go-live-checklist), before the first real record

Later, for every change: [Releasing a change](#releasing-a-change-from-test-to-production). For the customer app: [The customer app on production](#the-customer-app-on-production).

---

## Before you start

Have these ready (or know that they will come later; each one says what waits for it):

- [ ] Logins: Supabase, Render, Cloudflare (a free account is enough), Hostinger (or wherever laboura.in is registered), Meta Business (WhatsApp Manager), GitHub.
- [ ] The list of staff **email addresses** that may open the staff login (Cloudflare Access lets in only these) (open question 2).
- [ ] The two CEO names, and two different phones for their authenticator apps.
- [ ] The production WhatsApp number in Meta, verified, with the message templates approved (open question 3).
- [ ] The company's UPI ID and payee name (open question 5).
- [ ] The company's legal name, registered office address and GSTIN if issued (open question 6).
- [ ] TeleCMI details, if ready (open question 4). Staff can start without them, but calls from the console will not ring until they are in.

---

## Part A: Supabase, the database `laboura-production`

The database starts **empty**. Render creates every table by itself, with the code's database changes ("migrations"). **No test data ever goes in**: never copy the test database, never import test rows, and never run the test data script (the seed). The seed refuses to run on production anyway.

### A1. Create the project

1. Go to **[supabase.com/dashboard](https://supabase.com/dashboard)** and sign in.
2. Click **New project**.
3. Fill in:
   - **Organization**: Laboura's organisation.
   - **Project name**: `laboura-production`
   - **Database password**: click **Generate a password**. If it has symbols such as `@ # / ? %`, click again until it is only letters and numbers (symbols break the address in A2). Save it in your password manager now; Supabase shows it only once.
   - **Region**: **Southeast Asia (Singapore)**, the same place as the Render servers (open question 13).
   - If you see **Automatically expose new tables** (Data API), leave it **unticked**.
4. Click **Create new project** and wait one or two minutes.
5. Move the organisation to **Pro**: click the organisation name (top left), **Billing**, change the plan to **Pro**. Pro is what keeps daily backups. It must be on Pro before the first real record.

### A2. Copy the two database addresses

1. Open `laboura-production` and click **Connect** at the top.
2. Choose **Connection String**, type **URI**. Do **not** use "Direct connection" (Render cannot reach it).
3. **DATABASE_URL**: copy the **Transaction pooler** address (port **6543**). Replace `[YOUR-PASSWORD]` (with the square brackets) by the password from A1, then add this to the end, with no spaces:
   ```text
   ?pgbouncer=true&connection_limit=5&sslmode=require
   ```
   Save it in your password manager as **DATABASE_URL**.
4. **DIRECT_URL**: copy the **Session pooler** address (port **5432**). Replace `[YOUR-PASSWORD]` and add `?sslmode=require` to the end. Save it as **DIRECT_URL**.

### A3. Create the four private file buckets and copy the storage keys

1. Click **Storage** (left menu), then **New bucket**.
2. Create these four, each with **Public bucket** switched **off**, spelled exactly like this:
   - `candidate-photos`
   - `business-photos`
   - `agreements`
   - `recordings`
3. Check that the Storage page shows exactly these four and none is "Public".
4. Click **Project Settings** (gear icon), then **API** (newer dashboards: **API Keys** and **Data API**):
   - Copy the **Project URL** (like `https://abcdefghijkl.supabase.co`). Save it as **SUPABASE_URL**.
   - Find the **service_role** key (sometimes called **secret**). Click **Reveal**, copy it, save it as **SUPABASE_SERVICE_ROLE_KEY**. It can read every file: treat it like a bank password.

### A4. Turn off the Supabase Data API

1. Click **Integrations**, then **Data API**. Switch **Enable Data API** off and confirm. (Older dashboards: **Project Settings**, **API** or **Data API**, the same switch.)
2. The code also switches on row level security for every table, so even a switched-on Data API would show nothing. You check this in C6.

---

## Part B: Cloudflare, for laboura.in and the staff login protection

**Why Cloudflare.** Cloudflare Access puts an identity check (a code sent to an allowed staff email) in front of the staff pages (`/login`, `/ceo`, `/manager`, `/team-lead`, `/finance`, `/call-agent`). Production **must** have it before any real data, and `render.production.yaml` switches it on from the first start, so the server **will not start** without the two Cloudflare values from B4.

**Why the domain moves to Cloudflare.** Cloudflare Access only works on traffic that goes through Cloudflare. For that, laboura.in's **nameservers** must point at Cloudflare (free plan). laboura.in stays registered at Hostinger (or wherever it was bought); only the place where its DNS records are kept moves to Cloudflare. The other way (keeping DNS at Hostinger and sending only some names through Cloudflare) needs Cloudflare's Business plan. **This needs Agastya's OK first (open question 1).** If the answer is no, stop here and ask Claude.

### B1. Add laboura.in to Cloudflare

1. Go to **[dash.cloudflare.com](https://dash.cloudflare.com)** and sign in (create a free account if needed).
2. Click **Add a domain** (or **Add site**), type `laboura.in`, choose **Quick scan for DNS records**, and continue. Choose the **Free** plan.
3. Cloudflare shows the records it found. **Compare them with the records at Hostinger** (Hostinger: **Domains**, `laboura.in`, **DNS / Nameservers**). Every record there must also be here, especially:
   - the website records (`@` and `www`): the public website, which also has the privacy page the Play Store needs (www.laboura.in/privacy);
   - the email records (`MX`, and `TXT` records such as `v=spf1...`): without them, email to @laboura.in stops.
   If one is missing, click **Add record** and copy it exactly. If you are unsure about one, stop and ask.
4. Cloudflare shows **two nameserver names** (like `xxx.ns.cloudflare.com`). Keep this page open.

### B2. Point laboura.in at Cloudflare (at Hostinger)

1. Log in to Hostinger (`hpanel.hostinger.com`): **Domains**, `laboura.in`, **DNS / Nameservers**, **Change nameservers**.
2. Choose **custom nameservers** and type the two Cloudflare names from B1. Save.
3. Back in Cloudflare, click **Check nameservers**. It can take from minutes up to 24 hours; Cloudflare emails you when laboura.in is **Active**.
4. When it is active, open `https://www.laboura.in` and check the website still opens, and send a test email to an @laboura.in address.

From now on, laboura.in's DNS records are changed **in Cloudflare**, not at Hostinger. (laboura.com and the test server are not touched.)

### B3. Two Cloudflare settings

1. In Cloudflare, `laboura.in`, **SSL/TLS**, **Overview**: set the encryption mode to **Full (strict)**.
2. **Security**, **Bots**: leave **Bot Fight Mode** **off**. Meta (WhatsApp) and TeleCMI send their reports to app.laboura.in from their own servers, and Bot Fight Mode can block them.

### B4. The Access application for the staff pages

1. Open **Zero Trust** (`one.dash.cloudflare.com`). The first time, Cloudflare asks for a **team name**: choose `laboura` (if taken, something like `laboura-staff`). Your **team domain** is then `<team name>.cloudflareaccess.com`. Save it as **CLOUDFLARE_ACCESS_TEAM_DOMAIN** (only `laboura.cloudflareaccess.com`, without `https://`). Choose the **Free** plan (up to 50 people).
2. **Settings**, **Authentication**, **Login methods**: make sure **One-time PIN** is listed (a code sent to the staff email).
3. **Access**, **Applications**, **Add an application**, **Self-hosted**.
   - **Application name**: `Laboura staff pages`
   - **Session duration**: `24 hours`
   - Add these **public hostnames**, each with **Domain** `laboura.in`, **Subdomain** `app` and this **Path** (one line each):
     `login*`, `ceo*`, `manager*`, `team-lead*`, `finance*`, `call-agent*`, `field-app*`
   - Do **not** add `p/*` (job seekers and businesses open those), `field.laboura.in` or `field*` (field agents use them from their phones), `whatsapp/*`, `telephony/*`, `customer-api/*` or any other path (the apps and the vendors call those).
4. **Policy**: name `Laboura staff`, action **Allow**, rule **Emails**: type every allowed staff email (open question 2). Save the application.
5. Open the application again and copy its **Application Audience (AUD) Tag** (a long string of letters and numbers). Save it as **CLOUDFLARE_ACCESS_AUD**.

> [!NOTE]
> Staff open **app.laboura.in/login**. The bare address `app.laboura.in` (with nothing after it) is not in the Access list above, so the server sends a browser that opens it to `/login`, where Cloudflare Access asks who they are (4 Dec; see [Small code changes](#small-code-changes-before-staff-start-for-claude)). Bookmark `/login` for everyone anyway.

---

## Part C: Render, the production servers

### C1. Create everything from the production Blueprint

1. Go to **[dashboard.render.com](https://dashboard.render.com)** and sign in.
2. Click **New**, then **Blueprint**.
3. Pick the repository **Labouraos**, branch **main**.
4. **Blueprint name**: `laboura-production`.
5. **Blueprint Path**: type `render.production.yaml` (instead of the default `render.yaml`). This is important: the default file describes other services.
6. Render lists three things to create. Check the names and stop if they differ:
   - `laboura-prod-api` (Web Service, Starter, Singapore)
   - `laboura-prod-worker` (Background Worker, Starter, Singapore)
   - `laboura-prod-redis` (Key Value, Starter, Singapore)
   If it shows `laboura-test...`, `laboura-api` or a **Free** plan, you picked the wrong file: go back to step 5. If Render shows a different plan name or price for "Starter", choose the $7 instance that does not sleep and tell Claude.

### C2. Type the values Render asks for

Render now asks for every setting that has no value in the file. Fill them in now. Leave a box empty only where the table says so. (The full list of every setting, with the fixed ones, is in [All production settings](#all-production-settings).)

| Setting | What to type | Can it be empty? |
| --- | --- | --- |
| `DATABASE_URL` | From A2 (port 6543, ending `?pgbouncer=true&connection_limit=5&sslmode=require`) | **No** |
| `DIRECT_URL` | From A2 (port 5432, ending `?sslmode=require`) | **No** |
| `SUPABASE_URL` | From A3 | **No** |
| `SUPABASE_SERVICE_ROLE_KEY` | From A3 | **No** |
| `CLOUDFLARE_ACCESS_TEAM_DOMAIN` | From B4, like `laboura.cloudflareaccess.com` | **No** |
| `CLOUDFLARE_ACCESS_AUD` | From B4 | **No** |
| `UIDAI_CERT_FINGERPRINTS` | See the box below | **No** |
| `COMPANY_LEGAL_NAME` | The company's registered name, like `Laboura Private Limited` (open question 6) | Yes (invoices then print `Laboura Private Limited`) |
| `COMPANY_ADDRESS` | The registered office address, one line (open question 6) | Yes, until known |
| `COMPANY_GSTIN` | The 15-character GSTIN, once issued | Yes, until issued |
| `COMPANY_CIN` | The Corporate Identity Number, like `U78100KA2026PTC232414` | Yes, until known (the app then hides it) |
| `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`, `GRIEVANCE_OFFICER_PHONE` | The Grievance Officer shown in the customer app (IT Rules 2021). Phone optional | Yes, until named (the app then says how to reach us instead) |
| `COMPANY_UPI_VPA` | The company's UPI ID from the bank, like `laboura@icici` (open question 5) | Yes, but payment links are refused until it is set |
| `COMPANY_UPI_PAYEE_NAME` | The account name as registered with the bank | Yes, same as above |
| `ALERT_WEBHOOK_URL` | A Slack (or similar) incoming-webhook address for error alerts | Yes (alerts then only go to the logs) |
| `WHATSAPP_ACCESS_TOKEN` | From Meta: a **permanent** System User token (Part G) | Yes, but no WhatsApp leaves until it is set |
| `WHATSAPP_PHONE_NUMBER_ID` | From Meta, WhatsApp Manager, the production number's **Phone number ID** | Same |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | From WhatsApp Manager, **Account tools**: the WhatsApp Business Account ID | Same |
| `WHATSAPP_APP_SECRET` | From the Meta app: **App settings**, **Basic**, **App secret** | Same (incoming messages and delivery reports are refused until set) |
| `WHATSAPP_VERIFY_TOKEN` | A new random password of 32 letters and numbers from your password manager. You type the same one in Meta in G2 | Same |
| `TELECMI_APP_ID`, `TELECMI_SECRET` | From TeleCMI (open question 4) | Yes, until TeleCMI is ready (calls then fail with "TELECMI_SECRET is not set") |
| `TELECMI_AGENTS` | Fallback only (10 Dec 2026): each calling phone (10 digits) to its TeleCMI agent id, like `{"9812300001":"101_1111112"}`. Normally leave empty: the CEO adds agents on screen (CEO menu, Calling agents) and a row there wins over this | Same |
| `TELECMI_WEBHOOK_KEY` | A new random password of 40 letters and numbers | Same |
| `TOLL_FREE_NUMBER` | Laboura's TeleCMI number | Same |
| `GOOGLE_PLACES_API_KEY` | Optional: address search through Google | Yes (OpenStreetMap is used) |
| `GOOGLE_TILES_DAILY_CAP` | Optional: Google map pictures a day in the app | Yes (3000) |
| `EXPO_ACCESS_TOKEN` | Only if "enhanced push security" is on in the Expo account | Yes |

> [!IMPORTANT]
> **`UIDAI_CERT_FINGERPRINTS`: the Aadhaar QR check.** The live server refuses to start until this matches the 9 UIDAI certificates in the code (`src/modules/aadhaar-qr/certs/`). On 29 Nov 2026 each was checked against UIDAI's own server. Paste this one line, exactly:
>
> ```text
> 49:E2:98:53:22:43:CE:28:E2:63:3A:7E:4F:40:3D:9C:A7:8C:BF:DA:8B:3B:BD:E7:03:24:83:72:73:BA:4D:31,BE:77:4A:BF:3D:E0:6E:5C:FB:A6:82:D3:E0:6D:00:0D:95:FF:6C:C3:CE:72:B3:9C:18:A1:9F:E5:7D:C8:17:FD,7F:72:17:58:2A:4D:7D:71:1C:4C:A4:16:8E:B2:22:57:3B:DF:08:4A:7A:DE:D8:F8:D0:C8:5C:47:A5:45:92:3B,00:57:3C:69:2C:F0:4F:BE:E1:13:AE:5F:D5:2F:2A:65:4D:36:1B:F8:EE:4D:06:C4:60:08:90:6B:36:DF:81:69,E0:30:4B:9E:61:EE:36:40:EC:DD:AE:2D:B4:B6:17:F2:E2:67:8F:57:DB:C2:82:6C:2F:86:AC:5C:04:F2:77:DF,35:57:5C:63:C7:21:06:E8:03:51:10:04:F9:4B:FD:A5:49:52:B2:CF:21:84:C3:CE:1A:AD:61:F1:96:4C:58:D0,E0:F0:F8:69:D3:2E:FC:7E:80:FA:E2:22:37:17:A5:6D:CF:8B:61:6F:82:0B:54:2A:49:E5:BD:5A:BF:1C:0F:7D,E0:F5:59:6D:2C:48:E1:9F:9C:C1:84:BC:CD:E7:12:9E:2D:89:87:F9:05:C7:3B:87:D1:85:1C:35:C6:22:D8:52,FC:F3:1A:3F:89:21:16:15:EB:D5:D4:49:AC:33:D8:D3:81:F6:54:D2:E2:D1:50:37:D5:CC:8D:4A:EB:72:F8:36
> ```
>
> These are public fingerprints, not secrets. The same list is pinned in `src/modules/aadhaar-qr/secure-qr.parser.spec.ts`. Optional re-check: open https://uidai.gov.in/en/data-and-download and confirm the newest certificates are still the ones in the code (the newest Offline e-KYC certificate is valid until 03 Feb 2029). If UIDAI lists one that is not in the code, ask Claude first. Later, if the server log says the fingerprints do not match, the code has a new certificate: ask Claude for the new line.

Click **Deploy Blueprint** (or **Apply**). Render creates the Key Value first, then builds the web service and the worker (several minutes).

Render makes these secrets by itself; nobody types or sees them: `JWT_SECRET`, `LOGIN_CODE_SECRET`, `STAFF_BOOTSTRAP_SECRET`, `CALL_ROUTING_KEY`, `PAYOUT_ACCOUNT_KEY`, `PERMANENT_BAN_HASH_KEY` (never change it later: old bans would stop matching) and `CUSTOMER_JWT_SECRET`. They are new, different from the test server's. The worker copies the ones it needs from `laboura-prod-api`.

### C3. Switch off Blueprint Auto Sync (do this straight away)

By default, Render applies the Blueprint again every time `render.production.yaml` changes on `main`, and **redeploys** the services when it does. That would put untested code on production.

1. In Render, click **Blueprints**, then `laboura-production`, then **Settings**.
2. Set **Auto Sync** to **No**. Save.

### C4. Check that auto-deploy is off

1. Open `laboura-prod-api`, **Settings**, **Build & Deploy**. **Auto-Deploy** must say **Off** (or "No"). If not, set it to Off and save.
2. Do the same on `laboura-prod-worker`.
3. Never switch these on. Production gets code only by [Releasing a change](#releasing-a-change-from-test-to-production).

### C5. Read the first deploy

1. Open `laboura-prod-api`, **Events**, the newest deploy. You should see, in order:
   - Build: `npm ci --include=dev && npx prisma generate && npm run build` ending without errors.
   - Pre-Deploy: `npm run migrate:deploy` printing `All migrations have been successfully applied.` This created every table in `laboura-production`.
   - Start: `Nest application successfully started` and `PROCESS_ROLE=web: serving the API; scheduled jobs run in the worker`.
2. Open `laboura-prod-worker`, **Logs**. Near the top: `Worker application context initialized and running (PROCESS_ROLE=worker)`.
3. If either stops with a line starting `Refusing to start` or naming a missing setting, see [If the server does not start](#if-the-server-does-not-start).

### C6. Check it is running

The address Render gives the web service is at the top of the `laboura-prod-api` page, like `https://laboura-prod-api.onrender.com` (it may have a few extra letters). Write it down: it is the **Render address** used in Part D.

1. Open `https://<Render address>/health`. It shows `"status":"ok"`.
2. Open `https://<Render address>/health/ready`. It shows `"status":"ready"`, `"postgres":"ok"`, `"redis":"ok"`, a `"worker"` part with `"status":"alive"`. Right after the first start, wait one minute and reload if a part is not ready yet.
3. In Supabase, **Table Editor**: tables such as `Staff`, `JobSeeker`, `Payment`, `PricingPolicy` exist. `Staff` and `JobSeeker` are **empty**.
4. Supabase, **Advisors**, **Security Advisor**, **Rerun**: no "RLS disabled in public" error.

---

## Part D: Connect app.laboura.in and field.laboura.in

| Address | What opens there |
| --- | --- |
| `https://app.laboura.in` | The staff login (`/login`) and portals (`/ceo`, `/manager`, `/team-lead`, `/finance`, `/call-agent`), the public pages for job seekers and businesses (`/p/...`), the customer app's server and the vendors' webhooks |
| `https://field.laboura.in` | Laboura Field, the installable app for field agents |

Both point at the same web service, `laboura-prod-api`.

### D1. Add both addresses in Render

1. Open `laboura-prod-api`, **Settings**, **Custom Domains**.
2. **+ Add Custom Domain**: `app.laboura.in`, **Save**.
3. **+ Add Custom Domain**: `field.laboura.in`, **Save**. (If Render offers `www` or the bare `laboura.in`, say no: those stay with the website.)

### D2. Add the two records in Cloudflare

1. Cloudflare, `laboura.in`, **DNS**, **Records**.
2. **Add record**: **Type** `CNAME`, **Name** `app`, **Target** the Render address from C6 **without** `https://` (like `laboura-prod-api.onrender.com`), **Proxy status**: **DNS only** (grey cloud). Save.
3. **Add record**: **Type** `CNAME`, **Name** `field`, the same **Target**, **DNS only**. Save.
4. If there is an `AAAA` record named `app` or `field`, delete it (Render does not use them). If a record named exactly `app` or `field` already exists, stop and ask.

### D3. Verify in Render and wait for the certificates

1. Back in Render, **Custom Domains**: click **Verify** next to each address. If it says not found, wait a few minutes and try again.
2. Wait until both show **Certificate Issued** (usually a few minutes).

### D4. Switch both records to "Proxied"

Only after both show **Certificate Issued**:

1. Cloudflare, **DNS**, **Records**: edit `app`, set **Proxy status** to **Proxied** (orange cloud), save. Do the same for `field`.
2. Both must be **Proxied**: the server counts two proxies in front of it (Cloudflare and Render), and the check in Part H fails otherwise.

### D5. Check

1. Open `https://app.laboura.in/health`: `"status":"ok"`.
2. Open `https://app.laboura.in/login`: first **Cloudflare's** page asks for your email and sends a code; after it, the Laboura staff sign-in page opens. (No account exists yet: that is Part E.)
3. Open `https://field.laboura.in` on a phone: the Laboura Field sign-in opens, **without** Cloudflare's page.
4. Open `https://<Render address>/login`: it answers "Cloudflare Access identity verification required". That is correct: the staff pages work only through app.laboura.in.

### D6. (Optional) Switch off the onrender.com address

Once D5 works: `laboura-prod-api`, **Settings**, **Custom Domains**, **Render Subdomain**: **Disabled**. Then nobody can reach the server around Cloudflare. If you do not see this switch, skip it. (After this, use `https://app.laboura.in` wherever this guide says "Render address".)

---

## Part E: The first CEO and the second CEO

Production starts with **no staff accounts**. Accounts from the test server do not exist here; everyone is added again on production.

> [!IMPORTANT]
> Never type the bootstrap secret, a temporary password or a login token into any other website (online "API testers" and similar). Use only the pages below, on app.laboura.in.

### E1. Create the first CEO

1. In Render, `laboura-prod-api`, **Environment**: find `STAFF_BOOTSTRAP_SECRET`, click the eye icon, copy it.
2. Open **`https://app.laboura.in/setup`**. Check the address bar shows exactly `app.laboura.in`.
   - **CEO name**, **CEO email** (optional), **Bootstrap secret** (from 1).
   - Click **Create the CEO account**. The page shows the **staff code** (like `CEO-00001`) and a **temporary password** (like `K7M4-Q2PX`), shown only once and valid for **72 hours**. Write both down.
   - This page works only while no staff account exists. After the first CEO it answers that set-up is already done.
3. Open **`https://app.laboura.in/login`** (Cloudflare asks for the CEO's email first; that email must be in the B4 policy).
   - Sign in with the **staff code** and the **temporary password**.
   - Take the live selfie (the computer or phone needs a camera).
   - Type your own password twice (at least 8 characters).
   - Scan the QR code into Google Authenticator, Microsoft Authenticator or Authy, and type the 6-digit code. Click **Set password**.
   - Sign in again with the staff code, the new password and a fresh 6-digit code. This also approves this browser as the CEO's device and opens `/ceo`.

### E2. Create the second CEO, on a different phone

Do this straight after E1. If the only CEO's phone is lost, nobody can get back in through the software.

1. As the first CEO: **Team & access** (`/ceo/team`), **+ Add staff**, **Co-founder (CEO-level)**. Write down the staff code and temporary password shown.
2. The second CEO signs in at `app.laboura.in/login` (their email must be in the Cloudflare policy), sets their password and the authenticator **on a different phone**.
3. Sign in once with the second account to check it works.

### E3. Add the staff

On **Team & access**, add Managers, Finance, Team Leads, call agents and field agents (each gets a staff code and a temporary password, valid 72 hours). Office staff sign in at **app.laboura.in/login**; their email must be in the Cloudflare policy (B4). Field agents install Laboura Field from **https://field.laboura.in** (iPhone: Safari, **Share**, **Add to Home Screen**; Android: Chrome, menu, **Install app**). Every phone is a new device on production, so their Team Lead approves it once.

---

## Part F: Settings the empty database does not have yet

The database changes create the settings tables with their **first** values, from early November. Several money rules changed since then. The test server was updated by hand; **production starts with the old values**. Before any real record, the CEO sets them on production.

### F1. Pricing & policy

As the CEO, open **`app.laboura.in/ceo/pricing`** (Pricing & policy). Set these (owner decisions of 1, 2 and 28 Nov / 1 Dec 2026; confirm them, open question 11):

| Setting on the screen | Production starts with | Set it to |
| --- | --- | --- |
| Placement fee, "% of first month's salary" | 50 | **15** |
| Placement fee, "GST %" | 18 | **0** (until Laboura is GST-registered) |
| Referral payout | ₹200 | **₹150** |
| No-bypass, "Penalty % on top of the fee" | 50 | **0** |
| First hire: fee / refund days / turned down | ₹499 / 15 / 2 | check they are **₹499 / 15 / 2** |
| Activation fee (job seeker) | ₹499 | check it is **₹499** |

Then **compare every other line** on this page with the same page on the test server (app.laboura.com/ceo/pricing), side by side, and copy any value that was changed there on purpose (for example working hours, "Still there?" minutes, signup reminders). Also compare **Trades** (`/ceo/pricing/trades`), **Areas** (`/ceo/pricing/areas`) and **Minimum wage** (`/ceo/pricing/minimum-wage`).

### F2. The go-live date

On the same screen, set the **go-live date** to the day staff start (7 or 8 Dec 2026). Payroll and leave count only from that day.

### F3. Company details

**C-Privacy**, **Company details**: fill in the company's CIN, registered office, GSTIN (if issued) and the Grievance Officer. Until then, the terms and agreements say "to be added after registration" (open question 6).

---

## Part G: WhatsApp (Meta) on production

Production sends every message and code on WhatsApp, through Meta's WhatsApp Cloud API. SMS is **off** (`SMS_PROVIDER_MODE=off`): an SMS is recorded as "failed", never as sent.

> [!WARNING]
> **One WhatsApp number, one server.** A Meta app sends incoming messages and delivery reports to **one** webhook address. If the test server uses the same number or the same Meta app, after G2 its replies go to production. Decide which number production uses before G2 (open question 3).

### G1. The token and the number

1. In **Meta Business Settings**, **System users**: create (or open) a system user with **Admin** access to the WhatsApp Business Account and the Meta app. **Generate new token** for the app, with the permissions `whatsapp_business_messaging` and `whatsapp_business_management`, **no expiry**. Paste it into Render (`laboura-prod-api`, **Environment**) as `WHATSAPP_ACCESS_TOKEN`. Do not use the 24-hour test token from the app's "API Setup" page.
2. Check `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_BUSINESS_ACCOUNT_ID` (C2) are the production number's.
3. **Save Changes**. The worker copies these three from `laboura-prod-api` by itself.

### G2. The webhook

1. Meta app (developers.facebook.com), **WhatsApp**, **Configuration**, **Webhook**, **Edit**:
   - **Callback URL**: `https://app.laboura.in/whatsapp/webhook`
   - **Verify token**: the same value as `WHATSAPP_VERIFY_TOKEN` in Render.
   - Click **Verify and save**. It must succeed.
2. **Webhook fields**: subscribe to **messages** (incoming messages and the sent / delivered / read / failed reports).

### G3. Templates

Every template the software sends is listed in `docs/whatsapp-templates.md` (name, category, language `en`, body, sample values). Each must be **Approved** in WhatsApp Manager under the production WhatsApp Business Account. A template that is not approved is refused by Meta, and with SMS off that message does not reach the person.

### G4. Test

Ask Claude for the safest test on production (for example a staff action that sends a code to your own phone). You must receive it on WhatsApp, and the message log must show it as delivered.

---

## Part H: The visitor-address check (a hard gate before go-live)

Sign-in limits count per visitor address, so the server must see each visitor's real address. Production runs with `TRUST_PROXY_HOPS=2` (Cloudflare and Render in front of it).

1. Sign in as the CEO on a phone using **mobile data** (not Wi-Fi), at `app.laboura.in/login`.
2. In the same browser, open `https://app.laboura.in/health/proxy-check`.
3. **Pass**: `clientAddress` is `public` **and** `trustProxyHops` (2) is **not bigger than** `forwardedForEntries`.
4. Anything else: stop and tell Claude what the three values are. Do not go live. (`TRUST_PROXY_HOPS` is fixed in `render.production.yaml`; changing it is a code change that goes through the release steps.)

---

## Part I: Test one restore

A backup you have never restored is a hope, not a backup. Once before the first real record, then every three months. It does not touch the live database.

1. Supabase, `laboura-production`, **Database**, **Backups**. The first daily backup appears the day after the project was created.
2. **Restore to a New Project** tab: pick the newest backup, **Restore**. (Never the plain **Restore** button on the live project: that replaces the live database.)
3. When the new project is ready, open its **SQL Editor** and run:
   ```sql
   SELECT 'Staff' AS tbl, count(*) FROM "Staff" UNION ALL
   SELECT 'PricingPolicy', count(*) FROM "PricingPolicy" UNION ALL
   SELECT 'Trade', count(*) FROM "Trade";
   ```
   Run the same on `laboura-production`. The numbers should match (or the live ones be a little higher).
4. Write down the date, the backup used, how long it took and the counts, and ask Claude to add them to `docs/DISASTER_RECOVERY.md`.
5. Delete the scratch project: **Project Settings**, **General**, **Delete project**.

---

## All production settings

Every setting production uses, grouped. `render.production.yaml` holds the fixed ones; Render makes the generated ones; Agastya types the rest in the Render dashboard (`laboura-prod-api`, **Environment**). The worker copies what it needs from `laboura-prod-api`, so each value is typed **once**.

**Columns:** *Where from*: **fixed** = written in `render.production.yaml` (put back on every Blueprint sync; to change one, ask Claude), **generated** = Render makes it, **typed** = Agastya types it. *Secret*: treat it like a password. *Refuses to start*: checked in the code; "yes" means the web service and/or the worker stops at start-up without a correct value.

### Setup and addresses

| Setting | What it is | Where from | Secret | Refuses to start without it? |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | `production`: switches on the strict start-up checks | fixed | no | It is what turns the checks on |
| `PROCESS_ROLE` | `web` on the web service, `worker` on the worker | fixed | no | Yes, if misspelt (`process-role.ts`) |
| `LABOURA_SETUP` | `live`: no on-screen codes, no pretend SMS, no mock human check, UIDAI pinned | fixed | no | It is what turns the live checks on |
| `PUBLIC_APP_URL` | `https://app.laboura.in`: every link sent by WhatsApp starts with it | fixed | no | **Yes**: missing, or not `https://` (`public-link.ts`) |
| `FIELD_HOST` | `field.laboura.in`: opens Laboura Field at its root | fixed | no | No (Field still at `/field`) |
| `TRUST_PROXY_HOPS` | `2`: Cloudflare + Render in front of the app | fixed | no | Yes, if not a whole number 0–5 (`trust-proxy.ts`) |
| `WORKER_HEARTBEAT_CHECK` | `true` on the web service: `/health/ready` fails when the worker stops | fixed | no | No |

### Database and job queue

| Setting | What it is | Where from | Secret | Refuses to start without it? |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | Supabase transaction pooler address (A2) | typed | **yes** | **Yes**: the database connection at start fails |
| `DIRECT_URL` | Supabase session pooler address, for database changes (A2) | typed | **yes** | **Yes**: the Pre-Deploy step (migrations) stops, so no new version goes live |
| `REDIS_HOST`, `REDIS_PORT` | The job queue's private address | from `laboura-prod-redis` (automatic) | no | Web: no (starts, `/health/ready` fails). Worker: **yes**, it stops with "Worker cannot reach Redis" and Render restarts it |
| `REDIS_TLS` | `false`: the private address has no TLS | fixed | no | No |

### Keys Render generates

| Setting | What it is | Where from | Secret | Refuses to start without it? |
| --- | --- | --- | --- | --- |
| `JWT_SECRET` | Signs staff sign-ins | generated | **yes** | **Yes**, missing or under 32 characters (`jwt-secret.ts`) |
| `LOGIN_CODE_SECRET` | Makes the 6-digit login codes | generated | **yes** | **Yes**, same (`login-code.secret.ts`) |
| `CALL_ROUTING_KEY` | Encrypts staff phone numbers used for calls | generated | **yes** | **Yes**, same (`call-routing-key.ts`) |
| `PAYOUT_ACCOUNT_KEY` | Encrypts payout UPI and bank details | generated | **yes** | **Yes**, same (`payout-account-key.ts`) |
| `PERMANENT_BAN_HASH_KEY` | Keys the hashes of permanently banned people. **Never change it** | generated | **yes** | **Yes**, same, and the `.env.example` value is refused (`permanent-ban.check.ts`) |
| `CUSTOMER_JWT_SECRET` | Signs customer app sign-ins (separate from staff) | generated | **yes** | No (checked when first used: at least 32 characters, different from `JWT_SECRET`) |
| `STAFF_BOOTSTRAP_SECRET` | Needed once, to create the first CEO (E1) | generated | **yes** | No (`/setup` refuses without it) |
| `JWT_EXPIRES_IN` | `15m`: how long a staff token lasts | fixed | no | No |

### Uploaded files

| Setting | What it is | Where from | Secret | Refuses to start without it? |
| --- | --- | --- | --- | --- |
| `CANDIDATE_PHOTO_STORAGE_MODE`, `BUSINESS_PHOTO_STORAGE_MODE`, `AGREEMENT_STORAGE_MODE`, `RECORDING_STORAGE_MODE` | `supabase`: uploads go to the four private buckets | fixed | no | **Yes**, unless all four are `supabase` (`durable-storage.ts`) |
| `SUPABASE_URL` | The Supabase project address (A3) | typed | no | **Yes** (`durable-storage.ts`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Lets the server read and write the buckets (A3) | typed | **yes** | **Yes** (`durable-storage.ts`) |

### Security checks

| Setting | What it is | Where from | Secret | Refuses to start without it? |
| --- | --- | --- | --- | --- |
| `UIDAI_CERT_FINGERPRINTS` | The UIDAI certificate fingerprints for the Aadhaar QR check (C2 box) | typed | no | **Yes**: missing or not matching the code (`uidai-certificates.ts`), on the web service and the worker |
| `CLOUDFLARE_ACCESS_ENFORCED` | `true`: staff pages need Cloudflare's identity check | fixed | no | It is what makes the two below required |
| `CLOUDFLARE_ACCESS_TEAM_DOMAIN` | Like `laboura.cloudflareaccess.com` (B4) | typed | no | **Yes**, while enforced (`cloudflare-access.verifier.ts`) |
| `CLOUDFLARE_ACCESS_AUD` | The Access application's AUD tag (B4) | typed | no | **Yes**, while enforced |
| `CUSTOMER_OTP_TEST_MODE` | `off`: the customer app never shows a code | fixed | no | **Yes**, if `on` on the live setup |
| `CUSTOMER_SIGNIN_MODE` | `pin` until Meta approves the WhatsApp `verification_code` template, then `otp` (owner, 10 Dec 2026): customers sign in with the mobile number and a 4-digit PIN, no codes | fixed | no | No |
| `HUMAN_CHECK_PROVIDER_MODE` | `none` for now: the "are you a person" check after repeated customer code requests refuses everyone, until a real provider is chosen (open question 7) | fixed | no | **Yes**, if `mock` or unset on the live setup |
| `CUSTOMER_OTP_DAILY_LIMIT` | `3000` customer codes a day before sending pauses and an alert goes out | fixed | no | No |

### Company and money

| Setting | What it is | Where from | Secret | Refuses to start without it? |
| --- | --- | --- | --- | --- |
| `COMPANY_LEGAL_NAME` | Printed on invoices (the CEO's Settings value wins when set) | typed | no | No |
| `COMPANY_ADDRESS` | The registered office, on invoices | typed | no | No |
| `COMPANY_GSTIN` | The GSTIN, once issued | typed | no | No |
| `COMPANY_CIN` | The Corporate Identity Number; the app's Privacy, Help and receipts (Settings value wins) | typed | no | No |
| `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`, `GRIEVANCE_OFFICER_PHONE` | The Grievance Officer in the app (Settings value wins) | typed | no | No |
| `COMPANY_UPI_VPA` | The company UPI ID: every payment link and QR code pays into it | typed | no | No, but every payment link is refused until set, and `/health` says "UPI collection not configured" |
| `COMPANY_UPI_PAYEE_NAME` | The name payers see in their UPI app | typed | no | No, same |
| `ALERT_WEBHOOK_URL` | Where error alerts are posted (Slack or similar) | typed | **yes** (anyone with it can post) | No |

### Vendors

| Setting | What it is | Where from | Secret | Refuses to start without it? |
| --- | --- | --- | --- | --- |
| `SMS_PROVIDER_MODE` | `off`: WhatsApp only; an SMS is recorded as failed, never as sent | fixed | no | **Yes**, if `mock` or unset on the live setup (`no-pretend-sms.ts`), or an unknown value |
| `OTP_PROVIDER_MODE` | `mock`: the built-in code maker behind WhatsApp (no SMS gateway). On live it never shows or logs a code. With SMS off the code screens show no "Send by SMS", and a code asked for by SMS anyway answers "SMS is not available" (409) | fixed | no | Yes, if an unknown value |
| `WHATSAPP_PROVIDER_MODE` | `meta`: real WhatsApp through Meta | fixed | no | Yes, if an unknown value |
| `WHATSAPP_ACCESS_TOKEN` | Meta permanent system user token (G1) | typed | **yes** | No (every WhatsApp fails until set) |
| `WHATSAPP_PHONE_NUMBER_ID` | The production number's id in Meta | typed | no | No (same) |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | The WhatsApp Business Account the templates are under | typed | no | No |
| `WHATSAPP_APP_SECRET` | Checks that webhook reports really come from Meta | typed | **yes** | No (incoming messages and delivery reports refused until set) |
| `WHATSAPP_VERIFY_TOKEN` | Typed in Meta's webhook set-up (G2) | typed | **yes** | No (same) |
| `TELEPHONY_PROVIDER_MODE` | `telecmi`: calls through TeleCMI. Until its keys are in, a call fails with a clear message (never a pretend call) | fixed | no | Yes, if an unknown value |
| `TELECMI_APP_ID`, `TELECMI_SECRET` | TeleCMI app id and app secret | typed | secret: **yes** | No (calls fail until set; call reports are refused without `TELECMI_APP_ID`) |
| `TELECMI_AGENTS` | Fallback only: calling phone → TeleCMI agent id, as JSON (agents are normally added on the Calling agents screen) | typed | no | No |
| `TELECMI_WEBHOOK_KEY` | At least 32 characters; part of the call-report address given to TeleCMI | typed | **yes** | No (call reports refused until set) |
| `TOLL_FREE_NUMBER` | Laboura's TeleCMI number | typed | no | No |
| `PAYMENT_PROVIDER_MODE` | `mock`: no card gateway. UPI goes straight to the bank account and needs none (open question 8) | fixed | no | Yes, if an unknown value |
| `CARD_PAYMENTS_ENABLED` | `false`: UPI first, no "Pay by card" on the pay page; the card start answers "Card payments are not available" (409). When Razorpay is set up (open question 8): `PAYMENT_PROVIDER_MODE=razorpay`, the Razorpay keys and webhook secret (at least 32 characters), then Claude sets this to `true`. Even `true` offers no card on the live setup while the gateway is the pretend one | fixed | no | No |
| `CUSTOMER_PUSH_PROVIDER_MODE` | `mock`: app notifications are written to the log. `real` before customers start (open question 10) | fixed | no | Yes, if an unknown value |
| `EXPO_ACCESS_TOKEN` | Only if "enhanced push security" is on in Expo | typed | **yes** | No |
| `GOOGLE_PLACES_API_KEY` | Optional: typed address search through Google Places | typed | **yes** | No |

**Count:** 58 settings on `laboura-prod-api`: 24 fixed, 2 from the Key Value, 7 generated, 25 typed (of which 7 must be filled before the first start: the two database addresses, the two Supabase storage values, the two Cloudflare values and the UIDAI fingerprints). The worker has 41: 16 fixed, 2 from the Key Value and 23 copied from `laboura-prod-api` (nothing is typed twice).

### Not set on production (and when that changes)

| Setting | Why not now |
| --- | --- |
| `SMS_API_KEY`, `SMS_API_URL`, `DLT_SENDER_ID`, `DLT_TEMPLATE_ID`, `DLT_ENTITY_ID`, `SMS_DLT_TEMPLATE_IDS` | SMS is off. When the SMS gateway and DLT templates are ready, Claude adds them and switches `SMS_PROVIDER_MODE` to `real` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAYX_WEBHOOK_SECRET`, `RAZORPAYX_ACCOUNT_NUMBER`, `PAYMENT_WEBHOOK_SECRET`, `PAYOUT_WEBHOOK_SECRET` | No card gateway yet (open question 8). Refunds and payouts are released by the CEO or Finance and paid from the bank |
| `BANK_FEED_WEBHOOK_SECRET` | Only with a bank-feed vendor. Until then Finance adds bank credits from the statement (FN-MoneyIn) |
| `TELEPHONY_WEBHOOK_SECRET`, `MESSAGE_WEBHOOK_SECRET` | The generic telephony and message webhooks. TeleCMI reports use `TELECMI_WEBHOOK_KEY`; Meta uses `/whatsapp/webhook`. Without a secret these webhooks refuse everything (fail closed) |
| `TELEPHONY_VENDOR` | Only for the older "real" calling vendor, not TeleCMI |
| `STORE_REVIEW_PHONE`, `STORE_REVIEW_CODE` | Only while Google Play or the App Store reviews a build that talks to **this** server. Both or neither; remove both after the review |
| `GOOGLE_CLIENT_ID_*`, `APPLE_CLIENT_ID_*`, `GOOGLE_NONCE_REQUIRED` | The customer app signs in by mobile number only (24 Nov) |
| `CUSTOMER_REFERRAL_LEADS`, `CUSTOMER_WORKER_LEFT_REPORTS` | Off by default until the office side uses them |
| `BREAK_GLASS_SECRET` | Only during an emergency for a locked-out single CEO (DEPLOY.md, Step 11, on `laboura-prod-api`), then deleted |
| Anything starting `KYC_`, `AADHAAR_QR_`, `ID_CHECK_` | **Never.** The server refuses to start if any is set |

---

## Releasing a change from test to production

Every change goes to the **test server first**. Production only ever gets a commit that was tested there, deployed **by hand**.

### Each release

1. **The change reaches `main`.** The test server (`laboura-test-jei0`) deploys it by itself.
2. **Test it** on app.laboura.com / field.laboura.com.
3. **Note the commit.** Render, `laboura-test-jei0`, **Events**: the newest "Deploy live" line shows a short commit code (7 letters and numbers, like `ec49c6d`) and its message. Write both down. That is the commit you release.
4. **Check GitHub.** On github.com/AgastyaKancharla/Labouraos, **Commits**: that commit has a green tick (the automated tests passed). If it shows a red cross, stop and ask Claude.
5. **Ask Claude two questions** about everything between the last release and this commit: "Does it change the database?" and "Does it change `render.production.yaml` or need a new setting?" A database change is fine but release it **outside working hours**. A new setting: add it in Render (`laboura-prod-api`, **Environment**) **before** step 6.
6. **Deploy the web service.** Render, `laboura-prod-api`, **Manual Deploy**, **Deploy a specific commit**, pick the commit from step 3 (check the code and the message). Wait until the deploy says **Live**. Its Pre-Deploy step applies any database change first; if it fails, the old version keeps running, but when several database changes were waiting, the ones before the failing one may already be applied: stop and ask Claude before anything else (Prisma marks the failed one, and it must be resolved before the next deploy).
   - If your Render only offers **Deploy latest commit**: use it only if the newest commit on `main` is exactly the one from step 3 (same code as the newest deploy on `laboura-test-jei0`). If anything newer reached `main`, wait and ask Claude.
7. **Deploy the worker** with the **same commit**: `laboura-prod-worker`, **Manual Deploy**, the same commit. Wait for **Live**.
8. **Check**: `https://app.laboura.in/health/ready` shows `"status":"ready"` and the worker `alive`. Sign in once at app.laboura.in/login.
9. **Write it down** (a simple release log): date, time, commit code, what changed, who deployed.

### Never

- Never switch on Auto-Deploy on the production services, or **Auto Sync** on the `laboura-production` Blueprint.
- Never deploy a commit that has not been live on the test server.
- Never change a fixed setting (`render.production.yaml`) in the dashboard: it lasts only until the next Blueprint sync. Ask Claude to change the file.

### When `render.production.yaml` itself changes

1. Claude changes the file in a normal change; it reaches `main` and is tested like any other (the test server ignores this file).
2. Do steps 1 to 5 above.
3. At step 6, instead of Manual Deploy: Render, **Blueprints**, `laboura-production`, **Manual Sync**. Render shows what will change; check it, then apply. A sync redeploys the services with the **newest commit on `main`**, so do it only when that newest commit is the tested one (step 6's rule).
4. Then steps 8 and 9.

### Going back (rollback)

Render, `laboura-prod-api`, **Events**, an earlier successful deploy, **Rollback**; then the same on `laboura-prod-worker`. **If the release you are undoing changed the database, ask Claude first**: a rollback does not undo database changes.

### An urgent fix

The same steps, faster. There is no shortcut that skips the test server.

---

## The customer app on production

**Which build profile:** `production` in `customer/eas.json` (the Play Store app bundle; channel `production`).
**Which setting:** `EXPO_PUBLIC_API_URL`, the server address the app talks to (`customer/app.config.js`, `customer/src/api/config.ts`). It is put into the app when it is built or updated, not read at run time.

**Since 4 Dec**, `eas.json`'s `production` profile has its own `EXPO_PUBLIC_API_URL`: `https://app.laboura.in`. So **a production build made now talks to production** (which must be live first); `base`, `preview` and `development` stay on the test server (`https://app.laboura.com`). A build for testing before production is live: use `preview`. (`customer/src/api/buildProfiles.test.ts` checks this.)

Before customers start (after Play approval), in this order:

1. Production is live and tested (this guide), and the [go-live checklist](#go-live-checklist) is ticked, including its customer app part.
2. ~~Claude changes `customer/eas.json`~~ Done (4 Dec): the `production` profile has its own `"EXPO_PUBLIC_API_URL": "https://app.laboura.in"` (the `base`, `preview` and `development` profiles stay on app.laboura.com). The link pages address (`EXPO_PUBLIC_LINK_PAGES_URL`) follows the API address by itself.
3. On **expo.dev**, project `laboura`, **Environment variables**, environment **production**: add `EXPO_PUBLIC_API_URL` = `https://app.laboura.in` (not secret). Over-the-air updates (`eas update --channel production --environment production`) read the server address from here, so it must match step 2.
4. Then either:
   - **a new store build**: `eas build -p android --profile production`, submit it to Play (a new review); or
   - **an over-the-air update** to the build Play already approved: `eas update --channel production --environment production`. Phones pick it up the next time the app opens.
   Which one depends on which build Play is reviewing and where it points (open question 9).
5. If Google Play reviews a build that talks to production, set `STORE_REVIEW_PHONE` and `STORE_REVIEW_CODE` on `laboura-prod-api` during that review only (both or neither), then remove both.

---

## Go-live checklist

Up to here production may hold **no** real record. Tick every line before the first real job seeker, business or partner is entered. This list includes every line of DEPLOY.md Step 9.

**Database and backups**
- [ ] Supabase `laboura-production` is on **Pro** (daily backups).
- [ ] Part I (test one restore) done once and written down in `docs/DISASTER_RECOVERY.md`.
- [ ] Supabase **Security Advisor** shows no "RLS disabled" errors, and the **Data API is off** (A4).
- [ ] The four buckets exist and are **private** (A3).
- [ ] No test data in production: `Staff` holds only the real staff you added; `JobSeeker` and `Business` were empty at the start.

**Servers and deploys**
- [ ] `laboura-prod-api` and `laboura-prod-worker`: **Auto-Deploy Off** (C4). Blueprint `laboura-production`: **Auto Sync No** (C3).
- [ ] `https://app.laboura.in/health/ready` is `ready`, with `postgres`, `redis` and the worker `alive`.
- [ ] An uptime monitor (for example UptimeRobot) watches `https://app.laboura.in/health/ready` and emails Agastya when it fails.
- [ ] `ALERT_WEBHOOK_URL` is set, so errors reach a person and not only the logs.

**Access and security**
- [ ] **Cloudflare Access is on**: `CLOUDFLARE_ACCESS_ENFORCED` is `true` (fixed in `render.production.yaml`), and `app.laboura.in/login` shows Cloudflare's email check first (D5).
- [ ] The Cloudflare policy holds only current staff emails.
- [ ] **Part H passes** (`/health/proxy-check`: `public`, and `trustProxyHops` not bigger than `forwardedForEntries`).
- [ ] Two CEO accounts, with authenticators on two different phones (E2).
- [ ] **The UIDAI certificate is confirmed** (C2 box), and a freshly downloaded e-Aadhaar (or a new card) scanned on production says "Aadhaar verified by UIDAI", not "newer than our check supports". (Do this with a real person who is being registered anyway, or ask Claude for a way that leaves no test record.)
- [ ] All production secrets are new (Render generated them; none is copied from the test server).
- [ ] The GitHub repository is **private** (DEPLOY.md "Before any real data"). Today it is public (open question 12).

**Company, money and rules**
- [ ] `COMPANY_LEGAL_NAME` (`LABOURA PRIVATE LIMITED`), `COMPANY_CIN` (`U78100KA2026PTC232414`), `COMPANY_GSTIN` (once issued) and `COMPANY_ADDRESS` are the real values, otherwise invoices print placeholders. The Grievance Officer is set (`GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`, or C-Privacy in Settings). Company details on C-Privacy are filled (F3).
- [ ] `COMPANY_UPI_VPA` and `COMPANY_UPI_PAYEE_NAME` are set; `/health` no longer says "UPI collection not configured".
- [ ] **Pricing & policy matches the owner's current rules** (F1): 15%, GST 0, referral ₹150, no-bypass penalty 50% on top of the fee (owner 5 Dec), first hire ₹499 / 15 days / 2. Trades, areas and minimum wage compared with the test server.
- [ ] The **go-live date** is set (F2).

**Messages and calls**
- [ ] WhatsApp: the token is permanent, the webhook is verified (G2), every template in `docs/whatsapp-templates.md` is **Approved**, and the test in G4 arrived and shows as delivered.
- [ ] The test server no longer uses the production WhatsApp number or Meta app webhook (open question 3).
- [ ] TeleCMI keys are in and one call rings an agent's phone (or the team knows calls from the console will not ring until they are, open question 4).

**People**
- [ ] Every staff member's account is created on production; field agents installed Laboura Field from `https://field.laboura.in` and their phones are approved.
- [ ] Staff know the addresses: office **app.laboura.in/login**, field **field.laboura.in**, and that app.laboura.com is the test server.

**Customer app, before it opens to the public** (not needed for the staff start)
- [ ] `LABOURA_SETUP` is `live` and `HUMAN_CHECK_PROVIDER_MODE` names a **real** CAPTCHA or device attestation provider (open question 7). The live setup already refuses to start with the mock human check and with `CUSTOMER_OTP_TEST_MODE=on`.
- [ ] `CUSTOMER_PUSH_PROVIDER_MODE` is `real` and a push arrived on a real phone (open question 10).
- [ ] The customer app's production build or update talks to `https://app.laboura.in` ([The customer app on production](#the-customer-app-on-production)).
- [ ] Card payments: the card button is hidden on production (`CARD_PAYMENTS_ENABLED=false`, done 4 Dec) until Razorpay is set up (open question 8); `https://app.laboura.in/health` says `"cardPayments": false`.

---

## If the server does not start

Open the service, **Logs** (or **Events**, the failed deploy). The first error line says why. Most common on production:

| The log says | Do this |
| --- | --- |
| `Refusing to start in production: UIDAI_CERT_FINGERPRINTS is not set` / `does not match` | Paste the line from the C2 box into `UIDAI_CERT_FINGERPRINTS` on `laboura-prod-api`. If it says "does not match" with the right line, ask Claude (the code has a new certificate) |
| `CLOUDFLARE_ACCESS_TEAM_DOMAIN and CLOUDFLARE_ACCESS_AUD must be set when Cloudflare Access is enforced` | Fill both from B4 |
| `Refusing to start in production: uploaded files would be kept in memory` | A `*_STORAGE_MODE` was changed in the dashboard. Ask Claude (they are fixed in the file) |
| `file storage is set to Supabase but SUPABASE_URL ... is empty` | Fill `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (A3) |
| `Refusing to start the live setup with the pretend SMS sender` | `SMS_PROVIDER_MODE` was changed. It must be `off` (or `real`) on both services. Ask Claude |
| `HUMAN_CHECK_PROVIDER_MODE=mock is not allowed on the live setup` | Same: the file sets `none`; something changed it. Ask Claude |
| `PUBLIC_APP_URL ...` | It must be `https://app.laboura.in` (fixed in the file). Ask Claude |
| `Environment variable not found: DIRECT_URL` (Pre-Deploy) | Fill `DIRECT_URL` (A2) |
| `prepared statement already exists` | `DATABASE_URL` is missing `?pgbouncer=true&connection_limit=5&sslmode=require` at the end |
| `P1001` or `password authentication failed` | The password in `DATABASE_URL` / `DIRECT_URL` is wrong or has symbols (A1, A2) |
| `Worker cannot reach Redis` (worker keeps restarting) | Check `laboura-prod-redis` is running; `REDIS_PASSWORD` must not be set |
| `Refusing to start in production: KYC_... is set` | Delete that setting from both services |

More causes and fixes: DEPLOY.md, "Troubleshooting".

---

## Small code changes before staff start (for Claude)

Found while writing this guide. None needed a decision from Agastya. All five are done (4 Dec, PR "Production small fixes"); each still has to be released through the test server before the staff start:

- [x] 1. **Laboura Field told office staff to "sign in at app.laboura.com"** (the test server). Now the server builds the sentence from its own `PUBLIC_APP_URL` (`src/common/auth/staff-app.ts` `fieldAppOnlyMessage`): production says "Please sign in at app.laboura.in/login.", the test server app.laboura.com/login. Laboura Field shows the address the server names (`field/src/i18n/en.ts` `fa01.notForThisApp` with `{address}`, read by `officeAddressFromRefusal` in `field/src/api/endpoints/auth.ts`); no host is written in the app. The break-glass command names the same address.
- [x] 2. **The bare address `app.laboura.in/` answered "Cloudflare Access identity verification required".** A browser opening `/` without a valid Cloudflare Access token is now sent to `/login` (302, `SiteRoutingMiddleware`), where Cloudflare Access asks who the person is. Access stays enforced: `/login` and every staff page still answer 403 without a token, and `/` itself is never served without one.
- [x] 3. **"Send by SMS" did nothing on production.** While `SMS_PROVIDER_MODE=off`, `GET /health` (and the customer app's `GET /config`) says `"smsCodes": false`, and every code screen hides "Send by SMS": the office web app (`OtpVerification`, CA09's vacancy code), the public pages (`OtpBlock`, also opened inside the customer app) and Laboura Field (`SendBySms` on FA06, FA07, FA23 and the owner's code step). The customer app has no "Send by SMS". A code asked for by SMS anyway answers `409 SMS_NOT_AVAILABLE` ("SMS is not available…"). Links sent by SMS (not codes) keep their button: the SMS is recorded as failed and the screen says so. The test server (SMS mock) is unchanged.
- [x] 4. **The "card" button on the pay page.** New setting `CARD_PAYMENTS_ENABLED`: `false` on production (render.production.yaml), `true` on the test setups (render.yaml, render.free.yaml). While off, the pay page shows no "Pay by card" (and drops a card option a bank API might offer), the card start answers `409 CARD_PAYMENTS_OFF`, and `GET /health` says `"cardPayments": false`. The live setup never offers the pretend gateway even if the setting is `true`: it needs `PAYMENT_PROVIDER_MODE=razorpay` (or `real`), the Razorpay keys and a webhook secret of at least 32 characters (`src/modules/payment/card-payments.ts`, DEPLOY.md).
- [x] 5. **DEPLOY.md said a temporary password lasts 24 hours**; it now says 72, like the code (`temporary-password.ts`).
- [x] 6. **The customer app's store build** (`customer/eas.json` `production`) now talks to `https://app.laboura.in`; `preview` and `development` stay on app.laboura.com ([The customer app on production](#the-customer-app-on-production)). Laboura Field has no EAS build profiles (its web build talks to the address that served it).

- [x] 7. **The "Share on WhatsApp" / Copy text for a new staff member's temporary password** named app.laboura.com and field.laboura.com. Every answer with a temporary password now carries `signIn: { office, field }`, from this server's `PUBLIC_APP_URL` and `FIELD_HOST` (`staffSignInAddresses` in `src/common/auth/staff-app.ts`; Laboura Field is `/field` on the office address when `FIELD_HOST` is empty), and the text (`web/src/i18n/staffAccess.ts` `access.temp.message`) names those: production says app.laboura.in/login and field.laboura.in.

---

## Open questions for Agastya

Each one blocks something. The answers go to Claude (never a secret: Agastya types secrets in the dashboards himself).

| # | Question | What it blocks |
| --- | --- | --- |
| 1 | **laboura.in's DNS:** where is laboura.in registered (Hostinger?), and is it OK to move its nameservers to Cloudflare (free plan)? Cloudflare Access only works on traffic through Cloudflare. | **Production cannot start** (Cloudflare Access is on from the first start) and staff cannot sign in. Part B onwards |
| 2 | **Staff emails for Cloudflare Access:** the list of emails allowed to open the staff login (CEOs, Managers, Finance, Team Leads, call agents). Does every office staff member have an email they can read at work? | Office staff signing in at app.laboura.in/login |
| 3 | **WhatsApp on production:** is Meta business verification done, and which number does production use? Is it separate from the test server's (one Meta app sends replies and delivery reports to one server)? Is the display name approved, are all templates in `docs/whatsapp-templates.md` approved for that account, and is there a permanent system user token? | Every message and code on production (registration links, payment links, codes to job seekers and businesses). With SMS off there is no fallback |
| 4 | **TeleCMI:** is the account ready? App id, app secret, each agent's TeleCMI agent id and calling phone, Laboura's number, the number of channels; and the answers to the TeleCMI support questions in `docs/testing/telecmi-research-4dec.md` (section 8; the call report no longer needs to echo `custom`: since 4 Dec it is also matched by agent + number + time)? | Calls from the call agent console (they fail until the keys are in) and the missed-call list |
| 5 | **UPI:** the company current account's UPI ID and the exact payee name. | Every payment link and QR code: the ₹499 registration and business fees |
| 6 | **Company legal details:** registered name, registered office address, CIN, GSTIN (if any), and the Grievance Officer's name and contact. | Correct invoices, and the terms, agreements and privacy texts (they say "to be added after registration" until filled) |
| 7 | **Human check for the customer app:** which provider (Google reCAPTCHA / Play Integrity on Android, App Attest on iPhone)? Production starts with `none`, which refuses every human check. | The **customer app launch** (customers asking for several codes would be stuck). Not the staff start |
| 8 | **Card payments:** set up Razorpay now, or hide the card option on production until later? | Payers who tap "card" on a pay page (it leads nowhere today); a decision before real payments |
| 9 | **The app in Play review:** which build is it (profile, date), and does it talk to app.laboura.com (test)? After approval, switch it to production with a new store build or an over-the-air update? | The customer launch on production |
| 10 | **Push notifications:** has the Firebase key (FCM V1 service account) been uploaded to the Expo project, so `CUSTOMER_PUSH_PROVIDER_MODE` can be `real`? | App notifications to customers (the in-app inbox works without it) |
| 11 | **Production prices:** confirm the values in F1 (15%, GST 0, referral ₹150, no-bypass penalty 50% on top of the fee (owner 5 Dec), first hire ₹499 / 15 days / 2) and the go-live date (7 or 8 Dec). | Correct fees, agreements and payroll from day one |
| 12 | **GitHub repository:** it is **public** today. DEPLOY.md requires it private before real data. OK to make it private (Render keeps access through its GitHub connection; GitHub Actions minutes for private repos may cost)? | The go-live checklist |
| 13 | **Database region:** Singapore (next to Render, as DEPLOY.md says) or Mumbai (like the test database)? It cannot be changed after the project is created. | Part A1 |
| 14 | **Alerts and uptime:** which Slack channel (or other) for `ALERT_WEBHOOK_URL`, and which email for the uptime monitor? | Someone being told when production fails |

---

## Where things are

- `render.production.yaml`: the production Blueprint (this guide, Part C).
- `DEPLOY.md`: the general guide (test setup, free tier, all settings, webhooks, break-glass, troubleshooting).
- `docs/DISASTER_RECOVERY.md`: backups and restores.
- `docs/whatsapp-templates.md`: every WhatsApp template to submit.
- `customer/eas.json`, `customer/app.config.js`: the customer app builds.
