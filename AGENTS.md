# AGENTS.md — Laboura

Project instructions for every coding agent working in this repository
(Antigravity, Claude Code, Cursor). Read this fully before writing any code.

Built by **AgastyaOne** for the client **Laboura**.

---

## 1. What this project is

Laboura is a staffing service in Bengaluru, India, launching city by city. It connects verified job seekers with businesses that need salaried staff, and guarantees the result on both sides: a job seeker pays ₹499 and gets an offer within 30 days or a full refund; a business pays ₹499 for its first hire (no guarantee) or 15% of the first month's salary with free replacements if the worker leaves within 60 days; every later hire is 15%.

**Source of truth.** The business rules are owned by Agastya in the *Laboura Master Guide*. Sections 6 and 7 of this file mirror it. `specs/data-design.md` defines every table, column and status for the redesign. If they disagree with each other, stop and ask.

**Matching.** The software includes a rule-based matching engine: fixed filters and a ranking, no AI. It is built in its own phase. Until then, don't add scoring anywhere else.

**Transition.** The current code still follows older rules in several places. `specs/data-design.md` §16 lists the phases that change them. Do not change existing behaviour to match §6 or §7 unless your current task says so. When a task touches an area, build it to §6 and §7.

Four kinds of people use it:
- **Call agents** — onboard job seekers, referrals and businesses by phone
- **Field agents** — visit businesses in person, capture vacancies, arrange interviews
- **Management** (CEO, Manager, Team Leads) — oversight and targets
- **Finance** — invoices, refunds, GST ledger

Job seekers, businesses and referral partners can also sign in to **the Laboura app** (customer app, decided 14 Nov): a native Expo app in `customer/` for the Play Store and the App Store. They sign in with Google or a mobile number + OTP; a verified mobile is required before any profile is registered. Customer sign-in is a **separate realm** from staff login: its own accounts, sessions, key and audience (`src/common/customer-auth/`, routes under `/customer-api/v1/...`, guarded by `@CustomerRoute()`). A customer token is never accepted by a staff route and a staff token never by a customer route. Every customer request works only on the caller's own records, worked out on the server from the sign-in; a profile id the app sends only picks among the caller's own profiles. API contract: `docs/customer-app-api.md`. The SMS link pages (`/p/...`) keep working for people without the app.

---

## 2. Non-negotiables

These are the quality floor. Breaking any of these is a defect regardless of
whether tests pass.

1. **Money is stored as integer paise. Never floats.** `₹499` is `49900`.
   Floating-point money causes silent rounding corruption. There is no
   exception to this rule.
2. **All access control is enforced server-side**, in the API layer, on every
   request. Never rely on the UI hiding a button.
