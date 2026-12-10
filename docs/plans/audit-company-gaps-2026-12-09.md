# Laboura — company-wide software audit (read-only)

Date: Wed 9 Dec 2026. Code read: `main` at commit `74fc987` (dial-pad calling, PR #318, included).
Nothing was changed, run or deployed. File:line references are from that commit.
Confidence labels: **confirmed** = I read the code and it does this; **likely** = the code strongly suggests it, but one link was not traced end to end; **suspected** = worth checking, not proven.

---

## 1. Summary for the owner

1. **The software is very complete.** About 175 staff screens, 70 field-app screens and 30 customer-app screens are built. The rules in AGENTS.md (money, refunds, hits, bans) are enforced on the server and backed by about 500 test files. Most risk now is in **setup and day-to-day running**, not in the code.
2. **Every code (OTP) goes by WhatsApp only.** SMS is off. If Meta has not approved the code template by Monday, or a person has no WhatsApp, the code silently never arrives. That blocks registration, agreements, interview results and vacancy confirmation.
3. **Every ₹499 must be matched by hand.** The bank does not tell the software. Finance types each bank credit from the statement, one at a time. There is no statement upload. Until that is done, a job seeker's 30 days do not start and a business cannot see candidates.
4. **Each call agent needs a technical change before they can call.** Their TeleCMI ID sits in a server secret (`TELECMI_AGENTS`). Adding or replacing an agent means editing that secret and restarting. You cannot do this from a screen.
5. **There is no HR role and no complaints system.** HR would need Manager or CEO access, which shows them every job seeker. Complaints have no list, owner, deadline or closing step today. Section 5 proposes a complaints process.

Must decide before Monday: who is the Team Lead on day one (every agent must report to one), who does Finance, and whether to turn on SMS as a backup for codes.

---

## 2. Launch blockers (fix or decide before Mon 14 Dec)

**B1. Codes have no working backup if WhatsApp fails** — size S (setting) to M (SMS DLT)
- Where: `render.production.yaml` (`SMS_PROVIDER_MODE=off`, `OTP_PROVIDER_MODE=mock`). `src/common/otp/otp.module.ts:47-50` puts the pretend sender behind WhatsApp. `src/common/otp/whatsapp-first-otp.provider.ts:198-204` falls back to it.
- Why it matters: if Meta refuses a send, or the number is marked "No WhatsApp", the code goes to the pretend SMS sender. Nobody receives it, but the screen can still say it was sent "by SMS". Startup refuses a pretend *SMS* sender on live (`src/common/process/no-pretend-sms.ts:9-17`), but not a pretend *OTP* sender. **Likely.**
- Fix: (a) confirm Meta has approved the code template on the live number before Monday; (b) refuse `OTP_PROVIDER_MODE=mock` on the live setup the same way; (c) get SMS DLT ready as the backup. Until then, train agents to watch for "code not received".

**B2. Every normal agent must report to a Team Lead** — size S (decision)
- Where: rule tested in `src/modules/staff/phase-21-task-1-reporting-lines.spec.ts:98,211`. Only "owner accounts" may report straight to the CEO.
- Why: the new Team Lead joins in about a month. On Monday someone must hold a Team Lead account. That person also reveals every agent's **daily login code** (AGENTS §7 Login) and approves new devices. With 10–11 agents, that is 10–11 code reveals every morning.
- Fix: decide who is Team Lead on Monday (a founder's second account, or the Manager). Plan a 9:00 AM "codes" slot.

**B3. Adding a call agent needs a server secret change** — size M
- Where: `src/modules/telephony/telecmi.ts:38-42,109-121,191-192`. The agent map is read from the `TELECMI_AGENTS` environment value.
- Why: with no entry, the agent's call fails with "No TeleCMI agent is set for this calling phone". Adding, replacing or changing an agent's phone needs someone to edit the host secrets and restart the server. You have no terminal skills, and hiring is planned to grow within a month.
- Fix (before launch): enter all 5 agents now and test-call from each. (After launch) move the map into a CEO settings screen.

**B4. TeleCMI's real call report shape is still not confirmed** — size S (test)
- Where: `src/modules/call/call.service.ts:193-196`. The comment says "Until the real report shape is known". On 7 Dec, TeleCMI's log disagreed with the software (answered vs "No Answer"). `src/modules/telephony/telecmi.ts:311-347` now uses only the person's call leg.
- Why: "answered / not answered" decides **no-pickup hits**, and 3 hits deactivate a paying job seeker with no refund. A wrong mapping means wrong hits.
- Fix: before Monday, place 5 real test calls (answered, rejected, not picked up, switched off, busy). Compare each with TeleCMI's own log. Keep the Team Lead "reverse a hit" path ready.

**B5. Bank credits are entered by hand, one at a time** — size S (staffing) / M (statement upload)
- Where: `src/modules/payment/bank-collection-provider.ts:1-58` ("Finance matches each credit by hand"). There is one `POST /payments/bank-credits` (`payment.controller.ts:178`) and no statement import route.
- Why: no ₹499 counts until Finance enters the credit. A slow Finance day means paid job seekers wait, their 30 days do not start, and businesses cannot see candidates.
- Fix: name the Finance person. Set a rule to match money at least 3 times a day. Ask AU Bank about a statement CSV or a UPI collection API (see Q3).

**B6. Production setup is written but not yet run** — size M
- Where: `docs/PRODUCTION_SETUP.md` (production setup is written but not yet run). The go-live checks are in `docs/PRODUCTION_SETUP.md:609-620`: uptime monitor, `ALERT_WEBHOOK_URL`, `/health/proxy-check`, Supabase Pro.
- Why: without an alert address, errors only reach the logs (`src/common/observability/alert.service.ts:24-27,40-41`), so nobody is told when something fails.
- Fix: run the production setup steps by Friday. Set the alert address and an uptime monitor. Do one restore drill.

---

## 3. Bugs and risks found

| id | severity | area | file:line | what is wrong | confidence |
|---|---|---|---|---|---|
| R1 | High | Codes (OTP) | `otp.module.ts:47-50`, `whatsapp-first-otp.provider.ts:198-204` | If WhatsApp fails, the code goes to the pretend sender on live and is never delivered (B1) | likely |
| R2 | High | Calling / hits | `call.service.ts:193-196`, `telecmi.ts:311-347` | TeleCMI report shape not confirmed; it drives no-pickup hits (B4) | confirmed (open item) |
| R3 | High (ops) | Calling | `telecmi.ts:109-121,191` | Agent ↔ TeleCMI map lives in a server secret; no screen to change it (B3) | confirmed |
| R4 | Medium | Privacy | `field-selling.service.ts:411-439` | Dial-pad "Call" returns the full job seeker number with no hourly limit. Full-number search is capped at 30/hour (AGENTS §7 AC-2); this path is not. A field agent can collect numbers for every suitable candidate of his own businesses' vacancies | confirmed |
| R5 | Medium | Access control | `job-seeker.service.ts:1387-1400`, `job-seeker.controller.ts:206-213` | `POST /job-seekers/:id/erase` (Manager allowed) checks no Manager reporting tree, so a Manager could anonymise another tree's job seeker. Erase is permanent and takes no reason. The list route does scope (line 446) | likely |
| R6 | Medium | Rules vs docs | `placement.service.ts:2059-2066` vs AGENTS §6 | AGENTS says "no replacement within 15 days **of an accepted claim**"; the code counts from the **dropout report** (`specs/phase-5.md:81` agrees with the code). Owner must confirm which is right | confirmed (contradiction) |
| R7 | Medium | Customer app | `render.production.yaml` | `CUSTOMER_PUSH_PROVIDER_MODE=mock` on production: app reminders (interview evening-before, 2 h before, day 7/30) are "app only" and will not push | confirmed |
| R8 | Medium | Stale docs | `AGENTS.md:73` vs the Mumbai plan | AGENTS says hosting is "Render (LOCKED)" with laboura.com; reality is a Mumbai host with `app.laboura.in` (Fly was removed 10 Dec 2026). `docs/DISASTER_RECOVERY.md:9-13` still says Supabase Singapore and Render | confirmed |
| R9 | Medium | Backup | `docs/DISASTER_RECOVERY.md:9-11` | Uploaded files (selfies, agreements, recordings, expense bills) are not in database backups. No copy is set up | confirmed (documented gap) |
| R10 | Low | Refund screen | `finance-refunds.service.ts:483,579,605-606` | Checklist dates use the UTC date (`toISOString().slice(0,10)`), so a payment made 00:00–05:30 IST shows the day before. The "Paid ₹…" line (605) shows today's price setting, not the amount actually paid | confirmed |
| R11 | Low | Time rule | `placement.service.ts:2125` | `Date.now()` used inline for "guarantee days left" (breaks AGENTS §9 "injectable time"). Display only | confirmed |
| R12 | Low | Time rule | `finance-b.controller.ts:54,60,67,…` | Payroll and tax routes pass `new Date()` from the controller instead of the clock service. Tests cannot move time for them | confirmed |
| R13 | Low | Speed | `team-lead-screens.service.ts:485-488` | T-Reports loads up to 93 days one after another, several queries per day. Slow on a 3-month range | confirmed |
| R14 | Low | Speed (later) | `no-pickup-evaluation.job.ts:156-277` | Nightly job loops over every active job seeker with 2–4 queries each, and uses an error as "no hit". Fine at launch; slow at thousands | confirmed |
| R15 | Low | CSV date | `placement.service.ts:2974-2975` | Placement export prints the dropout date in UTC (can be one day early) | confirmed |
| R16 | Low | Repo hygiene | `dump.rdb` (tracked, 89 bytes) | Empty Redis dump file committed to git; remove it | confirmed |
| R17 | Low | Codes | `mock-otp.provider.ts:33` | The pretend code store is in memory only. If R1's fallback is ever used, codes vanish on every restart | confirmed |

Checked and found **sound** (no finding): money as integer paise with rounding in one place (`src/common/money/money.ts`); job seeker refund guards (hits, offer declined, bypass flag, already refunded, CEO-only goodwill; `job-seeker.service.ts:1044-1170`); WhatsApp inbound de-duplication by message id (`whatsapp-inbox.service.ts:136,154`); TeleCMI repeat reports as no-ops (`call.service.ts:252-269`); staff exit hands work over (`staff.service.ts:743-747`); Managers blocked from money screens (Finance routes are `ceo, finance` only); invoices titled "Invoice", not "Tax invoice", until a GSTIN exists (`invoice-page.ts:33`); retention clean-up covers profiles, recordings, access logs and money (`retention.service.ts:477-1014`); no skipped tests and no TODO/FIXME comments.

---

## 4. Missing per console / app

What exists (from routes and screens):
- **CEO:** 47 screens: pipeline, payments, refunds, claims, pricing, privacy, audit, team, attendance, salaries, reports, system.
- **Manager:** 22 screens: home, pipeline, requests, flags, attendance, leave, targets, staff, reports.
- **Team Lead:** 22 screens: work, checks, verify, quality, visits, missed calls, requests, attendance, targets.
- **Finance:** 17 screens: money in, bank, match, invoices, credit notes, refunds, payouts, expenses, salaries, tax, reports, review.
- **Call agent:** 30 screens: home, on-call, register, add vacancy, follow-ups, WhatsApp, targets, attendance, payslip.
- **Public pages:** 23: consent, selfie, ID check, payment, offer reply, agreement, interview result, vacancy confirm, payout.
- **Laboura Field:** about 70 screens across Today, Visits, Job seekers, Businesses and Me (attendance, leave, payslips, targets).
- **Customer app:** about 30 screens: jobs, payments, hiring, staff, referrals, earnings, help, privacy, delete account.
- **Background jobs:** 19 scheduled jobs (`src/jobs/job-catalog.ts`: 18 daily and sweep jobs on the shared queue at lines 35-52, plus the ID-check recovery probe `kycRecovery` at line 71).

**CEO**
1. No complaints inbox (see section 5).
2. No screen to add or replace a TeleCMI agent (R3).
3. No one-click "month pack for the CA" (section 5, CA month-end).
4. No HR view of staff documents or exits (section 5, HR).
5. No live "system health" alert on the phone. The System screen exists, but alerts need `ALERT_WEBHOOK_URL`.

**Manager**
1. Erase has no confirmation reason and no tree check (R5).
2. No complaints queue.
3. No exportable staff list for HR. Exports are limited to CEO/Finance by design.

**Team Lead**
1. Daily login-code reveals are one by one. There is no "approve all my agents for today" (B2).
2. No call-quality scorecard template. T-Quality flags calls but has no scoring sheet or coaching notes history.
3. No complaints queue for the team's own customers.

**Finance**
1. No bank statement upload; credits are typed one by one (B5).
2. FN-CreditNotes has no download (0 download buttons; the other Finance screens have them).
3. No bulk invoice download (PDF/ZIP) and no automatic sending to the CA.
4. No email channel at all in the system (no mail library in `package.json`).

**Call agent**
1. No built-in call scripts or FAQ for new agents (training material lives outside the software).
2. If TeleCMI is down, there is no fallback calling path. Field agents now have dial-pad calling; call agents do not.

**Field agent (Laboura Field)**
1. Dial-pad reveals have no limit (R4).
2. Masked calling for field agents is still "later" (AGENTS §7).
3. An offline queue exists (`field/src/device/offline-queue`). Check which forms use it on weak 4G before Monday.

**Customer app**
1. Not in the stores yet; push is off on production (R7).
2. "Help" offers callback topics but has no "complaint" topic (`customer-requests.service.ts:23`: signup, payment, interview, refund, payout, vacancy, profile_change, other).
3. No complaint status for the customer to follow.

**Public pages**
1. No "complain / report a problem" link on the pages; only the Grievance Officer contact in the terms.
2. Grievance Officer and company details read "to be added after registration" until the CEO fills C-Privacy.

**WhatsApp**
1. Codes have no backup channel (B1).
2. All templates must be approved by Meta; check the live list against `docs/whatsapp-templates.md`.

**Jobs / Admin**
1. Alerts go nowhere unless `ALERT_WEBHOOK_URL` is set (B6).
2. Uploaded files are not backed up (R9).
3. Docs contradict the real hosting (R8). A person following DISASTER_RECOVERY.md in an incident would open the wrong dashboard.

---

## 5. Missing company-wide processes

| Process | Status | Why |
|---|---|---|
| Hiring and onboarding staff | Partly | Accounts, temporary passwords, selfie, device approval and authenticator all exist. No HR role, no staff documents, no offer letter |
| Daily attendance / shifts / leave | Covered | Sign-in starts the day, statuses, leave, corrections, holidays, night clean-up |
| Targets (salaried, no incentives) | Covered | Phase 6.7 targets for agent, Team Lead and CEO |
| Job seeker registration, payment, ID check | Covered | Order, consent, selfie, ₹499 and Aadhaar QR are enforced. Depends on B1 and B5 |
| Business onboarding, agreement, first ₹499 | Covered | OTP agreement 1.3/1.4, Team Lead check routing, first-hire rules |
| Vacancy capture and confirmation | Covered | Confirmation rounds, minimum wage check |
| Matching and offers | Covered | Rule-based suitability, 48 h reply |
| Interviews and results | Covered | Owner OTP result, reschedule/cancel rules |
| Placement, fees, invoices, GST | Covered | Paise, per-payment invoices, GST 0% until registered |
| Refunds and payouts | Covered | Person-released, checklists. Payouts are paid outside the software and the UTR is typed in |
| Replacements and claims | Covered | 7-day report, 48 h decision, 2 free replacements. R6 to confirm |
| Complaints / grievance | **Missing** | No complaint record, owner, deadline or closing. Only an `owner_complaint` flag from field calls (`review-flag.constants.ts:42-43`) and an "other" callback topic |
| Hits, bans, suspensions | Covered | Automatic no-pickup, Team Lead reversal, ban hashing |
| Data retention and deletion | Covered | Daily clean-up and data requests (CEO only). Ex-staff data has no retention rule |
| Audit | Covered | Audit log with money hidden from Managers and Team Leads |
| Reports for CEO / Manager | Covered | Weekly report job, report screens |
| Month-end finance and CA | Partly | CSVs exist; no single pack, no invoice ZIP, no credit-note export, no auto-send |
| Legal documents and consent | Covered | Versioned texts, re-consent, signed copies. Lawyer review still pending |
| Customer support / FAQ | Partly | Callback requests and in-app help; no FAQ content, no ticket tracking |
| Notifications | Partly | WhatsApp works; SMS off; push off |
| Call recording / quality review | Partly | Recordings and T-Quality flags; no scoring form |
| Training for new agents | Missing | No in-app scripts, FAQ or training mode |
| Backup / restore, incident response | Partly | Database backups on Supabase Pro; files not backed up; DR doc stale |
| Monitoring / alerts | Partly | Built, but needs `ALERT_WEBHOOK_URL` and an uptime monitor set up |

### HR (5–6 more staff, 1 Team Lead and 1 HR person within a month)
- **Roles are fixed:** ceo, manager, team_lead, call_agent, field_agent, finance (`prisma/schema.prisma:1089`). There is **no HR role**. **Confirmed.**
- If HR is made a Manager, they see every pipeline record (masked phones) and can erase job seekers (R5). If HR is made Finance, they see all money. Neither fits.
- **What HR can do today through CEO/Manager screens:** create accounts with a joining date, approve leave and corrections, see attendance, deactivate with a reason (work is handed over automatically), view payslips (Finance/CEO). Staff bank accounts exist (`staff-salary-account.service.ts`).
- **Missing for HR:** staff documents (ID proof, offer letter, signed staff agreement, bank proof, emergency contact), probation and confirmation dates, an exit checklist (return phone or SIM, final settlement, experience letter), a staff policy acknowledgement, and a retention rule for ex-staff data.
- **Adding staff quickly:** account creation is fast (temporary password, share on WhatsApp). Three slow points: (1) each call agent needs a TeleCMI entry (B3); (2) each agent needs a Team Lead for daily codes and device approval (B2); (3) a Manager cannot create Manager, CEO or Finance accounts.
- **Suggested now:** give HR nothing in the software at first. The CEO creates accounts on HR's request and HR keeps documents in a locked company drive. Build an "HR" role later (staff, attendance, leave and payslips; no customers, no money beyond salaries).

### CA month-end pack
**What exists** (CEO and Finance only; matches "nobody below Manager downloads lists"):
- Books CSV, month by month: money in, refunds, payouts, expenses, salaries, returned and set-aside credits (`finance-tax.service.ts:312-336`, route `finance-b.controller.ts:131`).
- GSTR-1 CSV (`:137`), TDS CSV (`:143`), tax CSV (`:149`), salary sheet CSV (`:155`), month-end review CSV (`:169`).
- Table downloads on FN-Invoices, FN-Refunds, FN-Payouts, FN-Expenses, FN-Bank, FN-Tax.
- Individual invoice pages (printable) and expense bill files.

**Missing for a CA-ready pack:**
1. One "Download month pack" button: a ZIP with all CSVs plus every invoice and credit note as PDF, plus expense bills.
2. A credit-notes CSV (FN-CreditNotes has no download).
3. Invoices as PDF files in bulk (today they are printable pages, one at a time).
4. An automatic monthly send. The system has no email at all. Options: (a) email the ZIP to the CA on the 2nd of each month (needs an email provider, a new paid service, so it needs your approval); (b) save the ZIP each month to a shared Google Drive folder the CA can open; (c) simplest now: Finance downloads the CSVs on the 1st and shares one folder.
5. A bank statement reconciliation sheet (bank credits vs matched payments) as its own CSV. Partly covered inside the books CSV.
6. Payroll statutory lines (PF, ESI, Karnataka professional tax) are zero by design until the CA says otherwise (`payroll-rules.ts:125-133`).

### Complaints — what exists today
- **Job seeker / business / partner:** no complaint record. They can ask for a callback (topic "other") in the app. The terms say "contact the Grievance Officer… we aim to reply within the time set by law" (`job-seeker-terms.en.ts:264-266`). The Grievance Officer's name and phone come from Settings (C-Privacy) and are blank until filled.
- **Business owner on a field call:** "complaint" outcome → `owner_complaint` review flag to the Team Lead (`field-selling.service.ts:58,855-871`).
- **Privacy requests (see / correct / erase my data):** data requests, CEO only (`data-request.controller.ts:22-41`).
- **Staff:** no grievance route; only written warnings and requests (`requests.constants.ts:12`).
- **Not present:** a complaint id, category, owner, status, deadline, escalation, closing note with customer confirmation, and a report.

### Complaints process proposal
**Who handles what**
- Job seeker (refund, offer, agent behaviour, payment not showing): the agent's **Team Lead**. Escalates to the **Manager** after 48 h, then the CEO.
- Business (candidate quality, replacement, invoice, agent behaviour): the account agent's **Team Lead**. Money disputes go to **Finance** with CEO sign-off.
- Referral partner (payout late or wrong): **Finance**.
- Money taken in Laboura's name, fraud, harassment, data/privacy: straight to the **Grievance Officer (CEO)**, the same day.
- Staff grievance: **HR** (until then, the CEO). Never the person's own Team Lead if the complaint is about them.

**Time limits (SLA)**
- Acknowledge within **24 h** (automatic WhatsApp with the complaint number).
- Resolve within **7 days** (money: **48 h** to decide; fraud and safety: same day).
- Data-protection complaints: within the time the DPDP rules set. Ask the lawyer for the exact number.

**Escalation:** unresolved at 48 h → Manager bell; at 5 days → CEO bell; reopened twice → CEO.

**Closing:** a written outcome, the customer told on WhatsApp, and the complaint reopens if they reply "not solved" within 7 days. Every step is audited (who, when, what changed; no personal data in the audit text).

**What to build (suggested, size M)**
- A `Complaint` table: code CP-00001, who (job seeker / business / partner / staff), category, linked record, channel (call, WhatsApp, app, field, letter), owner, status (new / in progress / waiting for customer / resolved / reopened / closed), due time, escalation level, outcome, closed by.
- Screens: "Complaints" on T, MG and C (filter by status, overdue first); a "Log a complaint" button on CA04 profile, Laboura Field profile and FN screens; a "Complaint" topic in the app's Help.
- Monthly complaints report for the CEO: count, by category, average days to close, overdue.
- **Until it is built (Monday):** agents log complaints as a callback task with topic "other" and a note starting "COMPLAINT:". The Team Lead reviews them daily. The CEO fills in the Grievance Officer details in C-Privacy before launch.

---

## 6. Ideas to add (ranked by value vs effort)

1. **Bank statement upload** (CSV from AU Bank → auto-suggest matches). High value, M. Saves Finance hours every day.
2. **Settings screen for TeleCMI agents.** High value, S–M. Lets you add agents without a developer.
3. **CA month pack ZIP**, plus later an auto-send. High value, M.
4. **Complaints module** (section 5). High value, M.
5. **Bulk daily login-code approval** for a Team Lead's own agents. Medium value, S.
6. **HR role** (staff, attendance, leave, documents; no customers, no money). Medium value, M.
7. **Agent training mode:** in-app call scripts, FAQ and objection answers per trade. Medium value, S–M.
8. **Call quality scorecard** in T-Quality (5 fixed questions, score, coaching note). Medium value, S.
9. **Hourly limit on dial-pad number reveals,** with a Team Lead bell above it (fixes R4). Medium value, S.
10. **Nightly copy of uploaded files** to a second storage bucket. Medium value, S–M.
11. **Customer FAQ content** in the app Help screen. Low–medium value, S.

---

## 7. Questions for the owner

1. **Who is the Team Lead on Monday?** Every agent must report to one, and that person reveals 10+ login codes each morning.
2. **Who is Finance on Monday,** and how often will they match bank credits? Payments do not count until matched.
3. **Can AU Bank give a daily statement CSV or a UPI payment notification?** That would remove most of the hand matching.
4. **Has Meta approved the WhatsApp code template on the live number?** If not, nobody gets codes on Monday.
5. **Will you turn on SMS (DLT) as a backup for codes?** Some job seekers have no WhatsApp.
6. **Has each call agent's TeleCMI ID and phone been collected?** Each must be put into the server before they can call.
7. **15-day refund clock: from the dropout report, or from the accepted claim?** AGENTS.md and the code disagree (R6).
8. **Who is the Grievance Officer** (name, phone, email)? It is printed in every legal text and is blank now.
9. **Do you approve the complaints process in section 5,** including the 24 h acknowledgement and 7-day resolution times?
10. **CA hand-over: email, shared Drive folder, or manual download?** Email needs a new paid service.
11. **Should HR get software access in month one,** or work through the CEO until an HR role is built?
12. **Should Managers be allowed to erase job seekers,** or only the CEO? Erasing is permanent.
13. **Should field agents' dial-pad reveals have a daily cap?** If so, how many?
14. **Is the customer app used by real customers before it reaches the stores?** If yes, push messages need turning on.
15. **Has the CA said anything about PF, ESI or professional tax** for salaries from December?

---

## 8. What I checked and what I did not

**Checked (read in the code):**
- AGENTS.md in full.
- Production config, deploy runbook and DR doc; CI workflows.
- The OTP provider chain and live-setup guards.
- The TeleCMI webhook, status mapping and agent map.
- The bank collection seam; Finance routes and CSV exports.
- Job seeker refund approval guards and the refund checklist.
- The no-pickup hit job and the hit recording rule.
- Staff roles, reporting-line tests and deactivation.
- Dial-pad calling (PR #318).
- Manager scope helper and where it is used; job seeker erase.
- Retention policy; WhatsApp inbound de-duplication.
- Payroll statutory lines; invoice title.
- Complaint, grievance and data-request code; customer callback topics.
- Searches for skipped tests, TODOs, UTC-date slicing, rounding, inline clocks and tracked secrets.
- Lists of all web screens, field screens, customer screens and background jobs.

**Not checked (so nothing here is claimed about them):**
- I did not run the app, the tests or any database.
- I did not read every one of the ~800 source files. Business, vacancy, interview, placement-claim and first-hire services were only sampled.
- I did not check web, field or customer screens for accessibility, empty states or phone layout; I did not open them.
- I did not check the WhatsApp template texts against Meta's approved list.
- I did not re-check the earlier money-totals and role-scope audits (`docs/audits/*-2026-12-04.md`).
- I could not read the Laboura project docs (readiness and testing notes of 2–8 Dec); they are not on disk here. Some findings may already be known there.
- I made no load or concurrency test.
- I gave no legal opinion on DPDP time limits.
