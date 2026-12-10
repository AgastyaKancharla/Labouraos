# Session handover: Laboura, Wed 9 Dec 2026, about 21:00 IST

For the next Claude session (a new account that takes over tonight). Read this first, then `AGENTS.md`, then the plans in `docs/plans/`.
No secrets are in this file. The owner types every password, code and card himself. Never ask for them in chat.

---

## 1. Who and what

- **Owner:** Agastya Kancharla, co-founder of LABOURA Private Limited (Bengaluru). AgastyaOne is his separate software company. He has **zero technical knowledge**. Explain in plain words.
- **Product:** Laboura staffing and jobs platform. Repo `AgastyaKancharla/Labouraos`: `src/` NestJS + Prisma, `web/` React/Vite office consoles, `field/` and `customer/` Expo apps.
- **Go-live:** staff software and the Laboura Field app go live for staff on **Monday 14 Dec 2026, 9:30 AM**. At launch: 5 call agents and 5–6 field agents. Within a month: about 3 more of each, 1 Team Lead and 1 HR. The customer app goes to the stores later.

## 2. Standing rules from the owner (follow them)

1. **Opus only for planning and research. Sonnet for all building.**
2. Replies are short and phone-friendly. **Answer first, end with a question.** Ask questions **one at a time**. When you suggest something, ask more questions.
3. **No secrets through chat.** He types passwords, codes and card details.
4. Decide things yourself when you can; tell him what you decided.
5. **Merge a PR only when he says "ship" or "merge it".** (The auto-mode classifier blocked one merge before he said so clearly. Do not work around a denial.)
6. Nothing new reaches `main` before the code freeze (see section 3). Building on branches is fine.
7. The owner is in India (IST, UTC+5:30). Money is integer paise.

## 3. Go-live rules

- **Release 1: Thursday 10 Dec afternoon.** Code freeze and **Release 2: Thursday 23:00 IST**.
- After the freeze, only launch-blocking fixes: tested on the test server first, deployed by hand after the owner says "ship", and after 7 PM.
- Database changes in the first month are **additive only**. The one planned exception is the Quality unique-rule change (owner approved; section 6, PR 1 of the feedback plan), and it comes after launch.
- Hosting: AWS Lightsail Mumbai plus Supabase Pro Mumbai (Lightsail was blocked earlier). Render is the fallback. The Fly.io files were removed from the repo on 10 Dec (owner decision); the live settings are in `render.production.yaml`.
- Live setting to check: `OTP_PROVIDER_MODE=off` (WhatsApp-only codes). It is set in `render.production.yaml`. Check there is no GitHub or host secret that overrides it. The startup guard (`src/common/process/no-pretend-otp.ts`) refuses `LABOURA_SETUP=live` with mock or unset.

## 4. How to work in the repo

- Local worktrees live under `/home/claude/wt-*` (one per branch). Throwaway Postgres 16 at `localhost:5432`, database `laboura_test`, user `postgres`, plus Redis on 6379. CI env vars are in `/tmp/ciexp.sh`. Run `npx prisma migrate deploy`. The `PricingPolicy` row may need `effectiveFrom` set to `2026-01-01` locally for some tests. (These local files may not exist in a new session. Rebuild them.)
- Create PRs with `gh api repos/AgastyaKancharla/Labouraos/pulls ...` (GraphQL is blocked). Squash merge: `gh api -X PUT repos/AgastyaKancharla/Labouraos/pulls/N/merge -f merge_method=squash`. Only on the owner's "ship".
- CI takes about 18 minutes. The **Codex review bot always "fails"** because its own usage limit is reached. Ignore it.
- `git worktree add` may fail for `origin/<branch>` refs because the fetch refspec tracks only `main`. Fetch explicitly: `git fetch origin "$b:refs/remotes/origin/$b"`.
- `npm install` of new packages was refused by the auto mode earlier. Use Node built-ins when possible.

## 5. State of the work (all numbers are PRs on GitHub)

### Merged to `main` (today and earlier)
- #319 manager erase scope fix; #320 owner keeps contact on WhatsApp and referral leads (assignment logic); #321 Redis connection test fix (`main` was red before); #322 OTP guard and WhatsApp-only codes; #323 month-end CA pack; #324 Quality tab v2 (16-question form, 9 critical fails, pass mark 80, recording notice).

### Open PRs, all with green or running checks, **none merged yet**
| PR | Branch | What | Status |
| --- | --- | --- | --- |
| #325 | `fix/no-auto-move` | Removes my own 2-hour auto-move rule. Owner-assigned items never move by themselves. After 2 working hours, one Team Lead alert plus a "waiting too long" marker | All checks green, mergeable. **Waiting for the owner's "merge it"** |
| #326 | `feat/in-call-strip` | Call agent phone bar: quick-action buttons (+ Job seeker, + Business, + Vacancy, + Partner, Find, Note/outcome, Book interview, Back to call), no page reload during a call, leave-page warning, "Call ended · Save outcome". Web only | Built, tests passing locally (982), CI running. **Needs a real click-through** (section 7) |
| #327 | `feat/quality-filters-manager-tab` | Default-deny phone masking and money stripping for unknown roles (with an all-roles test), Team Lead call filters (dead, short, medium, long, unanswered, audited), random pick removed, per-role audit targets in `QUALITY_TARGETS`, first auditor owns an audit, "Audited" badge, Manager Quality tab (`/manager/quality`, `MG-Quality`) | CI running. One web test (`CommandCenter.test`) flaked once. The full web suite was not re-run after the last edits. **Not changed yet by the latest owner decisions (several audits per call)**; see section 6 |
| #314, #313, #295, #197, #153 | various | Older customer-app and field PRs from earlier sessions | Not reviewed today |