3. **Never store a raw Aadhaar number.** Aadhaar is checked in-house from
   UIDAI's Secure QR (`src/modules/aadhaar-qr`); store only what the guide
   lists (the result, the QR's reference = last 4 digits + time stamp, name,
   date of birth, gender, area, pincode, the checks' results, the consent).
   Never the full number, a picture of the card, the e-Aadhaar PDF/XML, the
   full address or the QR's raw text. This is a legal requirement, not a preference.
4. **Every sensitive write is audit-logged** (see §7) with actor, timestamp,
   before-value and after-value.
5. **All timestamps are stored in UTC.** Convert to IST (UTC+05:30) only for display.
6. **Never invent a business rule.** If a rule isn't written in §6 or in the
   current phase spec, stop and ask. Guessing a refund percentage is worse
   than not writing the code.
7. **Every external call is idempotent.** Payment and telephony webhooks will
   be delivered more than once. A repeat must be a no-op, never a double charge.
8. **No secrets in code or in git.** Use environment variables. If you find a
   secret committed, stop and report it.

---

## 3. Tech stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Runtime | Node.js 24.21.0 | Pinned in `.nvmrc` |
| Language | TypeScript 5.7.3, `strict: true` | `strict` is mandatory, never disable it |
| Framework | NestJS 11.2.7 | Pinned in `package.json` |
| Database | PostgreSQL 17+ | Managed (Supabase / Neon / cloud provider) |
| ORM | Prisma 6.19.3 | `schema.prisma` is the single source of truth for the data model |
| Tests | Jest 29.7.0 (NestJS default) | Pinned in `package.json` |
| CI | GitHub Actions | `.github/workflows/test.yml` |
| Jobs | BullMQ on Redis | For schedulers and webhook retries |
| Frontend Consoles | React 19 + TypeScript + Vite 7 web app in `web/` (decided 11 Nov) | CEO, Manager, Team Lead and Finance portals, call agent console and public job seeker pages, served by NestJS at the site root of `app.laboura.com` (`/login`, `/ceo`, `/manager`, `/team-lead`, `/finance`, `/call-agent`, `/p/...`; decided 14 Nov — old `/app/...` links redirect). Conventions: `web/README.md`. **Retired consoles (14 Nov):** the old HTML-string consoles are retired; a browser opening `/admin`, `/console/admin`, `/map` or `/console/map` goes to `/login`, `/console/call-agent` to `/call-agent`, and `/field-agent` or `/console/field-agent` to Laboura Field (301, `SiteRoutingMiddleware`). The old Admin Dashboard (`/console/admin`) went last (14 Nov), once the new screens did its final four jobs: Finance adds a bank credit from the statement and sets a credit aside (FN-MoneyIn, FN-Bank, FN-Match; the CEO can set one aside on C-Payments), Finance resolves payment and payout flags (FN-MoneyIn, FN-Payouts), and "Report worker left" (the replacement claim) is on C-Placement, MG-Requests, T-Requests, placement search results and Laboura Field's FA11. Only `/setup` (first CEO) is left of the old consoles. |
| Field agent app | Laboura Field: Expo SDK 58 (React Native 0.88, expo-router, TanStack Query) in `field/` (decided 9 and 11 Nov) | One codebase for the installed web app served by NestJS at the root of `field.laboura.com` (`FIELD_HOST`) and at `/field` on other addresses (iPhone: Safari → Add to Home Screen) and later the Android APK / store apps via EAS. English only (rev 193). Conventions: `field/README.md`. Add packages with npm 11 and exact versions. |
| Hosting | Render (LOCKED 2026-10-25) | Web service (API + consoles) + a separate Background Worker service for BullMQ + managed Postgres + managed Redis. Chosen over Vercel because Vercel's serverless model doesn't support BullMQ's always-on worker process. Domain DNS records are at **Hostinger**, where laboura.com was bought (app.laboura.com and field.laboura.com are DNS records there pointing to Render; Master Guide, 14 Nov). Cloudflare Access (next row) needs the gated hostnames to go through Cloudflare, so how it is switched on depends on that set-up. |
| Cloudflare Access Gating | Identity-gated office consoles | Gated routes: the office web app's staff pages (`/login`, `/ceo`, `/manager`, `/team-lead`, `/finance`, `/call-agent`), checked in `SiteRoutingMiddleware` (the old Admin Dashboard and its `CloudflareAccessGuard` are gone). Public pages (`/p/...`), Laboura Field (`field.laboura.com`, `/field`) and API routes are explicitly exempt: field agents reach Laboura Field from phones outside the Cloudflare Access perimeter (the old `/field-agent` page and its exemption are retired; it now redirects to Laboura Field). |
| Load Testing | Node.js Concurrency Harness / Artillery | Simulates ~40 concurrent staff sessions (20 call agents, 20 field agents) performing realistic mixed traffic |

**Exact versions pinned above.**
Do not leave version ranges like `^11.0.0` in this file.

**Provider switching (mock vs real, from Phase 7 onward):** every external
integration (OTP/SMS, WhatsApp, telephony, payment collection, payout
disbursement) is bound through NestJS DI to an interface — `OtpProvider`,
`PaymentProvider`, `WhatsAppProvider` and `TelephonyProvider` —
with a mock implementation and a real one. Which one gets injected is
controlled by a per-provider environment variable (`OTP_PROVIDER_MODE`,
`PAYMENT_PROVIDER_MODE`, `WHATSAPP_PROVIDER_MODE`, `TELEPHONY_PROVIDER_MODE`),
each defaulting to `mock` when unset (`TELEPHONY_PROVIDER_MODE=telecmi` picks TeleCMI, 21 Nov: `src/modules/telephony/telecmi.ts`, DEPLOY.md). Never add a second way to pick a
provider implementation — extend this one. ID checks have no outside provider
at all (guide, 14 Nov): Aadhaar is checked in-house from its Secure QR and
PAN / driving licence / voter ID by the Team Lead from a live photo of the card.

---

## 4. Project structure

```
/prisma/schema.prisma      ← the data model, single source of truth
/src/
  /modules/                ← one folder per entity, self-contained
    /job-seeker/
    /referral/
    /business/
    /vacancy/
    /placement/
    /payment/
    /staff/                ← call agents, field agents, leads, finance
  /common/
    /auth/                 ← login, tokens
    /rbac/                 ← permission guards
    /audit/                ← audit logging
    /money/                ← paise helpers, GST calculation
  /jobs/                   ← scheduled jobs and queue workers
/test/                     ← end-to-end tests
/specs/                    ← phase specs and architecture; read before working
/.github/workflows/        ← CI
LESSONS.md                 ← known bugs and their fixes
```

A module owns its own controller, service, DTOs and tests. Modules talk to
each other through services, never by reaching into another module's internals.

---

## 5. Commands

```bash
npm install          # install dependencies
npm run dev          # start the API locally
npm test             # run all tests  ← must pass before any task is done
npm run test:watch   # tests in watch mode while developing
npm run lint         # lint and format check
npx prisma migrate dev --name <name>   # create a migration after schema change
npx prisma studio    # browse the database visually
```

**`npm test` must pass before you mark any task complete.** Not "should" — must.

---

## 6. Domain rules — decided by the business (Master Guide, 2 November 2026)

Every number below lives in the `PricingPolicy` table, never as a literal in code.

### Job seekers
- **₹499** to register, flat — no GST added on top.
- **Order (Master Guide rev 211, decided 25 Nov):** name and mobile → consent (separate items, before payment) → selfie → payment ₹499 → ID check (`registration-journey.ts`). Payment needs complete consent, the selfie, the terms, a trade floor and no under-18 stop; it no longer waits for the ID check (an ID check done before payment, e.g. a field agent scanning in person, still counts). Under 18 by the typed date of birth still stops at consent, before payment.
- **30-day guarantee** from `JobSeeker.guaranteeStartsAt`: when he is both paid (bank-confirmed) and ID-verified (Aadhaar QR passed, or another ID approved by a Team Lead, Manager or the CEO) — the later of the two (`src/modules/job-seeker/guarantee-start.ts`). Paying ₹499 again with an ID already verified starts it at that payment. Everything that counts the 30 days (refund eligibility, refunds due, close-to-refund, money at risk / under guarantee, matching's clock, call work, field screens, CEO/Manager/TL views, customer app) reads `guaranteeStartsAt`; `paymentReceivedAt` only says whether (and when) he paid.
- **"Paid, waiting for ID"** (status `paid_waiting_id`): paid, no passed ID check — not active: no matching, no offers, no hits, no clock. Shown to Team Leads and Managers (view only), the CEO, the stuck box and the sign-up tracker (stage E). Reminders `id_check_reminder`: one a day for 3 days (9 AM–9 PM, contact blocks), then nothing by itself (`JobSeekerFlowService`, on the 5-minute notification sweep). Messages (WhatsApp first): `details_saved_pay_next`, `payment_received_id_left`, `guarantee_started`, `id_check_failed_refund`; `registration_done` is no longer sent to job seekers.
- **Refund before a passed ID check** (under 18, or an ID that could not be verified): the full ₹499, only when he asks — the CEO or Finance records "Refund requested by the job seeker (ID not verified)" (`POST /job-seekers/:id/refund` with `idNotVerified: true`; `Payment.refundKind = 'id_not_verified'`), never automatic; it goes back to whoever paid (a payment-only link's verified payer, `Payment.refundPayerLinkId`). A forged or altered ID (permanent ban, category `forged_id`, or a Team Lead's open "fake" flag) gets no refund.
- **Agent sign-up credit** (candidates activated, `signup-credit.ts`, call agent metrics, field "activated", TL / CEO target views) counts when the 30 days start (paid and ID passed), not at payment.
- **An offer is a confirmed interview** at a real business, for a vacancy that passes the suitability check done by the software: same trade, salary inside the candidate's range, within their travel distance, matching their shift preference. The candidate has **48 hours** to reply.
- **A hit** is: no pickup (morning and evening calls unanswered plus a WhatsApp or SMS, all on the same day — reported by the phone system, never typed by an agent), declining a suitable offer, not replying to it, or not turning up to the interview. The last three also **end the refund**. A business saying "not selected" is never a hit.
- **3 hits** → deactivated, no refund. Paying ₹499 again resets the hits and the 30-day clock.
- A Team Lead can reverse a wrong hit, with a reason; the CEO and Manager are notified.
- **Refunds are released by a person** (CEO or Finance), never automatically, after a check that the candidate isn't working at a business Laboura introduced.
- Mobile verified by OTP. **Calls at any time of day (owner decision, 5 Dec 2026):** there is no calling window — staff may place calls whenever they want (was 09:00–21:00 and inside the candidate's preferred window). The candidate's own best time to call is shown to the agent as information only and never locks a call. A call retried after no answer is due a few hours later (`RETRY_AFTER_MINUTES`, `src/modules/call/call-retry-time.ts`; a morning miss is retried after noon the same day so the no-pickup hit's morning + evening rule still works, morning/evening by the IST time of each call). Automatic WhatsApp/SMS/app messages keep their daytime send windows (quiet hours), walk-in interviews keep their window (`walkInStart`–`walkInEnd`) and booked phone interviews keep 09:00–21:00 (`PHONE_INTERVIEW_START/END`).
- **Never collect** religion, caste, marital status or health conditions.
- **Joining reward:** none (owner decision, 1 Dec 2026; job seeker terms 1.3 clause 10). `PricingPolicy.joiningRewardPaise` is 0 and the daily job queues nothing while it is 0; a reward already due under an earlier version is still paid. (Was: ₹200 after 30 days in the job.)

### Businesses
- **First hire (owner decision, 1 Dec 2026; business agreement 1.3 clauses 7.0, 7.0A, 10.0):** every business on agreement 1.3 pays **₹499** (`PricingPolicy.firstHireFeePaise`) right after signing, before any candidate is shown or interview booked (`Business.firstHireRequired`, set when 1.3 is signed; `businessCandidateAccess` → `first_hire_unpaid`). The ₹499 covers the **first person only**: by default (`Business.firstHirePlan = 'starter'`) there is **no replacement and no refund once the person is given** (claims refused). **GST on the ₹499 (owner, 3–4 Dec 2026):** none while Laboura is not GST-registered; once registered, GST is charged on top at the signed agreement's rate (`gstPercent`, never a hard-coded rate), like every fee. The ₹499 is its own invoice on its payment, and a guarantee added later is its own invoice in the month paid — a placement invoice is never rewritten (`Placement.invoiceFeePaise`/`invoiceGstPaise`, `Payment.invoiceCode`; `src/modules/placement/placement-invoice.ts`). A ₹499 paid outside the app is recorded by Finance or the CEO as a payment with how it was paid (`method`), counted once; the first selection is confirmed at once through the usual fee-paid path with a ₹0 request marked "covered by the ₹499" (`Placement.firstHirePlan`, `firstHireCreditPaise`). The business may instead choose **15% with the guarantee** for the first hire (`'guarantee'`): it pays the fee less the ₹499 at selection. A ₹499 first hire can take the guarantee later **while that worker is still in the job** (placement confirmed or active, inside the 60 days from joining): it pays the fee + GST less the ₹499 (`guarantee_upgrade` payment); if the worker has left, the next person is simply the second hire. **Every hire after the first is the percentage fee.** The ₹499 is refunded in full (refund for Finance/CEO to release, `refundKind = 'first_hire_unfilled'`) when no one is selected within `firstHireRefundDays` (15) of the payment, unless the business recorded "not selected" for `firstHireRefundTurnDowns` (2) people (daily joining-reward job). Finance or the CEO can record a ₹499 paid before the software asked (`firstHirePaidOutside`). The amount is the one frozen with the signed text (`Business.firstHireFeePaise`, set on signing 1.3; a later Settings change applies to new agreements only). Code: `src/modules/first-hire/`.
- **Fee:** the percentage of the agreed first-month salary (`PricingPolicy.placementFeePercent`, **15%** from 1 Dec 2026; was 50%) plus GST (`gstPercent`, **0** until Laboura is GST-registered; was 18%), paid **the moment the candidate is selected**, within 24 hours. The joining date is confirmed only after payment. No deposit apart from the first-hire ₹499.
- **Interviews:** walk-in, 10:30 AM–6:00 PM by default. The owner records the result in the app by OTP **by 8 PM the same day**; the candidate is asked at the same time whether they were offered the job.
- **Change time / cancel an interview (owner, 4 Dec 2026; `docs/api/phase-15.md`):** the field agent (own businesses), call agents, the Team Lead (own team), the Manager (own tree) and the CEO may change the time of, or cancel, an offered or booked interview with no result whose slot is not over. Change time: a new date/time by the booking rules (in person 10:30 AM–5:00 PM, phone 9 AM–9 PM, never past), who asked (owner / job seeker / Laboura) and a reason; the old interview becomes `rescheduled` and a new one is offered for him to accept again; no hit, the 30-day clock untouched; agents move one interview at most 2 times, then only a Team Lead, Manager or the CEO; audited. Cancel reasons: business filled elsewhere / closed or unavailable / vacancy changed / booked by mistake; no hit, he is freed. "He doesn't want it" is not a cancel: it is his decline (a hit), with a warning first. A "yes" after the slot has ended confirms nothing, counts as his reply (no no-reply hit) and gives his agent a task to give a new time. "Ask to change the time" in the Laboura app gives the agent a task. Only approved WhatsApp templates are used, their texts unchanged.
- **Account agent:** every business has one — the field agent who onboarded or verified it. Only the account agent, their Team Lead and management edit it. Call agents may add vacancies to any business by phone; the account agent is notified.
- **Who does the "Team Lead check" (owner decision, 5 Dec 2026):** a business waiting in `pending_tl_check` is checked by the **onboarding agent's Team Lead** (the account agent, else the agent who created the lead). An agent with no (active) Team Lead who reports to a Manager → **that Manager**; an agent who reports to the CEO, a CEO account, an owner account, or a business nobody onboarded → **the CEO queue** (any CEO may approve, also one onboarded by a CEO account — there are only the two owners); a Team Lead who onboarded it himself → his Manager. Worked out live from the reporting line (`src/modules/business/business-check-route.ts`), never stored, so businesses already waiting move to the right queue without a migration and nothing is approved automatically. The check screens ("To check (reasons)", T-Checks for the CEO, Manager and Team Lead) show each business's "Check by" and who onboarded it, the viewer's own first with "Waiting for your check"; the status reads whose check it waits for ("Waiting for the CEO's check", "Waiting for the Team Lead's check (name)") on the business lists, profile, "Waiting" tab, stuck box and Laboura Field; the check's bell for a CEO- or owner-onboarded business rings the CEOs. Who may approve is unchanged (Team Lead of the business's team, Manager, CEO).
- **A business that calls in** is a lead until a field agent's verification visit. No candidate is shown to an unverified business.
- **No-documents businesses** (no licence, no GST): live photo, location check, and Team Lead approval before any candidate is shown.
- **Shifts (owner decision, 1 Dec):** a business shift is at most **16 hours** (a shift past midnight counts on); a longer one is refused as an AM/PM slip (`business-shift.ts`, `MAX_SHIFT_MINUTES`).
- **Agreement signed by OTP**, including the no-bypass clause: hiring anyone Laboura introduced within **12 months** costs **the fee plus a 50% penalty on top of the fee** — 15% × 1.5 = **22.5% of that person's first month's salary** (+ GST when GST is on) — owner, 5 Dec 2026 (replaces "0 penalty" of 2 Dec). Stored as the fee percent (15) with `PricingPolicy.noBypassPenaltyPercent` = **50**; the agreement (1.4 text, numbers from Settings) shows `bypassPercent` = fee × (100 + penalty) / 100. A signed business keeps the numbers frozen with its signed agreement.
- **60-day guarantee** from the first employee's joining date. **Up to 2 free replacements**, on the same clock. If the second replacement also leaves, the guarantee ends with no refund. If the business rejects **2 replacement candidates**, the guarantee ends with no refund.
- No replacement within **15 days** of the business's report of the worker leaving (`PricingPolicy.replacementSearchDays`; the signed agreement says "within {{searchDays}} days of your report", owner decision 9 Dec 2026 keeps the code, which counts from the dropout report; the clock pauses while the business is suspended) → **flat 100% refund**, released by CEO or Finance.
- **Claims:** reported within **7 days** of the worker leaving, fee paid in full, reason from the fixed list, a recorded exit call to the worker, decision by a Team Lead or Manager within 48 hours.

### Referral partners
- **₹150** (decided 28 Nov; was ₹200) when the referred candidate **joins** — not when they pay. Released by CEO or Finance.
- Payout UPI or bank details are checked by name; changing them needs an OTP and a 48-hour wait.

### Customer self-service edits (owner, 6 Dec 2026)
- **Edit my details** in the Laboura app (`GET`/`PATCH /customer-api/v1/me/profiles/:id/details`, `customer-profile-details.service.ts`). **Owner decision 7 Dec 2026 (replaces the 6 Dec text for these fields), job seeker and referral partner:** name, date of birth (job seeker) and gender (job seeker) stay editable in the app even after an ID check passed or is waiting. A new value that matches what the ID check recorded (name after normalising case, spaces and dots; date of birth and gender exactly) is applied at once. Anything else, or nothing recorded to compare, is NOT applied: it is stored as a pending change (`CustomerPendingDetailChange`, one per person and field; the requested value is personal data, kept only there and deleted on anonymisation) with a "Change of details" call task (callback topic `profile_change`; notes and audit hold field labels only, never values). A Team Lead (own team), a Manager (own tree) or the CEO approves (the value is written with the usual edit rules, 18+ included) or rejects it (`customer-detail-change.service.ts`, audited by field name). A date of birth under 18 stays `422`. A job seeker's matching fields `trades`, `travelDistanceKm`, `shiftPreference`, `jobType`, `locality`, `pincode`, `latitude`, `longitude` are editable after the ₹499 is paid too; `minSalary`, `maxSalary`, `salaryPeriod` and `availableFrom` still lock once paid (`409 FIELD_LOCKED`, reason `paid`: they decide what a suitable offer, a hit and a refund are); spoken languages always change. A business (rules unchanged): only the owner (no branch) edits; name, legal/owner name, type and address lock once the agreement is signed (or past `lead`); hours, working days, size, contact name and billing stay editable; GST / licence / PAN numbers and the Maps proof are never edited in the app. UPI keeps its own 48-hour rule. WhatsApp numbers are not edited in the app. A locked field answers `409 FIELD_LOCKED` and "Ask us to change" (callback topic `profile_change`, a "Change of details" call task). Audited by field name only.
- **Change my mobile:** a code to the CURRENT number (step-up `change_phone`) then one to the new number; the account, its phone sign-in and its records on the old number move together, other sessions end, the old number is told (`customer-phone-change.service.ts`). A number on another account or record, or banned: one generic `409 PHONE_IN_USE`. **Old SIM lost:** the new number passes a code and goes on the missed-call list; an agent checks the person and changes the number with the staff edit, which moves the app account on the old number too and ends its sessions (`moveCustomerAccountWithRecord`, skipped and logged when another app account has the new number).

### Customer app v3: business (owner, 6 Dec 2026)
- **The owner manages his vacancies in the app** (`customer-hiring.service.ts`, docs/customer-app-api.md §22): only the owner (role `owner`, no branch) edits or closes. An edit follows every staff-edit rule (M2: back to "waiting for the owner", new confirmation round, minimum-wage check) and the contact person confirms it in the app with a fresh code (step-up `confirm_vacancy`). **The owner may close his own vacancy with a reason** (filled elsewhere / not needed / other) while it is open, a draft, waiting for confirmation or for the Team Lead's check — never while a selected person's fee is unpaid or a paid person has not joined (`409 VACANCY_NOT_CLOSABLE`; his agent closes those). Its offered and booked interviews are cancelled the usual way (no hit, he is freed, both told). The vacancy's agent and account agent get a `vacancy_owner_changed` bell.
- **History and staff:** the vacancy page keeps every interview and its result (not 3 days), and "My staff" lists every placement with the 60-day guarantee (first names only, no fee). The owner sees his team and may remove a manager's or branch's access (never the owner). A 9 AM in-app message tells a business how many interviews it has that day (no WhatsApp or SMS).
### Customer app v3 (owner, 6 Dec 2026)
- **My jobs, Payments, partner Referrals and Earnings** in the Laboura app are read-only views over the existing records (`docs/customer-app-api.md` §22). A job seeker sees a business's name, address and pin only for an interview that was booked (details sent) — never for a profile shared, an offer, a declined offer or one he did not answer. A partner sees first names only.
- **Answering an offer in the app** uses the offer link's rules exactly (`InterviewService.respondFromApp`); a "no" that is a hit needs his confirmation first (`409 CONFIRM_HIT`).
- **A partner changes his UPI ID or bank account in the app** (payout-details link, code to his number) once his ID check passed; the 48-hour wait applies as before.
- **Reminders** go in the app only (inbox + push, no new WhatsApp/SMS template): the evening before a booked interview (from 7 PM IST), about 2 hours before it, and "How is your new job?" on day 7 and day 30 after joining (`customer-reminders.service.ts`, on the 5-minute notification sweep).

### Money
- All amounts in integer paise.
- **Collected by UPI straight into the company current account**, with a separate QR code or link per payment carrying the exact amount and a reference. A payment gateway is used only when the payer chooses a card.
- **A screenshot is never proof of payment.** A payment counts only when the bank confirms it.
- Everything going out — refunds, payouts, rewards — is released by the CEO or Finance.
- **Expenses (owner, 4 Dec 2026):** Finance approves a bill **below** its limit (`PricingPolicy.financeExpenseLimitPaise`, ₹10,000); **₹10,000 and above needs the CEO** (`expenseNeedsCeo`: amount ≥ limit).

### Identity
- Aadhaar (decided 14 Nov): an in-house check of UIDAI's Secure QR — scanned with his own phone in his link (or read from his e-Aadhaar PDF in the browser), or live in Laboura Field; only the QR's text reaches the server, which checks UIDAI's signature, 18+, the name and whether his OTP-verified phone is linked (not linked: a flag, not a block). No verification company and no outside ID service. PAN, driving licence or voter ID are always offered too: a live camera photo of the card plus the typed number, checked by the Team Lead by eye in T-Verify (pending until approved; only the type and last 4 digits are kept; the photo is deleted after the decision or 30 days). Store only: verified yes/no, method, time, the QR's reference (last 4 + time stamp), name, DOB, gender, area, pincode, name match, phone linked, 18+, the consent; the QR photo only until the Team Lead's check (30 days at most). **Never** the full number, any image of the card, the XML or PDF or the address.

### Keeping data (replaces the 25 October "never delete" rule)
| Data | Kept | Then |
| --- | --- | --- |
| Payments, invoices, refunds, payouts | 8 years | deleted |
| Job seeker, business, referral profiles | 23 months after last activity | anonymised |
| Identity verification | result only | — |
| Call recordings | 1 year, or until a dispute closes | deleted |
| Login and access logs | 1 year | deleted |

Personal data never goes into the audit log or status history.

### Legal documents (Master Guide rev 176, 15 Nov)
- **Versions:** job seeker terms **1.3** (1 Dec 2026: no joining reward; 1.2, rev 211: 30-day start after the ID check, refund before a passed ID check, forged ID), business agreement **1.3** (1 Dec 2026: the ₹499 first hire, clauses 7.0, 7.0A, 10.0 — a draft approved by Agastya until a lawyer reads it; 1.2, rev 211: automatic verification, clauses 3.2–3.4), referral partner terms **1.0**, consent notice **1.3** (rev 211: adds "Your 30 days start only after your government ID is verified. Until then your registration is paused.", `GUARANTEE_START_NOTICE`, returned as `consentNotice` with the job seeker terms) (`src/modules/legal/legal-documents.ts` `LEGAL_DOCUMENT_VERSIONS`, `consent.constants.ts` `DEFAULT_NOTICE_VERSION`). Changing a text means a new version, a migration-free content edit and re-consent.
- **Texts** live in `src/modules/legal/content/*.en.ts`. English is the owner-approved text, word for word, and the only language (English only, everywhere: Master Guide rev 193, 17 Nov; `src/common/language/english-only.ts`). Every number is a `{{placeholder}}` filled from `PricingPolicy`; company CIN, registered office, GSTIN and the Grievance Officer come from Settings (C-Privacy → Company details) and read "to be added after registration" until the CEO fills them.
- **Shown as** "In short" first, then "Read the full terms", in English, on every link, in Laboura Field (read aloud) and in the customer app. Ticks are itemised and never pre-ticked.
- **Every acceptance** writes a `LegalAcceptance` row (document, version, language, OTP request, notice version, purposes, context) pointing at the exact rendered HTML in `LegalDocumentText` (keyed by its sha256). The business agreement's signed copy holds the **full** v1.1 text plus the filled acceptance record (S1). Job seekers' guarantee terms keep the version, language and hash they accepted at payment (`JobSeeker.termsAccepted*`); a running guarantee keeps that version (18.2).
- **Re-consent:** anyone whose latest acceptance is an older version (or notice) sees a blocking "We've updated our terms" screen on their link, in the customer app and as a banner in Laboura Field; consents given under 1.1 stay valid until then, but the server refuses paying, ID checks, interview bookings and accepting an offer with `RECONSENT_REQUIRED` (409) until the new version is accepted (`src/modules/legal/legal-status.ts`). The guarantee terms ticked at payment never decide the notice version. Re-consent is only for someone who did the first consent step; the page sends the hash of the text it showed and the server refuses a mismatch. Staff screens show which version each person accepted, with "View signed copy" (`GET /legal/acceptance-text/:id`, Manager/CEO).
- **Partners** give a separate ID-check consent (`aadhaar_verification`, S2) before any ID check.
- **Claims (D1):** "medically unfit or moved out of the city" (`medically_unfit_or_relocated`) is a covered reason. **D2:** replacing a selected candidate who never joined takes the same place in the chain and is **not** counted as one of the 2 free replacements (`Placement.countsAsReplacement = false`). **D3 (rev 181):** a replacement hired above the **highest** salary already paid a fee on in the chain (the first fee or any paid difference) pays the fee percent of the difference above that highest salary plus GST (₹25,000 fee → ₹20,000 → ₹25,000 = nothing; ₹12,000 → ₹14,000 paid → ₹15,000 = fee on ₹1,000; agreement clause 10.8) (`replacement_upgrade` UPI request, invoice line, Finance sees it) before the joining date is released. **M2 (rev 178):** unpaid after `PricingPolicy.upgradePaymentCancelDays` (7) from the selection, the daily placement job cancels the replacement (payment closed, vacancy reopened, candidate freed, `countsAsReplacement = false`, business told in the app and by SMS `replacement_upgrade_cancelled`); a Manager or the CEO can "Cancel now" with a reason. **M4 (rev 178):** a 100% business refund is the first fee plus every paid salary difference in the chain (`chain-refund.ts`; each part shown with its GST; the refund itself stays fees only until the CA answers). The refund payment saves its parts (`Payment.refundParts`) and credit notes, the GST screens and FN-Refund measure it against them (`refundBasis`). An awaiting-payment replacement counts as selected, and ending a guarantee by refund cancels any open salary-difference request. H3: cancelling a replacement sets the job seeker back to active only when he has no other confirmed or active placement; the selected job seeker is told (`selection_cancelled`, app + SMS). The daily cancel job isolates each row (logged) and always resumes ended suspensions.
- **Closing an unpaid replacement (`placement/cancel-upgrade.ts`):** one path for "not paid in time", "Cancel now" and a guarantee ended by a refund — placement locked first, only a row still awaiting payment changes, payment closed, candidate cancelled, job seeker freed (H3), the business and job seeker told, audited. Only the first two reopen the search (paused at once if the business is suspended).
- **Money after a closed request (C1, Fable re-check):** a payment that lands after its placement or ₹499 request closed (cancelled, or the person permanently banned) is never swallowed: it is marked failed and raises a `payment_mismatch` flag with reason `paid_after_request_closed`, `paid_after_gateway_failed` (closed by an earlier gateway "failed") or `paid_while_permanently_banned` (one open flag per payment) and the placement / job seeker code; a bank credit used for it is released. A paid claim that updates 0 placements is flagged too. Lock order everywhere: the placement (or the job seeker, for ₹499) `FOR UPDATE` first, then the payment.
- **D6 suspension:** CEO only, 30–90 days or permanent, with a reason, audited. While suspended a business adds no vacancies, is shown no candidates and books no interviews; placements, guarantees and payments already made carry on. **D11 permanent ban:** Manager or CEO, only for forged ID, fraud, theft or violence; audited; the same phone or ID fingerprint (Aadhaar, PAN, driving licence, voter ID, GSTIN) can never register again as a job seeker, business or partner. The hashes are HMAC with `PERMANENT_BAN_HASH_KEY` (never change it, or old bans stop matching). His open ₹499 requests close at ban time and money arriving later never reactivates him (flagged for a refund); a banned business cannot be given a time-limited suspension. **M9 (rev 178):** a ban covers every profile of the person on the same phone or ID fingerprint (job seeker, business owner, referral partner) — now and for new registrations; `PermanentBan.coveredProfiles` keeps what each was. **M7:** only the CEO lifts a ban (`POST /permanent-bans/:type/:id/lift`, reason required, audited); the row stays, marked lifted, and every profile goes back to what it was (a job seeker whose earlier status was not kept, or was anything but active / paused / inactive, is paused for review). **H1 (overlapping bans):** a ban never re-covers a profile another live ban already covers (it copies that ban's `before`); lifting one ban skips profiles still under another; the cover lookup and insert run in one transaction under an advisory lock. **H2 (rev 181):** only a phone or Aadhaar match auto-covers and blocks. A voter ID / driving licence / PAN match (type + last 4 + name) raises a `possible_banned_person` review item for a Manager or the CEO (C-Audit-Flags, MG-Flags): "Confirm — same person" covers the profile under the ban, "Not the same person" clears it (`POST /permanent-bans/possible-matches/:flagId/confirm` / `not-same`, reason required, audited; the generic Resolve refuses it). Until decided, the ID check, the ₹499 and the terms step answer `409 UNDER_REVIEW` with a neutral "being checked" message — never "ban". An existing ₹499 waits too (re-send, payment page, card start; the public summary returns `underReview: true` and no way to pay); money that still arrives is recorded but does not activate him (`payment_mismatch`, `paid_while_ban_review_open`), and "Confirm — same person" raises a refund flag for it. One open item per profile (raised under a per-profile advisory lock); an ID sent before a ban is checked against it when approved; "not the same" for one ban never hides another ban on the same ID. A ban, its lift and "Confirm" share the `permanent-ban` advisory lock (the lift re-reads the ban inside it and dismisses that ban's open items, audited); both decisions close the item only while it is still open. The example `PERMANENT_BAN_HASH_KEY` from `.env.example` is refused in production. **M10:** a suspended business interviews no one (replacements included); the 15-day replacement clock of its open claims pauses (`ReplacementClaim.searchPausedAt` / `searchPausedSeconds`, `claim-clock.ts`) and continues when the suspension ends; refund lists, money at risk, guarantee exposure and refund approval respect it; a permanent suspension keeps it paused and the claim shows on C-Claims for a Manager or the CEO. **M3 (rev 181):** a refund already due before a suspension began stays owed (only pauses that began earlier are subtracted). **M4 (Fable re-check):** a suspension cancels the business's upcoming offered and confirmed interviews (`cancelReason = 'business_suspended'`) and tells both sides (`interview_cancelled`); a "selected" result is refused while suspended. Pause and the suspended list cover only open searches.
- **S10:** `offer_rejected` is treated as `offer_declined` everywhere (a hit that ends the refund). **D17:** invoices never print the candidate's phone; the candidate's full name and joining date show only after the payment is received.

### Staff
- Everyone is salaried. No commission for anyone.
- Monthly targets as built in Phase 6.7.

### Call quality audits (owner decisions, 9 Dec 2026; plan `docs/plans/audit-feedback-to-agents-plan-2026-12-09.md`)
- **One audit per person per call** (`CallQualityScore` unique on `callRecordId` + `scoredByStaffId`; it was one per call, changed with the owner's approval). A call may be audited by several people (Team Lead 2 per agent per week, Quality Auditor 3 per agent per week, Manager at least 1 per agent per month, a CEO audit counts for the Manager); each person saves and changes **only his own** audit (`auditId` of someone else's is `409`), every change needs a reason and writes a `CallQualityRevision` (the first score is never overwritten), and an audit with an open review is not edited. The auditor's role is stored as `auditType`. Every call list answer carries the "Audited" badge data (`audits`, one entry per audit, no comments); each audit counts once in an average and a critical fail counts as 0. No Manager bell when two audits of a call differ. The targets, the review window (`qualityReviewFlagHours`, 48) and the chat window (`qualityThreadOpenDays`, 7) are CEO settings (`PricingPolicy.quality*`, null = the default in `quality.ts`).
- **"My quality" (owner decision, 9 Dec 2026; `src/modules/quality-feedback/`):** a call agent or field agent reads the audits of **his own calls** with the score and the auditor's comments: `GET /me/quality` (list, this week and month, last 8 weeks, points missed most; `?month=`, `?summary=1`), `GET /me/quality/:auditId` (the form with his answers, every comment, group totals, the coaching step, the score history without reasons, his coaching notes of kind `quality_coaching` only, never warnings), `POST /me/quality/:auditId/acknowledge` ("I have read this", set once, required only for a critical fail). Own and shared audits only, worked out on the server (`staffId` = the signed-in person and `sharedAt` passed); another person's audit, an unshared one and an unknown id are all 404. No other agent's score, no team average, no ranking, no export. Phone numbers are last 4; free text (his own call note) is masked again. A call agent plays his own audited call through `GET /calls/:id/recording` (each play logged); Laboura Field has no player yet.
- **Audit bells (owner decision, 9 Dec 2026; `src/modules/quality-feedback/quality-bells.service.ts`):** every audit rings the agent (`quality_audit_shared`, information, once per audit; a critical fail is the To-do `quality_audit_failed` that stays until he presses "I have read this") and, when someone else wrote it, his Team Lead (`quality_agent_audited`, information). A critical fail also gives the Team Lead the To-do `quality_coaching_due` (2 working days) that is done when he saves a coaching note linked to the audit (`POST /team-lead/agents/:id/notes` with `callQualityScoreId`; the note kind is then `quality_coaching`, and that kind without an audit is 400). `quality_recheck_due` goes to the auditor once the follow-up date of a critical fail (none: 7 days after it) has come, until a re-check audit of that agent (`isRecheck: true` in the audit body) is saved; it is swept with the request bells and looks back 30 days. Bell text carries the score and band only, never a comment or a phone number. A bell failure is logged and never stops an audit. An audited Team Lead gets no bell yet (no screen for it).
- **Chat on an audit (owner decision, 9 Dec 2026; `src/modules/quality-feedback/audit-thread.*`):** every audit has one thread, with or without a review. The agent posts and reads through `POST /me/quality/:auditId/messages` and `GET /me/quality/:auditId` (`thread`, with `open`, `canPost`, `openUntil`, `unread`); his Team Lead, the call's auditors, the Manager of his tree and the CEO use `GET` and `POST /quality/audits/:auditId/messages`. Who may take part is worked out live from the reporting line on every request (`AuditThreadService.access`); anyone else, another agent's audit and an unshared audit are 404, Finance and the other roles 403. A message is 1 to 500 characters, no 10-digit number (400), no edit and no delete; it is audit-logged as `quality.audit_message` with the audit id and length only. The chat takes messages for `qualityThreadOpenDays` (CEO setting, default 7) after `sharedAt`, and longer while a review of the audit is `open` or `with_manager`; after that 409 `THREAD_CLOSED` (reading still works). A post gives each other participant (the agent, his Team Lead, the call's auditors, anyone who posted) ONE open `quality_audit_message` bell for the audit, with no message text; opening the chat clears it. Unread = messages by others after the person's `CallQualityThreadRead.lastReadAt` (posting does not mark it read); `/me/quality` rows and summary carry `unreadMessages`.
- **"My quality" in the call agent console (owner decision, 9 Dec 2026; `web/src/screens/call-agent/CA-MyQuality`, `CA-QualityReview`, `_quality/`):** sidebar tab "My quality" (badge = new reviews + unread chat messages, from `GET /me/quality?summary=1`), the list with this week / this month / last 8 weeks / what to work on, and `/call-agent/quality/:id` with the read-only form, ▶ (the recording link is asked for only on press, no download), "I have read this" and the chat with a reply box (read-only with the closing date after the window). A Home card (`MyQualityCard`) shows the week and what needs him, and hides itself on any error. The review request ("I think this score is wrong") is not built yet. Release migration `20261224000100_audit_feedback_share_backfill` (data only) gives every review the agent has not opened or confirmed `sharedAt = release time`, so the 48-hour and 7-day windows start when he can first see them. Laboura Field (field agents) uses the same `/me/quality` API; its screen is not built yet.

### Attendance (Master Guide rev 206, "Attendance start and console layout", decided 22 Nov)
- **The day starts at sign-in.** For call agents, field agents, Team Leads and Managers, the first successful sign-in of the IST day (web console or Laboura Field) opens the attendance day in **Start of day** (`start_of_day`; `AttendanceService.openAtSignIn`, hooked into `AuthService.issueSession` through `StaffSignInHooks`). There is no "Start my day" button for them (`POST /attendance/login` stays for compatibility and for Finance). Lateness, grace and the own shift are measured from the sign-in. Log out ends the day; Resume my day (same day) and a Team Lead's Reopen come back to Start of day. A day closed by a senior or the night clean-up is never reopened by signing in. CEO, Finance and owner accounts are unchanged. A field agent's location comes with the sign-in when Laboura Field sends it, else Laboura Field saves it right after (`locationSaved: false` → `POST /attendance/login` with the location).
- **Start of day** is unproductive (not production, not a break; `AttendanceDay.startOfDaySeconds`), shown with its own label and colour on CA14, My attendance, T/MG/C attendance screens and the live boards, and is never picked by hand. Only **Active** (the name shown for `available`; the code value is unchanged) receives calls: incoming-call routing, `POST /calls`, the missed-call hand-out, WhatsApp / lead assignment and app sign-up calls treat Start of day as not available (`NOT_IN_START_OF_DAY`). More than 15 minutes in Start of day rings the Team Lead (the Manager for a Team Lead) once a day (`start_of_day_long`), cleared when they pick a status.
- The status picker: Active, Team meeting, One-to-one, Training, System problem, Short break, Lunch (field agents: the same; visits still set On visit / Travelling). `after_call_notes` is shown as **After-call work** (2 minutes, then Active).
- The call agent console's navigation (Home, My follow-ups, WhatsApp, My targets, Attendance) is a left sidebar like the Team Lead, Manager and CEO portals (`callAgentSidebar`), with the name and Log out at its foot and the status menu top right; below 900 px it folds into a menu button.
- **Another ID approved (rev 211, replaces the 22 Nov automatic payment link):** approving a PAN, driving licence or voter ID of a job seeker who has paid starts his 30 days, sends `guarantee_started` and gives the agent a `guarantee_started` bell (`JobSeekerFlowService`, registered on `OtherIdDecisionHooks`); the answer's `followUp` says what happened. Before payment nothing is sent. API: `docs/api/phase-21.md` (last section).
- **The owner keeps the contact (owner decision, 9 Dec 2026; `src/modules/whatsapp-inbox/lead-assignment.ts`, `agent-waiting.ts`):** a WhatsApp conversation or referral partner's lead goes to the person's own agent (assigned agent, else the registering agent; business: account agent, else lead creator) at once, even when that agent is off shift or not signed in; it shows in their Home ("Waiting for you") when they sign in. Fair share (fewest open items among agents on shift) applies only when the owner is no longer an active call agent (left, deactivated, locked) or is on a full leave day (that item only; ownership is unchanged). With nobody on shift and no owner, the active call agent with the fewest open items gets it (`fair_share_off_shift`); it stays unassigned only with no active call agent. An owner-assigned item (`assignmentReason = 'own_agent'`) is **never moved automatically** (owner decision, 9 Dec 2026, replaces the first version that moved it after 2 hours): when it has waited untouched for 2 working hours of the owner's shift time (`OWNER_ESCALATION_SECONDS`, counted by the 2-minute sweep in `ownerWaitSeconds`, shift hours whether signed in or not, never on a leave day) the sweep only sends the owner's Team Lead one info bell (`whatsapp_escalated`, `referral_lead_escalated`, kinds kept) and sets the "waiting too long" marker `escalatedAt` (`escalatedFromStaffId` stays empty and `assignedStaffId` never changes); the marker clears when the agent answers or makes the first call, the item is reassigned, or the person writes again. A Team Lead's "assign" or an agent's "take" (`manual`, `taken`) is never undone by the sweep. Team Lead, Manager and CEO see what waits for each agent, an absent one's too, in `GET /whatsapp/overview` (`agents[].waitingItems`, each with `waitingTooLongAt`; `waitingTooLong` counts per agent and overall) and reassign with the existing `POST /whatsapp/conversations/:id/assign` and `POST /referral-leads/:id/assign`. Inbound call ringing (`InboundCallRouter`) is not changed by this rule.

---

## 7. Access control and login (Master Guide, 2 November 2026)

Enforced server-side on every request, through the guard — never by hiding a button.

| Role | Job seekers / referrals | Businesses | Vacancies / placements | Payments | Pricing | Targets |
| --- | --- | --- | --- | --- | --- | --- |
| CEO | all | all | all | all; releases money | **only writer** | all |
| Manager | own teams' records + records with no owner yet, phone numbers masked (rev 182) | own teams' + no owner yet, masked (rev 182) | own teams' + no owner yet (rev 182) | **none — no rupee figure anywhere** (reconfirmed 11 Nov) | **none** | own tree |
| Team Lead | own team | own team's businesses | own team | none | none | own team |
| Call Agent | create and edit | read all; create leads; add vacancies to any business | read all | none | none | own |
| Field Agent | city-wide | read all; edit only where account agent | read all; act on own businesses | none | none | own |
| Finance | read, personal data masked | read, masked | read | all; releases money | none | none |

- **Only the CEO sees full phone numbers**, and every answer that gives him one is audit-logged with the records it named. Agents, Team Leads and Managers see the last 4 digits; Finance sees none. Calls go through the calling system.
- **Field agent dial-pad call (owner decision, 8 Dec 2026):** a field agent selling in a shop taps Call in Laboura Field and the phone's own dial pad opens with the job seeker's number (`POST /field-selling/dialpad-calls`, only for a vacancy of his own business, a suitable candidate, with job-matching consent and not on do-not-call). This is the one place an agent sees a full job seeker number; every showing is audited with the last 4 digits only. The call is not recorded and has no phone-system call record, so it can never create a hit or a no-pickup: back in the app he answers "Did you make the call?" and, if yes, interested / not interested / call back later with a note (`FieldDialpadCall`, `POST .../result`). Masked calling for field agents comes later (TeleCMI pricing question to the provider). Call agents keep TeleCMI browser calling.
- **Managers see no money:** money-only endpoints refuse them and every other answer has its money fields stripped (`src/common/rbac/money-visibility.ts`).
- **A Manager acts only inside their own reporting tree** (create, lock, unlock, deactivate, re-issue, targets, audit log) and cannot create CEO, Manager or Finance accounts. A Team Lead reads only their own team's audit rows.
- **A Manager reads only their own teams' records, plus records with no owner yet (Master Guide rev 182)**, with no money and phone numbers masked: job seekers and referral partners (the agent who registered them), businesses (the account agent, else the agent who created the lead), vacancies (the agent who captured them, or their business), interviews and placements (their business or job seeker). The owner rules are those of `src/common/rbac/own-team.ts`; the Manager pipeline lists and profiles apply them (`src/modules/ceo-portal/record-scope.ts`, `/manager/job-seekers|businesses|vacancies|interviews|placements|referrals`); another tree's profile is 404.
- **Business checks (owner decision, 5 Dec 2026):** the "Team Lead check" of a business goes to the onboarding agent's Team Lead, else the Manager the agent reports to, else the CEO queue (CEO and owner accounts' onboardings included; §6 Businesses). The Team Lead still decides only his own team's; the Manager and the CEO decide any in their view.
- **A Team Lead never approves a business he onboarded himself (owner decision, 5 Dec 2026).** "Onboarded" is the person the check route uses: the account agent, else the agent who created the lead. `POST /businesses/:id/verification/approve` refuses him with `403 TEAM_LEAD_OWN_BUSINESS` ("You onboarded this business yourself, so you cannot approve it. Your Manager checks it.") before any other check (`teamLeadOnboardedHimself`, `src/modules/business/business-check-route.ts`); the check screens drop the Approve button for him (`approveRefusedReason`) — the server rule is the real one. A Team Lead still approves businesses of agents in his team, and the Manager and CEO paths are unchanged. Test: `business-tl-own-approve.spec.ts`.
- **Every route has a role guard or `@Public(reason)`**; `src/common/rbac/route-guard-coverage.spec.ts` fails the build otherwise.
- **Nobody below Manager** can download or export lists.
- Every sensitive write is audited with actor, time, reason and the fields that changed.

### Login (Master Guide rev 174–175, 15 Nov)
- Staff log in with their **staff code** and password (at least **8 characters**). Email is optional for every role and is never a login identifier.
- **New accounts: a temporary password, no link.** Creating any staff account (and "New temporary password", "Reset sign-in completely", reactivation, the first CEO from `/setup`) gives a temporary password shown once to the senior next to the staff code: 8 characters as two groups of 4 (`K7M4-Q2PX`), capitals and digits without 0/O/1/I/L, accepted in any case and with or without the dash. Stored only as a bcrypt hash (`Staff.tempPasswordHash`), never logged, answers carrying it are `Cache-Control: no-store`. Valid 72 hours (decided 21 Nov; was 24), works once; a newer one kills the older. The account stays "Not signed in yet" (`pending_invite`) until set-up finishes. Invite links are gone. The temporary password box offers **Share on WhatsApp** only for call agent and field agent accounts (they still need device approval and a login code); for the CEO, Managers, Finance and Team Leads it is Copy only, read out on a call.
- **First login** (web `/login` and Laboura Field): staff code + temporary password → **no session**, a 15-minute set-up ticket bound to that device id (`/auth/setup/*`) → live selfie (required whenever none is on file; the server refuses the password before it) → new password twice (not the temporary one) → CEO/Manager/Finance/Team Lead: authenticator QR + first code in the same step → password and authenticator switch on in one conditional update that also clears the temporary password → "Password set — sign in" → normal sign-in. An authenticator user whose temporary password came with a reset that kept their authenticator types a code from it instead. Wrong authenticator codes count like wrong passwords; a locked account (5 wrong tries or a senior's lock) gets no use of its ticket, and the lock ends the ticket.
- **Who signs in how.** CEO, Managers, Finance and **Team Leads** use their own authenticator app (TOTP) — no login code (`src/common/auth/sign-in-roles.ts`). A password alone never opens a session for them: without an authenticator they are refused and a senior gives them a temporary password to set it up. Call agents and field agents need a **6-digit login code** at the first sign-in of the day on a device (decided 21 Nov; later sign-ins that day on the same approved device and app need only the password — a new device, the next day, a re-approved device or sessions ended by a password change, reset, lock or a senior ask again), revealed by a senior on the login code screen and recorded; codes are never stored. Team Leads and the Manager above get a bell (`login_code_request`, `device_approval_request`) for every login-code and new-device request. Login codes: a Team Lead for their own team, a Manager for people in their teams, the CEO for anyone.
- **Approved devices only**, for every role. An agent's new device is approved by their Team Lead (or a Manager/the CEO); a Team Lead's by a Manager or the CEO; a Manager's or Finance's by the CEO; the CEO approves his own with his authenticator code (decided 11 Nov).
- **Owner agent accounts** may report directly to an active CEO (no Team Lead); their login codes and device approvals then come only from a CEO (a founder may approve his own owner account — a different staff row, recorded; reset reveals and temporary passwords for it carry `ownOwnerAccount: true` in the audit row).
- **Forgot password** (login page, web and Field): staff code → a red **PASSWORD RESET** card on the code screens of those allowed to approve it (a Team Lead for their own agents; a Manager for people below Manager in their teams; a CEO for anyone; a CEO's reset only by the other CEO; Finance by a CEO; never one's own) → they call back from their own contacts and reveal a 6-digit reset code: single use, 15 minutes, only on the device and sign-in that asked, its own HMAC label (never a login code), 5 wrong tries end it → code + new password (+ their own authenticator code for authenticator roles, who keep it). The request answers the same whether the staff code exists: no request is made for an unknown, inactive or limited account, and the answer carries a stand-in id worked out from the staff code, device and 15-minute window, which repeats like a real open request; completing answers the same for an unknown request, one not revealed yet and a wrong code. 1 open request per account (also a partial unique index); a request from the person's own approved device replaces one from an unknown device, and unknown-device requests never count against an approved device's 3 an hour per staff code. The public `/auth/setup/*` and `/auth/password-reset/request|complete` routes are throttled per connection only (nothing in the body opens a fresh bucket). Wrong reset codes take a try before the comparison (never more than 5). The old password works until the reset completes; only a senior's lock refuses the completion and ends the request; 5 wrong codes on the request end it. The login-code step names a CEO (`codeFrom: 'ceo'`) for an owner account that reports to a CEO, otherwise the Team Lead.
- **Lost authenticator and forgotten password together:** Forgot password cannot finish for an authenticator role (it asks for a code from the authenticator they keep); accepted (Fable L-D): the way out is a senior's temporary password ("Reset sign-in completely").
- **Locks during set-up and reset:** only a lock a senior placed stops a set-up ticket or a reset request (and ends it). A wrong-password lock from the login page does not, because anyone who knows a staff code can cause one. Authenticator guessing is stopped on the ticket or request itself: 5 wrong codes end it (on a reset request, wrong reset codes and wrong authenticator codes share the 5 tries). Wrong set-up codes also count on the account, so a new ticket waits for that lock to end. Signing in with the temporary password no longer clears earlier wrong tries; only a finished set-up does. After the code is accepted, completing a reset answers like a stand-in (`code_invalid`) for another app, an ended request or a refused one; the page shows "run out, ask again" from its own end time. The stand-in's end time is the end of its 15-minute window. Staff codes over 32 characters and device ids over 128 get the usual answer. `/auth/setup/*` allows 20 requests a minute per connection (onboarding days); `GET /health/proxy-check` (CEO only) checks `TRUST_PROXY_HOPS` (DEPLOY.md F11, a gate before going live).
- **Lost phone or authenticator: never from the login page.** A senior uses "Reset sign-in completely" (authenticator removed, every session ends, back to "Not signed in yet", temporary password; approved devices stay). A locked-out single CEO: the break-glass server command (DEPLOY.md), not reachable over HTTP.
- **After any reset:** every session ends, approved devices stay, a bell to the person's boss and the CEO, a notice at their next sign-in ("Your password was reset on … approved by …"), full audit; history on `GET /staff/password-resets`.
- **One login at a time. Staying signed in (Master Guide rev 202, 21 Nov):** while the person's attendance day is open on that approved device the session lasts the working day — no 1-hour-idle or 2-hour sign-out — up to a safety cap at the end of their own shift + 2 hours (`src/common/auth/session-day.service.ts`; the CEO, who marks no attendance, for the IST day he signed in). Outside an open day: logout after 1 hour idle or 2 hours at most. Log out (end of the attendance day) signs out in both apps. Every session on a device has a single-use refresh token: Laboura Field restores with `POST /auth/field/refresh`, the office web app renews with `POST /auth/session/refresh`, and both renew on a 401 before signing out. In Laboura Field, closing the app does **not** log out; the office web screens still log out when the browser closes (sessionStorage).
- **5 wrong passwords** lock the account for 15 minutes or until unlocked by a Team Lead, Manager or CEO.
- Staff log in from any network: there is no office-network rule (owner decisions 12 and 14 Nov). Every agent login needs a one-time code from a senior and every CEO, Manager, Finance and Team Lead login the authenticator code; field agents use their approved phone plus a location check. No fixed login hours; logins at odd hours are flagged.
- The CEO or a Manager can lock any account instantly.

### Security rules (red-team fixes, 16 Nov)
- **Edit routes write only an allowlist (AC-1).** `PATCH /referrals/:id`, `/businesses/:id`, `/vacancies/:id`, `/placements/:id` (and `/job-seekers/:id`) write only the scalar columns in their `ALLOWED_*_UPDATE_FIELDS` set; any other key is 400 before the permission check (`pickEditableFields`). `EditPolicyService.diffAndValidateReason` also refuses unknown keys, relations (nested create/update/connect) and values of the wrong type for the column (objects or operator objects on plain columns, arrays outside list columns). Never on an edit list: phone without OTP, status, verification and documents fields, GST/licence/PAN numbers, the account agent, paid/fee/GST/invoice fields, pause and suspension fields, confirmation fields, who registered or captured a record, and relations — each has its own route. Every phone change needs an OTP on the new number sent for that kind of record (`phoneOtpRequestId`, purpose `job_seeker`, `business_contact` or `referral`; M3), and the OLD number gets the `phone_number_changed` SMS (`sendPhoneChangedNotice`, `src/common/phone/phone-change-notice.ts`). A placement's agreed salary is CEO only, paid or not (M1); before payment the fee and GST are worked out again at the percentages frozen on the placement and the pending UPI request's amount follows, in one transaction (placement locked first, then the payment); refused for a replacement (its fee is the chain's salary difference) and while the owner is already paying the old amount (card started or UPI reference sent); after payment only the salary changes (D3 measures later upgrade fees against it). **M1-R1/R2/R3:** the recompute locks each pending request and reads it again before checking for a card start or UTR hint; `onPaymentSucceeded` takes the amount the caller checked the money against (`expectedAmountPaise`; bank match, Finance match, card webhook) and, under the locks, refuses and raises `payment_mismatch` (`amount_changed_before_confirm`) if the request's amount changed since; the new request after a recompute goes to the same number as at creation (branch contact for a branch vacancy, `resendPaymentLink`). **L4:** `PATCH /calls/:id` takes only `notes`, `agentOutcomeReason` and `reason` (text); any other key is 400. **L5:** a job seeker's `policeVerified` and `cvStoragePath` are never edited (400 by name); anonymisation deletes only objects under that record's own prefix (`job-seekers/<id>/`, `ownStoragePath` in `anonymisation.service.ts`). Closing a vacancy is `POST /vacancies/:id/close` (Team Lead of the team, Manager, CEO; reason required). **Vacancy edits (M2):** `salaryPeriod` is `monthly` or `daily`, min ≤ max; a change to the trade, salary, period or headcount of a non-draft vacancy runs `legalMinimumFields` again (the `ownerToldMinimumWage` tick goes with the PATCH); any change to a vacancy past the draft clears its confirmation and moves it back to `awaiting_confirmation` (also when it was already waiting), revokes its live confirmation links and starts a new confirmation round — the staff confirmation code is sent with purpose `vacancy_confirm:<vacancyId>:<round>` (`codePurpose`), so a code for the old details, or one from `POST /otp/send`, never confirms it; the answer carries `ownerMustConfirmAgain: true`. **M2-R1:** an edit and a confirm cannot cross. The edit locks the vacancy row (`FOR UPDATE`) and refuses with 409 if the status moved since it was loaded. Every confirm (code, link, in-app) locks the row and confirms only if the confirmation round is still the one the code was checked against (a link carries its round in `metadata.round`; a link without one is out of date) and the row is unchanged since it was loaded. Sending a draft for confirmation applies only if the draft is unchanged (`updatedAt`). **M2-R3:** past the draft the starting salary (`salaryMinPaise`) cannot be cleared or set to 0 when the trade, salary, period or headcount change, so the minimum wage check always runs. A closed vacancy cannot be edited (409). Never pass a request body (or a spread of it) to a Prisma write. **M4:** `src/common/prisma/prisma-write-check.spec.ts` walks the syntax tree of every file in `src/` and fails on any `<client>.<model>.create|update|upsert|createMany|updateMany(...)` whose arguments, `data` (or upsert `create` / `update`) are not written out in place as object literals, or that contain a spread — unless the site is on the reviewed list `src/test-support/prisma-write-allowlist.ts` with a one-line reason (key `<file> :: <function> :: <model>.<method> :: <problem>`). Prefer writing the data out in place; a new list entry needs the same review. The spec also proves it flags the e251250 `update()` methods that caused AC-1 (`test-support/fixtures/e251250/`). **M4-R1:** it also flags a computed key inside data, a nested relation write (`create`, `createMany`, `connectOrCreate`, `update`, `updateMany`, `upsert`, `connect`, and `data` under them) whose value is not written out in place, a write through a delegate held in a variable or reached by element access (`tx['payment']`, `(tx as any)[model]`) or by `.call` / `.apply`, `createManyAndReturn` / `updateManyAndReturn`, any `$executeRawUnsafe` / `$queryRawUnsafe`, and a `deleteMany` whose `where` is not written out in place.
- **Phone search: exactly the last 4 digits or a full number (AC-2).** `phoneSearchTerm` / `parseSearchQuery` treat any other run of digits as no search (5–9-digit suffix matches rebuilt full numbers from result counts). Every staff search by a full number (`GET /search`, CA09 business picker, CA15 partner lookup) writes a `search.full_number` audit row with the last 4 digits only and is limited to `FULL_NUMBER_SEARCHES_PER_HOUR` (30) per staff member in a rolling hour, counted from those rows (`src/common/phone/full-number-search.ts`; 429 above it). **L1:** an "Already registered" answer is a full-number search too: `POST /otp/send` records one (screen `otp_send`) when the number is ours and, at the limit, refuses every fresh send with 429 (hit or not, so the 429 does not tell); the job seeker, business and referral create routes record one (`<kind>_create`) before their "Already registered" 409. **L2:** `recordFullNumberSearch` counts and inserts in one transaction under `pg_advisory_xact_lock(hashtext('full-number-search:<staffId>'))` (`AuditService.log` takes the transaction as its second argument and, from `AuditService.prepare()` taken before the transaction, the code and device, so nothing inside the lock waits for a second connection). **L1-R1:** `POST /otp/send` runs the limit check, the duplicate lookup and the record in one transaction under that lock (`lookupAsFullNumberSearch`; the lookup reads through the transaction), so a burst of parallel sends cannot tell a number that is ours from one that is not. The CEO-only C-screens keep their "contains" search: the CEO sees full numbers anyway.
- **Public-page codes belong to the person and the link (AC-3, AUTH-2).** Every "Send code" on a public page (`POST /consent/send-otp`, payment-only, payout-details and vacancy-confirm links) sends with a purpose bound to that link (`publicPageOtpPurpose(token)`, `OtpService.sendPublicPageOtp`), and every public check uses `isVerifiedForPage` / `consumeVerifiedForPage` with the same token. Staff `POST /otp/send` only takes `OTP_PURPOSES`, so a code an agent sent (even one the person read aloud) never opens or completes a person's page, and a code from one link never opens another. The read-aloud flow stays on staff routes (CA08/FA10 registration with a staff OTP). One-shot submits use the code up: business agreement, interview owner result, a non-resumable consent link, payout details, vacancy confirmation. Resumable journeys (job seeker registration, partner registration) keep the page's code for their next steps until it expires (5 minutes after it was sent); the partner's code is used up when the payout details are saved. Staff routes that issue a link (`POST /consent/links`, `/businesses/:id/agreement-links`, `/referrals/:id/terms-links`) answer without the token (`withoutLinkToken`); the link reaches the person by SMS, and only the customer app gets a token, for the signed-in person. Tests read issued tokens with `test-support/issued-link-token.ts`. A person's own link is bound to the number it was sent to: a registration, partner-registration or business-agreement link without a phone opens nothing (400), and `OtpService.isVerified` / `consumeVerified` refuse when the phone passed is empty (`''` or null) instead of skipping the number check. Codes an owner reads out to an agent are bound to their record (`src/common/otp/bound-otp-purposes.ts`, sent with `sendBoundOtp`): the interview result in the shop (`interview_result:<interviewId>`, FA15f/FA15s) and the owner's presence at a verification visit (`owner_visit:<assignmentId>`, checked by `/field-visits/:id/verify` and the visit form); a code from `POST /otp/send` or another flow never completes them.
- **Audit rows show money only to the CEO and Finance (AC-4).** `GET /audit-logs` and `/audit-logs/:id` pass every row through `auditRowForViewer` (`src/common/rbac/money-visibility.ts`): for anyone else (Managers, Team Leads) money fields are removed from before/after (job salaries stay, as with `stripMoney`) and rupee amounts in the reason are hidden (`₹500`, and since L7 `Rs 500`, `Rs. 500`, `rs: 500`, `Rs-500`, `INR 500`, `रु 500`, `rupees 500`, `500 rupees`, `500 Rs`, `500 INR`, `500/-`, and a scaled amount whole — `₹ 5 lakh`, `Rs 2 crore`, `INR 20k` — any case; a bare number is left alone; the same pattern `stripMoney` uses for every string).
- **Customer sign-ups are no oracle (AC-6, INF-14).** A business sign-up in the app whose GST or licence number is already on another business gets a generic `409` ("We couldn't finish this sign-up in the app. Our team will call you…") and a `needs_help` event on its sign-up tracker — never "already registered" or which business (agents' forms keep "Already registered — open it"). An unknown, paused or own referral code gets one answer (`422 REFERRAL_UNUSABLE`); after `REFERRAL_CODE_REFUSALS_PER_HOUR` (5) refused codes in an hour the account gets `429 LIMIT_REACHED` (counted in `CustomerOtpAttempt` rows of kind `referral_code_refused`).
- **Receipt and invoice links expire (AC-5).** Their token is `<expiry>.<HMAC of id and expiry>` (`src/common/signed-link-token.ts`); `RECEIPT_LINK_VALID_DAYS` and `INVOICE_LINK_VALID_DAYS` (90 each) count from when the link was made. Staff screens make a fresh link each time; a payer or business with an expired link asks Laboura for a new one. Tokens of the old form (no expiry) are refused.
- **Query strings are plain text (IN-2).** The API's Express app uses the `simple` query parser (`case-sensitive-routing.ts`), and the global `PlainQueryGuard` (`src/common/http/plain-query.ts`) refuses with 400 any query value that is an object (or an array of anything but text), so `?status[not]=x` can never become a Prisma operator. A filter copied into a Prisma `where` goes through `queryText(value, name)` (one value; a repeated parameter is 400). Never write `where.x = query.x` without it.
- **The pay page has its own token (INF-1).** `/p/fee/<token>` and `/payments/request/<token>/...` open by a 256-bit page token (`payPageTokenFor(paymentId)`, an HMAC under a key from the server secret, `src/modules/payment/pay-page-token.ts`); only its SHA-256 is stored (`Payment.pageTokenHash`). `upiReference` stays the short UPI `tr=` / bank-matching reference and no longer opens the page. OTP-verified pages get the token from their own answers (`payPageToken` on the registration status and on the owner's result). Once paid, the page shows no receipt or invoice link (`sentBySms` says they went by SMS / WhatsApp) and closes `PAY_PAGE_DAYS_AFTER_PAYMENT` (30) days after the bank confirmed it. The invoice copy opened from a public link masks the owner's phone. **L3:** nothing opens a page by its UPI reference any more; requests made before page tokens get their hash (and, with `--resend`, a new link) from the one-off `npm run backfill:pay-page-tokens` (`src/scripts/backfill-pay-page-tokens.ts`, DEPLOY.md).
- **Login and reset codes are uniform six digits (AUTH-1):** `sixDigitCode` = HMAC digest modulo 10^6, zero-padded (`login-code.crypto.ts`).
- The office web app's staff pages stay behind Cloudflare Access. Laboura Field is exempt (field agents use it from their phones); the old `/field-agent` console is retired.

---

## 8. Unique IDs

Every core record carries a human-readable prefixed ID that agents read aloud
on phone calls. Generate sequentially, zero-padded to 5 digits.

`JS-00001` job seeker · `RF-` referral · `BZ-` business · `VC-` vacancy ·
`PL-` placement · `FA-` field agent · `CA-` call agent

These are in addition to the database primary key, not a replacement for it.

---

## 9. Testing

Tests are the contract. The rule: **code is not done until it compiles clean
and `npm test` passes.**

**Must have tests, no exceptions:**
- Every money calculation (fees, GST, refund ladder, payouts)
- Every state machine transition (hit cycle, placement lifecycle)
- Every RBAC rule — specifically, tests that assert a role is **denied**
- Every webhook handler, including being called twice with the same payload

**Time-based logic must use injectable time**, never `new Date()` inline, so
tests can fast-forward the clock. Refund-ladder tests must assert the correct
amount at day 15, 16, 30, 31, 45, 46 and 61.

Write the test in the same task as the code. Do not batch tests for later.

---

## 9a. Background jobs (one queue, one worker, a fixed number of Redis connections)

The free Render Key Value accepts about 50 connections and a zero-downtime deploy runs two copies of the app at once, so **a process opens at most 2 Redis connections** (web 1, worker/all 2; budget `REDIS_CONNECTION_BUDGET`, default 12). `src/jobs/redis-connection-budget.spec.ts` boots the app for each `PROCESS_ROLE` and fails if that grows; `src/common/redis/redis-connections.spec.ts` fails if any file other than `src/common/redis/redis-connections.ts`, `src/jobs/job-queue.ts` or `src/jobs/legacy-queues.ts` writes `new Redis(`, `new Queue(`, `new Worker(`, `new QueueEvents(` or `new FlowProducer(`.

- **Redis:** always `sharedRedis()` (and `whenRedisReady` / `pingRedis` for checks) from `src/common/redis/redis-connections.ts`. Never open your own connection, and never close the shared one (shutdown does).
- **Queues and workers:** every job uses the one queue `laboura-jobs` and the one Worker in `src/jobs/job-queue.ts` (`jobQueue`), which runs the handler registered under the job's **name**. Two runs of the same job never overlap; different jobs run side by side.

**How to add a scheduled job** (copy `src/jobs/win-back.job.ts`):
1. In `src/jobs/<name>.job.ts`: export `<NAME>_QUEUE = LABOURA_JOBS_QUEUE` and a unique job name `<NAME>_SWEEP`; `getQueue()` returns `jobQueue.queue()`; `readonly handle: JobHandler = () => recordJobRun(this.prisma, <NAME>_SWEEP, () => this.process())`; `getWorker()` returns `jobQueue.worker(<NAME>_SWEEP, this.handle)`; `schedule()` calls `this.getQueue().upsertJobScheduler('<scheduler-id>', <repeat from job-schedules.ts>, { name: <NAME>_SWEEP, opts })`; `onModuleInit()` returns unless `runsJobs()` and then calls `startScheduledJob({ name, handler: this.handle, schedule, startWorker, onError })`; `close()` calls `jobQueue.release(<NAME>_SWEEP)`.
2. Add the entry to `JOB_CATALOG` in `src/jobs/job-catalog.ts` (`queue: SHARED_JOB_QUEUE`, `jobName`, `schedulerId`, `runName`, `label`; no `legacyQueue`).
3. Add the job to `JobScheduleKeeper` (constructor and `handles`) and to `JobsModule` providers.
That is all: it automatically uses the shared queue and worker, the keeper puts its schedule back after a Key Value restart, `/health/ready` checks it, and it adds no connection.

**A one-off job** (queued by code, not on a schedule, like the recording copy): register the handler with `jobQueue.register('<name>', handler)` in `onModuleInit` when `runsJobs()`, and queue runs with `jobQueue.add('<name>', data, opts)` wrapped in a timeout on HTTP paths.

Nothing that starts with the app may wait for Redis: the app must start and answer `/health` with Redis down (`startScheduledJob` gives up after `REDIS_STARTUP_TIMEOUT_MS`, default 2 s, and the keeper catches up when Redis answers).

---

## 10. Git workflow

- One branch per task: `phase-1/task-3-rbac-guard`
- Commit when a task's tests pass, not before
- Commit message: what changed and why, one line, present tense
- Never force-push. Never commit directly to `main`
- Never commit `.env`, keys, or credentials

---

## 11. Boundaries

**Do freely:**
- Write code, tests and migrations for the current phase's tasks
- Refactor within a module you're already working in
- Add dependencies that are clearly needed and widely used

**Ask first:**
- Changing `prisma/schema.prisma` in a way that drops or renames a column
- Adding a new external service or paid API
- Changing anything in §2 or §6
- Starting work on a task from a different phase
- Any change touching how money is calculated

**Never:**
- Change a business rule in §6 to make a test pass
- Disable, skip or comment out a failing test
- Set TypeScript `strict: false`, or add `any` to silence a type error
- Store raw Aadhaar numbers or commit secrets
- Delete migration files that have already been applied

---

## 12. How to work a phase

1. Read `/specs/phase-N.md` — the current phase only. Ignore later phases.
2. Read `LESSONS.md` before fixing any bug; the answer may already be there.
3. Take **one task at a time**, in order. Do not start task 4 while task 3 is open.
4. For each task: write the code, write its tests, run `npm test`.
5. If tests fail, fix them. If you cannot after a genuine attempt, stop and report — do not disable the test.
6. When green, commit, then tick the task's checkbox in the phase spec.
7. Append any non-obvious bug and its fix to `LESSONS.md`.
8. When every task is ticked, run the **phase gate** at the bottom of the spec.
9. **Do not begin the next phase.** Report that the gate passed and stop.

---

## 13. LESSONS.md protocol

Before fixing an error, search `LESSONS.md` for it. After fixing a non-obvious
one, append:

```
## <short description of the error>
**Symptom:** what you saw
**Cause:** what was actually wrong
**Fix:** what resolved it
```

This stops the same bug being solved three different ways in three sessions.

---

## 14. When in doubt

Stop and ask. On this project, an agent that stops and asks about a refund
rule is doing its job correctly. An agent that guesses one is creating a
financial liability for the client.