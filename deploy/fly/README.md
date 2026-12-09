# Production on Fly.io, Mumbai (the India setup)

This replaces Part C and Part D of `docs/PRODUCTION_SETUP.md` (those describe Render,
which has no India region). Everything else in that document still applies: Supabase
(Part A, already created in Mumbai), Cloudflare (Part B), the first CEO (Part E), the
settings in the app (Part F), WhatsApp (Part G) and the go-live checks (Part H).

**Where things live (all in India):**

| Part | Where | Region |
| --- | --- | --- |
| Database, uploaded files | Supabase project `Laboura Production` (organisation Laboura Private Limited) | Mumbai |
| Website, staff pages, API | Fly app `laboura-prod`, process `web` | Mumbai (`bom`) |
| Background jobs | Fly app `laboura-prod`, process `worker` | Mumbai (`bom`) |
| Job queue (Redis) | Fly app `laboura-prod-redis`, with a small disk | Mumbai (`bom`) |

Nothing is deployed automatically. Every step below is started by a person, from the
GitHub **Actions** tab ("Run workflow"). No password, key or token is ever typed into
a chat: they go straight into GitHub's secret boxes.

> Status: written but not yet run. The first run will show any mistake; nothing here
> touches the test server.

## Step 1. The Fly organisation (done in the Fly dashboard)

Create an organisation with its own billing (the company's card). Ours is `laboura-232` (Fly chose that name; it is only a label, the apps are called `laboura-prod` and `laboura-prod-redis`). Both
founders are members.

## Step 2. A Fly token, into GitHub

1. Fly dashboard, organisation `laboura-232`, **Tokens**, create an **organization token**
   (it must be allowed to create apps).
2. GitHub, repository **Settings > Environments > New environment**, name it
   `productionnew`. Under "Required reviewers" add both founders: every production
   run then waits for an approval click.
3. Inside that environment, **Add secret**: name `FLY_API_TOKEN`, value = the token.

## Step 3. (Nothing to do) The first run of "Fly setup"

Run the workflow **Fly setup (first time only)**. It creates the two apps in Mumbai and
starts Redis. It is safe to run again.

## Step 3b. The database tables (can be done before Fly is ready)

1. Supabase, project `Laboura Production`, **Connect**, copy the **Session pooler**
   address (port 5432) and add `?sslmode=require` at the end. Put it into the same
   `productionnew` GitHub environment as a secret named `PRODUCTION_DIRECT_URL`.
2. Run **Database tables (production, Supabase Mumbai)** from the Actions tab. It stops
   at once if the address is not for the `Laboura Production` project, then runs
   `prisma migrate deploy` (migrations only, no test data).

The Fly release step runs the same command at every deploy, so later changes need no
extra step.

## Step 4. The secret values, into GitHub

In the same `productionnew` environment add a secret named `FLY_PROD_SECRETS`. Its value is
one line per setting, `NAME=value`, for these names (the same ones `render.production.yaml`
marks `sync: false`):

- Database: `DATABASE_URL` (transaction pooler, port 6543, `?pgbouncer=true&connection_limit=5&sslmode=require`), `DIRECT_URL` (session pooler, port 5432, `?sslmode=require`)
- Files: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- Aadhaar check: `UIDAI_CERT_FINGERPRINTS`
- Company details: `COMPANY_LEGAL_NAME`, `COMPANY_GSTIN`, `COMPANY_ADDRESS`, `COMPANY_UPI_VPA`, `COMPANY_UPI_PAYEE_NAME`
- Staff page protection: `CLOUDFLARE_ACCESS_TEAM_DOMAIN`, `CLOUDFLARE_ACCESS_AUD`
- Alerts: `ALERT_WEBHOOK_URL`
- WhatsApp: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`
- TeleCMI: `TELECMI_APP_ID`, `TELECMI_SECRET`, `TELECMI_AGENTS`, `TELECMI_WEBHOOK_KEY`, `TOLL_FREE_NUMBER`
- Optional: `GOOGLE_PLACES_API_KEY`, `EXPO_ACCESS_TOKEN`

A value that is not ready yet can be left out and added later (run the workflow again).
The live server refuses to start while a required one is missing; its start-up message
names the missing one.

Then run **Fly secrets**. It sends these values to Fly, and makes the random keys
(`JWT_SECRET` and six more) that nobody ever types. A key that already exists is never
replaced.

## Step 5. The first deploy

Run **Deploy to production**. It builds the server, updates the database tables
(`npm run migrate:deploy`, as the release step; a failure stops the release and nothing
changes), then starts one `web` and one `worker` machine in Mumbai.

Check: `https://laboura-prod.fly.dev/health` answers, and `/health/ready` does not name
`worker`.

## Step 6. The two addresses

1. Fly dashboard, app `laboura-prod`, **Certificates**, add `app.laboura.in` and
   `field.laboura.in`. Fly shows the DNS records to add.
2. Add them at Cloudflare as in `docs/PRODUCTION_SETUP.md`, Part D (D2 to D5). Start
   with the records "DNS only", then switch to "Proxied" when Fly shows the certificate
   as issued.
3. Check `/health/proxy-check` (Part H): `TRUST_PROXY_HOPS` is `2` (Cloudflare, then
   Fly's own proxy) and must be confirmed there.

## Releasing a change (every time)

1. The change is merged to `main`; the test server updates by itself.
2. Test it on the test server.
3. Actions > **Deploy to production** > Run workflow, leave "commit" empty (latest
   `main`) or paste the tested commit. A reviewer approves. Only commits that are on
   `main` can be released.

## Notes

- Fly has no free plan. Expect roughly the price of 3 small machines and one 1 GB disk;
  the exact cost is on the Fly billing page.
- The Redis app has no public address. Only apps inside the `laboura` Fly organisation
  can reach it, over Fly's private network. It keeps its data on a disk so queued jobs
  survive a restart. It is a single machine, so a short interruption is possible during
  a Fly maintenance restart; the worker reconnects by itself.
- The Supabase organisation must be on the **Pro** plan before real data is entered
  (backups, no pausing).
- Database restore drill: `DEPLOY.md`, Step 10.