### Features built today and what they do
- **Assignment:** the owner of a contact (assigned staff, else the registering staff; for a business the account agent, else the lead's creator) keeps WhatsApp conversations and partner leads even when off shift. Fair share only if the owner left, is deactivated or locked, or is on a full leave day. If nobody is on shift and nobody owns it, the active call agent with the fewest open items gets it (`fair_share_off_shift`).
- **Dial pad (field agents):** field agents call from their own phone's dial pad, with no TeleCMI seat.
- **Quality form v2:** 16 questions in 5 groups (Yes / Partly / No / Not needed), 9 critical fails, pass mark 80. A missing recording notice on an outgoing call is an automatic fail. Outgoing calls show "Say first: This call is recorded for quality and service." Incoming recording copying stays OFF.

## 6. Decisions made today (do not re-ask)

**Quality and audits**
- **Three audit kinds, same form:** Team Lead 2 per agent per **week**; Quality Auditor 3 per agent per **week**; Manager at least 1 per agent per **month** (a CEO audit counts). Each person edits **only his own** audits.
- A call may be audited by more than one person. Every call list shows an **"Audited" badge** (who, type, date) and an Audited / Not audited filter. Audited calls are **not blocked**. **No Manager bell** when scores differ. Manager and CEO get a quiet "By audit type" side-by-side view.
- **Database:** `CallQualityScore.callRecordId` is currently `@unique`. It will become `@@unique([callRecordId, scoredByStaffId])` plus an index. **Owner approved this** (he said "you take the call"). It is PR 1 of the feedback plan, **after launch**. PR #327 still has the old "first auditor owns" rule. It must be reconciled by PR 1.
- **Quality Auditor:** one per Manager, sees only that manager's team, picks calls himself (no system random pick). The **CEO creates the account himself**. Console and role are **not built yet**. A separate console plus tabs for Team Lead and Manager, as the owner asked.
- **The agent sees the score and the auditor's comments** on his own audited calls (new "My quality" tab in the call agent console; Team Leads get the same tab for their own audits). No email: bell, Home card, My quality screen, own recording.
- **Chat on every audit** (agent, Team Lead, auditors of that call, Manager, CEO). 500 characters, no phone numbers, no edit or delete, bell without text, unread counts. **Open 7 days**, then read-only (a setting).
- **Disagree:** the agent may flag **any** audit within **48 hours** of first seeing it (a setting). The Team Lead and the auditor discuss in the audit's thread. The auditor keeps or changes the score with a reason. The first score stays in history. A Team Lead's own audit is decided by the Manager's Quality Auditor (the Manager if none). Team Lead may send it to the Manager within 2 working days. "I have read this" is required only for critical fails. Audits kept while employed + 1 year (lawyer to confirm).
- The agent screens and review flow may be **built now on branches**. Nothing merges before launch and his "ship".

**HR**
- The owner wants a **complete HR console, built end to end**, after Quality is complete. Plan is written (`docs/plans/hr-complete-console-plan-2026-12-09.md`, about 30 small PRs in 6 waves). No HR code before Monday. First deadline: **1 Jan 2027** (PF/ESI/PT/LWF deductions in payroll, CA first). First fix: default-deny masking (already in #327).

**TeleCMI (calling)**
- Proposal: ₹1,530 per user per month x 5 x 6 months = ₹45,900 + GST = ₹54,162. Pooja (TeleCMI) said ₹1,360 per seat applies only if 10 users are added within a month. My reply drafted: lock ₹1,360 for all 10 seats (first 5 paid 10 Dec, next 5 by 10 Jan, same end date) and a revised written proposal. **Awaiting her reply.** Trial ends 11 Dec, pay by 10 Dec.
- Seat plan: 5 call agents + Team Lead + Manager + CEO (browser phone) + 3 more agents. Field agents are excluded. 5 channels = 5 simultaneous calls; a hold queue needs an extra channel.
- Ring-next-agent with a missed-call footprint and a hold queue when all are busy, and the landline auto-connecting to a free agent: **not built**. Needs TeleCMI setup first. **The owner gives the landline details tomorrow** (number, operator, circle, prepaid or postpaid, registered name).
- Virtual number on file in the notes: +91 7948567016 (correct it if wrong).

## 7. What is next (in order)

1. **Tonight (about 10 PM IST) the owner sits with the session.** Plan: type the test login himself; run the real click-through of #326 on the test site as a call agent (add a job seeker mid-call, go back, check audio keeps playing, end call and save outcome, incoming call while a form is half filled, deploy during a call).
2. Wait for CI on #326 and #327; fix real failures (not Codex). Re-run the full web suite for #327.
3. Merge #325 (and #326 and #327 once tested) **only when the owner says so**.
4. **Release 1 Thursday afternoon, freeze Thursday 23:00.**
5. After launch, build in order (on branches now; merge after "ship"): feedback plan PRs 1–4, then 5–8, 3b chat; Quality Auditor role and `/quality` console (one per Manager); targets as Settings; then the HR plan waves (payroll deductions first); then the number prefill, one-tab guard, call linking and After-call-work hold from the in-call plan.
6. TeleCMI: pay by 10 Dec, 2 extra channels price, sticky-agent API, transfer-to-browser, landline.
7. Team Lead screen should show the "waiting too long" marker (small follow-up to #325).
8. Update the customer-app production gaps doc for India hosting; check AWS Lightsail status or Render fallback.

## 8. Waiting on the owner or outside people

- "Merge it" for #325 and the later PRs. Meta WhatsApp template approval (he is checking). Pooja's revised proposal. Landline details (tomorrow). CA answers (credit notes for business refunds, SAC code, GST before registration, IGST, ₹499 invoice, TDS tracker, partner PAN/UPI, late bank credits). AU Bank answer on UPI/notification API for matching ₹499. Lawyer: retention periods, recording notice text in the job seeker consent, Aadhaar rule for PF Form 11, minimum wage category, POSH. Real WhatsApp tests before Friday 18:00. Whether he has public open-source work (Claude for OSS). The meaning of his voice message "GST चाहिए" (not answered).
- Owner testing tasks: end-of-day per role, field app on a real Android phone including the dial pad, ₹499 matching.

## 9. Plans and reports (all in this repo under `docs/plans/`, and in the Claude project "Laboura" under `claude/...`)

- `quality-audit-plan-2026-12-09.md`, `quality-console-and-in-call-plan-2026-12-09.md`: the Quality console, filters, targets, in-call buttons.
- `audit-feedback-to-agents-plan-2026-12-09.md`: what the agent sees, chat, flag window, review flow, PR list (PR 1, 2, 3, 3b, 4, 5, 6, 6b, 7, 8, 9).
- `hr-module-plan-2026-12-09.md` and `hr-complete-console-plan-2026-12-09.md`: HR role, joining documents per role, screens, who sees what, timers, 26 more questions, build waves.
- `audit-company-gaps-2026-12-09.md`: whole-company gap audit (OTP WhatsApp-only risk, a Team Lead needed from day one, `TELECMI_AGENTS` server setting, ₹499 manual matching, production setup not yet run).
- Older reports are in the Claude project (testing status, readiness, legal drafts, WhatsApp templates, store paperwork).

## 10. Known risks to keep in mind

- Any new role must be denied by default. #327 fixes masking and money for unknown roles; check it merged before creating Quality Auditor or HR.
- PDFs in the CA pack print "Rs" instead of ₹; no credit notes are issued until the CA answers.
- The customer app strings now say codes come on WhatsApp (6 languages); the Indian-language translations need a native check.
- If both the customer OTP via WhatsApp fails, customers cannot sign in: test with a real number before Friday.
- Staff have no WhatsApp number on file; the bell is the only staff notification channel.

---

## 11. Running log (newest last; keep adding to it, nothing may be missed)

**Wed 9 Dec, about 20:50 IST**
- PR #328 (this handover and the plans) was merged to `main` on the owner's word.
- Owner answers: agent screens (My quality, review flow, chat) are to be **built now on branches**, nothing merged before launch and his "ship". Chat on each audit stays open **7 days**. Click-through of #326 on the test site **tonight about 10 PM IST**: the owner types the test login himself; a phone is needed to ring (probably his). The owner said the next session will run on **another Claude account** because this one is near its limit.
- Owner wants: this handover doc kept up to date with everything, so nothing is missed. Add a line here for every decision, merge, PR and open question.
- PR #327 (Quality) report: security masking default-deny commit is separate; `QUALITY_TARGETS` constant (Team Lead 2/week, Manager 1/month, auditor 3/week stored but unused); first auditor owns an audit (to be replaced by one audit per person per call in feedback-plan PR 1); a Manager's critical fails go to the CEO; `service-scoped-routes.ts` not edited on purpose. One web test (`CommandCenter.test`) flaked once; re-run the full web suite.
- PR #326 (in-call strip) report: outgoing calls show no last-4 digits (no backend change); "Add details" for an unknown number; linking a call to a new record, number pre-fill, one-tab guard and After-call-work hold are still to do after the freeze.
- Planned builds on branches (not started yet): feedback-plan PRs 1, 2, 3, 3b, 4 (My quality + chat), then 5 to 8; Quality Auditor role and `/quality` console; HR waves. Start them in a fresh worktree based on the PR they depend on (#327 first).
- Open questions for the owner, one at a time: none pending right now except tonight's session time check.

**Wed 9 Dec, about 20:55 IST**
- Owner rule: docs-only handover updates are merged by Claude itself (PRs #328 and #329 were merged). App code PRs still need his "ship".
- The other Claude account becomes active at **23:30 IST tonight**. Until then this session continues. After 23:30 the new session takes over; it must start by reading this file.
- Owner asked for all open questions at once (see the list in the next entry).

**Wed 9 Dec, about 21:00 to 23:10 IST (log update 3)**
- Owner answers (20:54 IST): "Claude for open source" removed; he can create the Quality Auditor account himself; at the start he is CEO, Manager, HR, auditor and Team Lead himself and new people take over within a month; hiring may start 10 or 11 Dec; police verification: he will decide later; minimum education 12th pass (Team Lead too).
- Owner (21:13): no click-through of #326 needed from him tonight; once the production server is on he will set everything up himself. He asked for the planned items to be **built now** so they sit "built and tested", then the whole night is for testing.
- Supabase production project "Laboura Production" is in South Asia (Mumbai), Free plan, Nano, empty (no migrations, no backups). Owner was shown the Pro upgrade page ($25/month); he types the card himself. Upgrade before real data goes in.
- Final question documents sent: lawyer (62 questions), CA (31), owner (36). Project copies: `claude/legal/lawyer-final-questions-2026-12-09.md`, `claude/legal/ca-final-questions-2026-12-09.md`, `claude/testing/final-owner-questions-2026-12-09.md`.
- CI is green (no code merged, nothing shipped) on PRs #325, #326, #327 (earlier work) and the new stacks below. Codex bot failures are only its usage limit.
- **Agent audit feedback stack** (builder report): #333 (PR1: migration, unique rule `(callRecordId, scoredByStaffId)`, Audited badge data, settings keys; base = #327's branch) -> #334 (`/me/quality`) -> #335 (bells) -> #337 (audit chat API) -> #339 (web "My quality" tab, review page, chat, Home card). Plan PRs 5 to 9 NOT built. Known gaps: Team Lead gets no "My quality" tab; Laboura Field screen not built; several bell links land on the Quality tab or home (`quality?agent=`, `quality?audit=`); coaching To-do goes to Team Lead only. A data-only migration `20261224000100_audit_feedback_share_backfill` makes OLD reviews visible to agents when PR 4 ships: **owner decision needed**.
- **Quality Auditor** #336 (base = #327's branch): `quality_auditor` role (default-deny, one auditor per Manager, CEO creates it), `/quality` console (board, queue, history), target 3/agent/week, edits only own audits. Needs `/quality*` added to Cloudflare Access. Session length question open (whole IST day like CEO, as built).
- **HR wave 1** stack: #331 (statutory rate settings + CEO-only write; PF/ESI/PT/LWF all OFF by default) -> #332 (payroll deductions, applied only when switch on and rate set in force) -> #338 (`hr` role, `/hr` portal, counts only) -> #340 (StaffProfile and StaffDocument, encrypted PAN/address/emergency contact, audited reveal, Aadhaar refused). Rates in code are proposals; CA must confirm. UAN 12-digit-starting-with-1 rule is from memory: verify with CA/EPFO. Not built: document upload (needs file backup first), onboarding/exit checklists, letters, salary split, CA CSVs.
- Merge order when "ship" comes: #325, #326, #327, then #333-#339 in order, then #336, then #331, #332, #338, #340. Every PR after #327 is based on another branch; retarget bases as parents merge.
- Builder lessons: set `NODE_OPTIONS=--max-old-space-size=3072` for tsc/eslint/jest; run backend jest in chunks per directory; every new table needs RLS enabled in its migration; never `git add -A` where local Redis runs (tracked `dump.rdb` gets rewritten); do not run `prisma format`; new routes with `:param` need `SERVICE_SCOPED_ROUTES` entries; GitHub GraphQL is blocked, use `gh api`.
- Still waiting outside: TeleCMI (Pooja, payment by 10 Dec, 10-seat price), landline details, CA/lawyer answers, AU Bank API answer, Meta template approval.

**Wed 9 Dec, 23:25 IST (log update 4, hand-over to the new session)**
- Owner asked that everything done so far is in this file so the new session has all the details. Log updates 3 (above) and this one are the final entries from the old session.
- **START HERE (new session):** read sections 1 to 4, then the PR map and merge order in log update 3. Then ask the owner one question at a time. Do not merge app PRs until he says "ship" / "merge it" (docs-only PRs you may merge yourself).
- **Open decisions waiting for the owner:**
  1. #325 "merge it"? (green).
  2. Old audits become visible to agents when feedback PR #339 ships (migration `20261224000100_audit_feedback_share_backfill`): show old audits, or only audits from launch onward?
  3. Quality Auditor login lasts the whole IST day like the CEO (as built in #336): OK?
  4. Separate Team Lead login for the owner (he acts as Team Lead on day one, and the Team Lead reveals daily login codes)?
  5. TeleCMI: pay ₹54,162 by 10 Dec or wait for Pooja's 10-seat price; 2 extra channels; landline details; meaning of "GST chahiye".
  6. The 36 owner questions in `claude/testing/final-owner-questions-2026-12-09.md`; lawyer list (62) and CA list (31) are with him to send.
  7. Supabase Pro upgrade ($25/month) for the Mumbai production project: he types the card himself.
- **Test-server plan for tonight:** owner said once the production server is on he will set everything up himself. Nothing needs his click-through of #326 tonight. Real click-through of #326 and the new stacks is still to do on the test server before the 10 Dec 23:00 freeze.
- **Not built yet:** feedback plan PRs 5 to 9 (score-review flow, Team Lead/Manager buttons, Team Lead own "My quality", Laboura Field screen); HR waves 2 to 4; ring-next and hold queue (needs TeleCMI setup); "waiting too long" marker on the Team Lead screen; call linking, number prefill, one-tab guard, After-call-work hold for the in-call strip.
- **Worktrees on the old machine (may not exist later):** `wt-fb` (audit feedback stack), `wt-auditor`, `wt-hr`, `wt-handover`. Rebuild from branches `feat/audit-feedback-1`, `-2`, `-3`, `-3b`, `-4`, `feat/quality-auditor-console`, `feat/hr-wave-1a` to `1d`.
- **Merge hygiene to remember:** the parents of stacked PRs must merge first and children must be retargeted to `main`; `dump.rdb` is tracked in the repo (a local Redis rewrites it): check `git status` before committing; #327's masking spec may still carry the `any` lint error that #331 fixed (it passed CI there, so check when merging).

**Wed 9 Dec, 23:30 IST (log update 5, owner answers)**
- **#325 merged to `main`** on the owner's "yes" (squash).
- Quality Auditor login lasts the whole IST day like the CEO: **approved**.
- **Production starts empty.** Everything on the test server is test data and is NOT carried to production. The owner creates every account himself on production (CEO, Manager, HR, Team Lead, Quality Auditor, agents). So: old audits do not exist in production (the share-backfill migration is harmless there), and no separate Team Lead login is needed from us now; the owner creates it himself.
- All four open decisions from log update 4 are therefore closed, except TeleCMI payment/price, landline details, "GST chahiye", the Supabase Pro upgrade, and the 36/62/31 question lists.

**Wed 9 Dec, 23:48 IST (log update 6)**
- **#326 (in-call strip) and #327 (Quality filters, Manager tab, default-deny masking) were merged to `main`** at 18:17 UTC (23:47 IST), under the owner's GitHub account. They were NOT merged by this session. Presumably the owner (or the new session) did it. Check with the owner whether he said "ship" on purpose.
- Because #327 is merged, PRs #333 and #336 (based on #327's branch) must be retargeted to `main` (GitHub may have done it). Stacked children (#334, #335, #337, #339; #332, #338, #340) still point at their parents.
- Main now has #325, #326 and #327. The Quality Auditor, feedback and HR stacks are still unmerged.

**Wed 9 Dec, ~00:10 IST (log update 7, merges by the other session)**
- Merged to `main` after update 6, none by this session (merged under the owner's GitHub account by the new session): audit feedback #333, #334, #335, #337, #339 (the whole feedback stack up to "My quality" in the call agent console); HR #331 (1a), #332 (1b payroll deductions, switches OFF by default), #338 (1c `hr` role and empty `/hr` portal), #340 (1d staff profile, joining-file checklist, HR-People, HR-Person). Also #344 (handover update 6).
- **Still open:** #336 Quality Auditor role and `/quality` console. Its web tests fail after main moved: `quality-screens.test.tsx` (Q-Home board, Q-Queue badge and "not by me" filter, read-only view of another person's audit). Needs fixing before it can merge. Older PRs #314, #313, #295, #197, #153 are not reviewed.
- Rules still apply: statutory PF/ESI/PT/LWF stay OFF until the CA confirms the rates in `statutory-rules.ts`; every new table needs row level security; migrations additive only.
- The owner has not yet said whether he or the new session is shipping tonight (before the 10 Dec 23:00 freeze). This session asked twice and keeps its hands off app-code PRs.

**Thu 10 Dec, ~01:10 IST (log update 8, #336 and the rest merged)**
- Owner asked (10 Dec ~00:00): merge everything not merged, then give the full status list again. Done by this session under the owner's account. Main is at `7d4cc289` and its CI is green.
- **Merged:** #326, #327, #333, #334, #335, #337, #339, #336, #331, #332, #338, #340 (12 PRs; #326 to #335, #337 and #339 and the HR and feedback stacks are listed in updates 6 and 7). Stacks: parents as merge commits, leaves squashed, each child retargeted to `main`.
- **Conflicts fixed by hand:** #331 and #327 both added `default-deny-masking.unit.spec.ts` (kept main's superset). After #338 merged, #336 conflicted in 17 files because `hr` and `quality_auditor` were both added to the role lists; resolved as a union (`SIGNED_IN_STAFF_ROLES` = six operational roles + `hr` + `quality_auditor`; `ALL_STAFF_ROLES` stays the six).
- **Code changed on #336 to follow the several-audits-per-call rule from #333:** Q-Queue now shows one "Audited" badge per audit plus "Add my audit"; web quality tests and `quality-auditor.e2e.spec.ts` rewritten (he can read another person's audit, add his own beside it, never change theirs). 36 quality e2e tests pass against a local database.
- **Not click-tested:** nobody has signed in as the Quality Auditor, HR or used My quality yet. Cloudflare Access still needs `/quality*` and the HR routes.
- **Not touched:** old PRs #314, #313, #295, #197, #153. New PR **#346** (WhatsApp reminders, 15 idle minutes, app sign-ups get WhatsApp, `registration_stopped` wording changes so Meta needs a resubmission) was opened by the owner account at 00:13 IST and is NOT merged.
- Open for the owner: which host production runs on (Lightsail or Render; Fly is removed); whether #346 goes in before the Thursday 23:00 freeze.

**Thu 10 Dec, 21:45 IST (log update 9: AWS check and changes since update 8)**
- **AWS check (done in the owner's Chrome, read only, nothing changed):** two AWS sessions are signed in: "Laboura-Team Management Account" (4495-8957-5649) and "Fresh Deploy" (4986-5046-6873). In Fresh Deploy, **Lightsail Mumbai (ap-south-1) still shows "Region Asia Pacific (Mumbai) restricted: access to this Region has been restricted from the Console."** Account settings, Visible Regions lists only N. Virginia, Oregon and Sydney; Mumbai is not on the list. Lightsail itself works: Sydney (ap-southeast-2) opens and shows **no instances**. The user default region is Sydney. Nothing is deployed on AWS yet.
- To use Mumbai the owner (or someone with permission) must add Mumbai in Account settings, Visible Regions (an account setting change, not made by this session). Not checked: the Management account's own settings, billing, or any support case. Hosting choice is still open (Lightsail Mumbai, Render fallback; Fly was removed in #349).
- **Merged to `main` since update 8 (28 commits, none by this session):** #349 remove Fly.io; #350 CEO adds, replaces and removes TeleCMI agents; #351 bank statement CSV upload for Finance; #352 three-way review of an audit; #353 to #357 audit feedback parts 6 to 9 (review screens, by audit type, summaries, My quality for Team Leads, Field My call reviews); #358 small gaps (waiting-too-long marker, joining date change, no-bypass refund, first-hire invoice, Field eas.json); #359 complaints module; #360 call playbook (scripts, FAQ, never-say list, quiz); #361 After-call work held up to 10 minutes; #362 one console tab owns the phone; #363 link a call to an unknown number; #364 nightly copy of uploaded files to a second Supabase project; #365 HR document upload; #366 onboarding and exit checklists; #367 hiring pipeline; #368 discipline, grievances and restricted POSH log; #369 HR reports and retention job; #370 probation, reviews, improvement plans, scorecard; #371 HR create login with CEO pay approval; #372 training and certification; #373 letters engine and policy sign-off; #374 exits and full and final settlement.
- **WARNING:** after these merges `main` did **not build** (append-style conflicts left unclosed schema models, duplicate fields on `Staff` and `AttendanceDay`, duplicate i18n keys). **PR #375 "Repair main after merging the HR and audit PRs" is OPEN and must be merged (with green CI) before any release.** Do not deploy `main` until then.
- Still open and not merged: #346 (WhatsApp reminders; Meta template resubmission needed), #314, #313, #295, #197, #153 (old customer-app and field PRs, not reviewed).
- Earlier "not built" items now built: audit feedback PRs 5 to 9, HR waves 2 to 4 and 5 to 6, waiting-too-long marker, one-tab guard, call linking, After-call-work hold. Still not built: ring-next and hold queue (TeleCMI setup), number prefill (check #363).
- **AWS Mumbai unblocked (Thu 10 Dec, ~22:05 IST, done by this session at the owner's "then update it"):** in the "Fresh Deploy" account (4986-5046-6873) I added **Mumbai (ap-south-1)** to Account settings, Visible Regions (now N. Virginia, Oregon, Sydney, Mumbai). Lightsail Mumbai now opens and shows **no instances**. Only this one setting changed. The Management account (4495-8957-5649) was not touched or checked. Nothing is deployed on AWS yet; next step is the hosting decision and creating the instance (the owner types any card or password himself).
- **Production server created (Thu 10 Dec, ~22:20 IST, by this session on the owner's explicit "Create instance"; he had added the card and has a $100 AWS credit):** Lightsail instance **`laboura-production`**, Fresh Deploy account (4986-5046-6873), **Mumbai zone A (ap-south-1a)**, Ubuntu 24.04 LTS, General purpose dual-stack, **4 GB RAM, 2 vCPUs, 80 GB SSD, $24/month**, automatic snapshots OFF. **Static IP `StaticIp-1` = `13.206.173.131`** attached (not a secret). The instance's original temporary IP `43.205.230.120` is no longer used. Firewall currently allows only HTTP 80 and SSH 22; **HTTPS 443 is not open yet** (needs the owner's OK, then add the rule). Nothing is installed on the server yet.
- **Next steps for production (from `claude/readiness/two-track-test-and-production-plan-2026-12-08.md`):** (1) open port 443; (2) after #375 fixes `main`, write the Lightsail files (Docker: web + worker + Redis with `noeviction` and a disk, automatic HTTPS, manual "Deploy to production" workflow keeping the last 3 versions); (3) Hostinger A records `app.laboura.in` and `field.laboura.in` to `13.206.173.131`; (4) production database workflow and secrets (owner types secret values himself; no `CUSTOMER_OTP_TEST_MODE`, `TEST_SAFE_RECIPIENTS` or mock human check); (5) decide automatic snapshots (backup before each release).

**Thu 10 Dec, 22:35 IST (log update 10: #375 merged, AWS plan, tonight's decisions; the session is at 97% of its weekly limit, so this log is what the next session works from)**
- **#375 merged to `main`** (squash, sha `3596c41`) at the owner's explicit "yes merge it". Its checks (test, Customer app) were green first. `main` builds again. #376 (this handover) was merged with main in; its earlier red checks were only the broken `main`.
- **Owner told this session another Claude session is working on the software and the customer app at the same time.** Check `git log origin/main` before touching anything, and do not duplicate its work.
- **Opus plan written:** `docs/plans/lightsail-plan-2026-12-10.md` (also in the project: `claude/readiness/lightsail-plan-2026-12-10.md`). Contents: Lightsail design (Caddy automatic HTTPS, web, worker, Redis `noeviction` + disk), image built on GitHub and pushed to GHCR, deploy by a manual GitHub Actions button `.github/workflows/deploy-lightsail.yml` (waits for approval in environment `productionnew`, SSH to the server, runs `deploy/lightsail/deploy.sh`, keeps last 3 images), three settings layers (non-secret files `settings.test.env` / `settings.live.env` in git, keys generated on the server, secrets from ONE GitHub secret `LIGHTSAIL_SECRETS_ENV`, one `NAME=value` per line, typed by the owner), `TRUST_PROXY_HOPS=1` behind Caddy (2 once Cloudflare is in front), lock that stops going back to test mode after the first live deploy, 2 GB swap, unattended upgrades, log rotation.
- **Facts the plan found in code:** the app cannot run without Postgres and without Supabase Storage (`src/common/storage/durable-storage.ts` refuses production unless all four storage modes are `supabase` and both Supabase keys are set; there is no disk fallback). The customer app has no Google sign-in screen (`customer/app.config.js`: "mobile number only"); sign-in tonight is mobile number + on-screen code. The customer production build is the EAS profile `production-apk` pointing at `https://app.laboura.in` (`customer/eas.json`); Expo Go and OTA updates are not suitable. `CLOUDFLARE_ACCESS_ENFORCED` is forced on only by `render.production.yaml` and its spec; it guards only staff web pages (`site-routing.middleware.ts`); with `true` and no Cloudflare every staff page returns 403. Plan: go live Monday without Cloudflare Access and move laboura.in DNS from Hostinger to Cloudflare in week 2.
- **Why test mode tonight:** Meta WhatsApp templates are still in review, so live mode cannot sign anyone in (only the one fixed store-review number). Tonight's settings: `LABOURA_SETUP=test`, `CUSTOMER_OTP_TEST_MODE=on`, every vendor `mock`, `HUMAN_CHECK_PROVIDER_MODE=mock`, `CARD_PAYMENTS_ENABLED=false`, no `TEST_SAFE_RECIPIENTS`, no `UIDAI_CERT_FINGERPRINTS`, UPI details empty (so nobody can pay real money into the bank account). Risk accepted for one night: anyone who finds `app.laboura.in` can sign in as any number. Whether test mode is allowed to point at the production Supabase database was being checked by the builder (see below). Do not weaken a startup guard to make it work.
- **Owner decisions this evening (do not re-ask):** (1) The production database is the existing Supabase project "Laboura Production" (Mumbai, ref `fztqamrrfxxmvmzojycn`, free plan, empty) for BOTH database and storage tonight; he buys Supabase Pro tomorrow morning (Fri 11 Dec), he types the card himself. Free-plan limits: 500 MB database, 1 GB files, pauses after about 7 days idle, no backups. (2) Nothing from the test server (Render, `app.laboura.com`, its data and accounts) is ever copied to production, and nothing on the test server is deleted. Production gets only the software. (3) Test accounts created tonight on the production database must be wiped before Monday, only while no real data exists (e.g. `scripts/clear-test-data.sh` or equivalent; check it first). (4) A throwaway local Postgres on the server was my first idea and he preferred Supabase ("why do double things"); the local Postgres profile, if kept, stays off. (5) Monday staff go-live stays on the same server, switched to `LABOURA_SETUP=live` with Supabase Pro.
- **Builder agent (Sonnet) running, may stop if the weekly limit is reached:** task is to add ONLY new files `deploy/lightsail/*` (docker-compose, Caddyfile for `app.laboura.in` and `field.laboura.in`, `deploy.sh`, `bootstrap.sh`, `settings.test.env`, `settings.live.env`), `.github/workflows/deploy-lightsail.yml` and `docs/LIGHTSAIL_DEPLOY.md` on branch `infra/lightsail-deploy` from `origin/main`, then open a PR "Add AWS Lightsail deploy files (infra only)". It must not merge or deploy. **If that PR does not exist, the next session redoes it from the plan; check `git ls-remote origin infra/lightsail-deploy` and the PR list.** After it is open: the owner merges it only with his "ship" (the freeze was 23:00 IST on 10 Dec; infra-only files are the planned exception). Merging to `main` also redeploys the Render test server (harmless).
- **Still needs the owner (he does these himself, one at a time):** OK to open port 443 on the Lightsail firewall (asked, no answer yet; nothing is installed there so it is safe); decide daily Lightsail snapshots (recommended yes); type the GitHub secrets (`LIGHTSAIL_SECRETS_ENV`, the SSH private key secret), including the Supabase connection strings and keys; add Hostinger A records `app.laboura.in` and `field.laboura.in` to `13.206.173.131`; confirm GitHub environment `productionnew` and its reviewer (not checkable from here); build the customer app with EAS `production-apk` and install it (uninstall any older test APK first); buy Supabase Pro; also his older list (TeleCMI, landline, #346, 36/62/31 questions, lawyer/CA).
- **Not known and not checked:** whether `productionnew` has required reviewers or `PRODUCTION_DIRECT_URL` is set; which SSH key pair the Lightsail instance was created with; whether `app`/`field` records already exist at Hostinger; whether the backup Supabase project exists (#364 copies files nightly to it).
- **Rules that held all evening:** the owner types every password, code and card himself; this session never saw a secret; no change on AWS other than the earlier Mumbai Visible Regions setting and creating instance `laboura-production` with static IP `13.206.173.131` (firewall: only 22 and 80 open); no force push; app-code PRs merge only on "ship"/"merge it", docs-only handover PRs I may merge myself.

**Thu 10 Dec, ~22:55 IST (log update 11: Lightsail PR #377 opened)**
- **PR #377 "Add AWS Lightsail deploy files (infra only)" is OPEN, not merged, nothing deployed.** Branch `infra/lightsail-deploy` (one commit on `main` at `3596c41`, 9 new files, no app code touched): `.github/workflows/deploy-lightsail.yml`, `docs/LIGHTSAIL_DEPLOY.md`, `deploy/lightsail/{docker-compose.yml,Caddyfile,settings.test.env,settings.live.env,bootstrap.sh,deploy.sh,check.sh}`. Merge only on the owner's "ship". Its CI has not been reviewed yet.
- **Guard check (done by the builder):** nothing in code blocks test mode (`LABOURA_SETUP=test`, `CUSTOMER_OTP_TEST_MODE=on`, all vendors mock) from pointing at the production Supabase project; no guard was weakened. Only `docs/PRODUCTION_SETUP.md` (line 72 and checklist line 612) says no test data in production, so deploy.sh refuses the first LIVE deploy while any `CustomerAccount`, `JobSeeker`, `Business` or `Payment` row exists, and writes `state/LIVE` at the first live deploy so test mode can never come back. Wipe steps are in section 8 of `docs/LIGHTSAIL_DEPLOY.md` (empty the four buckets, then a `drop schema public cascade` block; migrations rebuild it). Test selfies/ID photos land in the real four buckets tonight; free Supabase has no daily backups.
- **Plan changes:** no local Postgres container at all (Supabase only; no fallback DB if his URLs fail); build and deploy are one job (one approval click); containers run `node dist/main` / `node dist/worker`; deploy.sh checks that DB addresses and the Supabase URL belong to project `fztqamrrfxxmvmzojycn` and are pooler addresses; going live needs `GO LIVE` typed; `CLOUDFLARE_ACCESS_ENFORCED=false` also in `settings.live.env` (deliberately different from `render.production.yaml`; deploy.sh warns); UIDAI fingerprints are committed in `settings.live.env` (same line as `PRODUCTION_SETUP.md`; owner still checks them against UIDAI's page on Monday).
- **What the owner must do tonight (one at a time):** (1) Supabase "Laboura Production": create 4 private buckets `candidate-photos`, `business-photos`, `agreements`, `recordings`; copy Project URL, service_role key, the Transaction pooler address (port 6543 + `?pgbouncer=true&connection_limit=5&sslmode=require`) and Session pooler (5432 + `?sslmode=require`); database password letters and numbers only. (2) Lightsail: add HTTPS 443 rule (asked, no answer yet); static IP `StaticIp-1` is already attached (confirmed earlier); turn on automatic snapshots. (3) Hostinger: A records `app` and `field` to `13.206.173.131`. (4) GitHub environment `productionnew`: check Required reviewers includes him; secrets `LIGHTSAIL_SSH_KEY` (default key for Mumbai) and `LIGHTSAIL_SECRETS_ENV` (tonight 4 lines `DATABASE_URL=`, `DIRECT_URL=`, `SUPABASE_URL=`, `SUPABASE_SERVICE_ROLE_KEY=`; optional `STAFF_BOOTSTRAP_SECRET=` 32+ letters/numbers for staff login). (5) After #377 is merged: Actions, "Deploy to Lightsail", Run workflow, ref `main`, setup `test`, then Review deployments and Approve. (6) After the first run add repo variable `LIGHTSAIL_KNOWN_HOSTS` (value is in the run Summary).
- **Not verified:** nothing was run on a real server (Docker install, Let's Encrypt, GHCR login, SSH from the runner, Caddy `X-Forwarded-For` with `TRUST_PROXY_HOPS=1`; check `/health/proxy-check` once). `productionnew` may not exist yet. The click paths in the guide are from memory of the Supabase and Lightsail dashboards. The repo is public, so never print logs or secrets.
- **Also open:** customer app build (EAS `production-apk`, points at `https://app.laboura.in`) is still to be run by the owner; #376 (this handover) merges when its checks pass.
