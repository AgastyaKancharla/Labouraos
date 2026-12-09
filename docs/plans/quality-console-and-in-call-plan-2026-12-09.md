# Laboura — Quality console + in-call quick actions (plan)

Date: Wed 9 Dec 2026. Planning only: nothing was changed, committed or pushed.
Code read: `main` at `c539b43`. That includes the Quality tab (#324), owner-keeps-contact (#320) and the CA pack (#323).
For: Agastya. Short lines, phone-readable.

Code freeze: **Thursday 10 Dec, 23:00.** Launch: Monday 14 Dec.

Sizes: **S** = up to half a day of agent work. **M** = about one day. **L** = two days or more.

---

## 0. Summary (read this first)

1. **The call does NOT drop when an agent changes tab today.** The browser phone is mounted once, in the page frame around every screen. Moving between Home, Register, Vacancy and the rest keeps the call. Three things still drop it:
   - reloading the page;
   - the automatic "new version" reload;
   - opening the console in a second browser tab.
2. **Part 2 is the most useful thing to build before the freeze.** It adds quick buttons on the phone bar ("+ Job seeker", "+ Business", "+ Vacancy", "+ Partner", "Find", "Back to call"). They open the existing screens, so the forms are not rebuilt. It also stops the automatic reload during a call and adds a "Call ended, save the outcome" reminder. Mostly web-only. Size M.
3. **Bug found:** the "unknown caller" and "dial a new number" screens pass the caller's number to the registration forms in hidden form, but the forms never use it. Agents must ask for the number and type it, as today. The OTP check still proves the number. A proper fix comes after the freeze.
4. **Part 1, Quality.** Your update applies: no random pick. Team Leads, Managers and auditors choose calls from a filtered list.
   - New filters: dead / short / medium / long, unanswered, answered, in/out, outcome, audited / not audited, dates.
   - A monthly target for each auditor, shown as "done vs target".
5. **Before the freeze (Part 1):**
   - Team Lead tab: random pick removed, new filters, monthly target. Size S.
   - Manager Quality tab for spot checks across his tree. Size M. Only if Part 2 is done first.
6. **After the freeze, week 1:** the new **Quality Auditor role**, one per Manager, with its own `/quality` console. A new role touches about 20 files, plus security tests.
   - **Safety finding:** today an unknown role would receive **full phone numbers and money figures**. The masking code only masks roles it knows. This must be fixed in the same change.
7. **Rule proposal: nobody audits his own calls.**
   - A Team Lead audits his agents.
   - A Manager audits anyone in his tree except himself.
   - The auditor audits the agents and Team Leads under his Manager.
   - Only the CEO audits a Manager's calls.
   - Each call has one audit. Only the person who wrote it may change it, with a reason.
8. 8 questions for you are in section 6. The most urgent: target numbers per month, and whether the Manager creates the auditor's account.

---

## 1. What exists today (facts from the code)

### 1.1 Quality (merged in #324)

| Part | File | What it does |
| --- | --- | --- |
| Form v2 | `src/modules/screens-team-lead/quality.ts` | 16 questions, 100 points, 9 critical fails (X1–X9). Answers: Yes / Partly / No / Not needed. Pass mark 80. `QUALITY_WEEKLY_TARGET = 3`. |
| Service | `src/modules/screens-team-lead/team-lead-quality.service.ts` (461 lines) | `board` (per-agent counts + "picked for you today": 3 random-ish recorded calls), `agentCalls` (filters: direction, answered, outcome, length `under30/30to180/180to600/over600`, type, audited, recording, page 50), `callDetail`, `saveAudit` (own call 403, other team 404, critical fail = `call_flagged` to the Manager, audit-logged with before/after) |
| Routes | `team-lead.controller.ts:181-212` | `GET /team-lead/quality`, `GET …/agents/:staffId/calls`, `GET …/calls/:callId`, `POST …/calls/:callId/audit`; old `/score` returns 410. All `@RequireRoles('team_lead')` |
| Screen | `web/src/screens/team-lead/T-Quality/index.tsx` (477 lines) | Board, agent list, call list, audit panel. The recording link is asked for only when ▶ is pressed. API paths are hard-coded to `/team-lead/quality…` |
| Badge | `web/src/portals/badges.ts:29` | Sidebar badge = `summary.toListen` (the random picks) |
| Listening | `call.service.ts:1067 canListen`, `call-access.guard.ts`, route `GET /calls/:id/recording` (`call.controller.ts:57`, roles call_agent, team_lead, manager, ceo) | CEO any; Manager own tree; Team Lead own team, never own calls; call agent own call only if audited. Every link = audit row `call.recording.listened` |
| Table | `CallQualityScore` (`schema.prisma:3128`) | One row per call (`callRecordId @unique`), `scoredByStaffId` (indexed), score, answers, criticalFails… |

**Weak spot for targets:** `saveAudit` is an upsert that sets `scoredByStaffId = actor` on every edit. If someone else edits an audit, the first person's target count silently drops. This must change before more people audit.

**What "length" means:** `CallRecord.durationSec` comes from TeleCMI's `answeredsec` (`telecmi.ts:318`). That is talk time after the person picked up. TeleCMI gives no silence detection. So a "dead call" can only be defined as **answered but very short**. Real "silence on the line" needs speech analysis (later, paid, ask first).

**Recordings:** outgoing calls only. Incoming calls are not copied yet (decision D1 open). Field agents' dial-pad calls are never recorded.

### 1.2 Scope helpers to reuse

- `managerTreeIds(prisma, managerId)` (`src/common/rbac/manager-scope.ts:16`): the Manager plus everyone under him, including deactivated people.
- `managerRecordWheres` (same file): filters for customer records. Not needed for calls; calls are scoped by `CallRecord.staffId`.
- `OwnTeam` (`src/common/rbac/own-team.ts`): a Team Lead's agents. Already used by `TeamLeadScreensService.members`.
- `ReportingScopeService.peopleUnder` (`src/modules/staff/reporting-scope.service.ts:68`).
- `Staff.reportsToId` (an agent points at his Team Lead, a Team Lead at his Manager) and `Staff.role`, a **text column**. A new role needs no database enum migration.

### 1.3 Browser phone (Part 2)

| Part | File | Fact |
| --- | --- | --- |
| Mount | `web/src/components/AppShell.tsx:459-466` wraps the whole portal body in `<BrowserPhone>` for call-agent, team-lead, manager and ceo | Rendered by `PortalLayout` (`web/src/screens/shared/PortalLayout.tsx`). That is the parent route of every screen (`App.tsx:76-100`, `<Outlet/>`). **Changing screens inside a portal does not unmount the phone, so the call survives.** |
| Engine | `web/src/phone/PhoneProvider.tsx` | TeleCMI `piopiyjs`. Logs in once (`GET /telephony/browser-phone`). Holds state off / connecting / ready / ringing / live, plus mute, hold, keypad and transfer. On unmount it calls `phone.logout()`, which ends the call. |
| Small bar | `web/src/phone/BrowserPhone.tsx` `PhoneBar` | Fixed bottom-left on every page. Shows the status, the timer, Mute and Hang up. **No quick actions today.** |
| Call tab | `web/src/screens/call-agent/CA19-Call/index.tsx` | Dial pad, `LiveCallPanel` (`web/src/phone/LiveCallPanel.tsx`), recent calls, person search, "last call: open" link to CA05 |
| Redirect | `web/src/phone/CallTabRedirect.tsx` | A call this tab places jumps to the Call tab. Incoming calls do not. |
| Incoming | `web/src/screens/call-agent/_lib/IncomingCallWatcher.tsx` | Live event `incoming_call` gives `callbackTaskId`, name, code and masked phone. Shows a pop-up on any screen, with "Open" going to CA17 / CA17b `?task=<id>` |
| Call record | Outgoing: `CALL_CREATED_EVENT` gives `callRecordId` (`PhoneProvider.tsx:117`). Incoming: the call record is made **after** the call ends, from TeleCMI's report (`call.service.ts:321 recordTeleCmiInbound`), and the caller is matched by number at that moment | During an incoming call the browser knows only the `callbackTaskId`. `CallbackTask` stores the phone, on the server only. |
| After-call work | `attendance.service.ts:811-883`, `AFTER_CALL_NOTES_MS = 2 min` | After a call the status is After-call work for 2 minutes, then back to Active. Saving the outcome ends it at once (`endAfterCallNotes`). |
| Drafts | `web/src/screens/call-agent/_registration/useDraft.ts` | Registration and vacancy forms save a draft in the browser every 400 ms, so leaving a form half-filled and coming back keeps it. The OTP is never kept. |

**Screens that create things (all full pages):**

| Action | Screen | Path | Notes |
| --- | --- | --- | --- |
| Onboard job seeker | CA08-Register (536 lines) | `/call-agent/register/job-seeker` | Agent types the mobile, OTP read aloud |
| Business lead | CA13-BusinessLead (410) | `/call-agent/register/business` | Mobile typed + OTP |
| Vacancy | CA09-AddVacancy (634) | `/call-agent/vacancies/new?business=<BZ code>` | Already accepts a business code |
| Referral partner | CA15-RegisterReferral (232) | `/call-agent/register/referral` | |
| Search | CA16-Search | `/call-agent/search` | |
| Call outcome + note | CA05-OnCall | `/call-agent/calls/:callRecordId` | Outgoing calls with a record |
| Book interview | CA06-BookInterview | `…/interviews/book?person=<JS code>&call=<id>` | |
| Incoming card | CA17 / CA17b | `…/incoming?task=<id>` | |

**Dead wiring found (bug):**
- `CA17b-UnknownCaller` sends `?incomingCall=<task id>` to the three registration screens. The comment says the server then fills the number. No screen or route reads it (grep: zero uses).
- The Call tab and WhatsApp put a `prefillRef` (the number, encrypted, 30 minutes, bound to the agent: `lead-call.service.ts:36`) into the form draft. No form sends it, and `resolveRegistrationPrefill` is never called.
- Result: agents type the number they heard. The OTP still proves it, so this is safe, but slower than intended.

**Three ways a live call drops today:**
1. Page reload (F5), or the browser closing.
2. **Automatic reload after a new version goes live** (`web/src/lib/staleBuild.ts`). If a deploy happens during the shift and the agent opens a screen not loaded yet, the page reloads. That ends the call.
3. **A second console tab.** It logs in to TeleCMI again with the same person's phone login. The provider may move the phone to the new tab. Not tested; treat it as a risk.

---

## 2. PART 1 — Quality, corporate style

### 2.1 Who audits whom (proposal, server-enforced)

| Auditor ↓ / call made by → | Call or field agent | Team Lead | Manager | Own call |
| --- | --- | --- | --- | --- |
| Team Lead | Own team only | No | No | **No (403)** |
| Quality Auditor | Agents under **his** Manager | Team Leads under **his** Manager | No | (makes no calls) |
| Manager | Anyone in his tree | Anyone in his tree | No | **No (403)** |
| CEO | Anyone | Anyone | Yes | — |

Rules:
- Out of scope → **404** (do not reveal the call exists). Own call → **403** with a plain message.
- **One audit per call.** Whoever audits first owns it. Only he may change it (reason required, before/after in the audit log). Others see it read-only with "Audited by …". This protects target counts and avoids two scores on one call. A disagreement goes to the Manager later (disputes or calibration, month 1).
- Phone interviews (3-way) and calls without a recording can be seen in the list but cannot be audited. This is already in the code.
- The auditor's scope is worked out **live** from the reporting line, never stored (like the business-check route). If an agent moves teams, or the auditor moves to another Manager, the scope follows at once.
- **The Quality Auditor belongs to one Manager** (owner, 9 Dec): `auditor.reportsToId` = an active Manager.
  - Scope = `managerTreeIds(manager)`, minus the Manager, minus the auditor himself, roles call_agent / field_agent / team_lead only.
  - Two Managers means two auditors, each seeing only his own Manager's people.
- **One auditor per Manager:** creating or moving a second active auditor under the same Manager is refused (409 "This Manager already has a quality auditor"). Q2 asks if you want this hard limit.
- The Manager keeps spot checks across his whole tree. He can audit any call in his tree, including Team Leads' calls, that nobody has audited yet.

### 2.2 Choosing calls: no random pick (owner update)

- Remove "Picked for you today" from the board (`board()` lines 133-150, plus the screen block at `T-Quality/index.tsx:198`).
- The sidebar badge becomes **"audits left this month"** (target minus done, never below 0) instead of `toListen`.
- Everyone chooses from the per-agent call list, with these filters:

| Filter | Values | How (server) |
| --- | --- | --- |
| Dates | This week · This month (new default) · Last month · Pick dates (max 93 days, as today) | `createdAt` range, IST days |
| Answered | All · Answered · Unanswered | `answered` |
| **Length (answered calls)** — proposal | **Dead**: answered, under 10 s (or no length) · **Short**: 10 s–1 min · **Medium**: 1–5 min · **Long**: over 5 min · (Very long: over 15 min, optional) | `durationSec` (talk time). Old keys `under30…over600` still accepted so nothing breaks |
| Direction | All · In · Out | `direction` |
| Outcome | The 11 outcomes | `agentOutcome` |
| Audit | All · Audited · Not audited · Critical fail | `CallQualityScore` |
| Recording | Has recording · None | as today |
| Call type | Job seeker · Business · Partner | as today |

- Why 10 s for "dead": a real conversation (greeting, name, "Laboura", the recording notice) takes longer than 10 s. Under 10 s is usually a drop, silence or an instant hang-up. Q4 asks you to confirm the thresholds.
- The agent row on the board also gets the counts: dead, short, medium, long, unanswered.

### 2.3 Monthly targets (audits done vs target)

Proposal: targets are **per month**, counted from `CallQualityScore.scoredByStaffId` and the audit's date (IST month).

| Who | Target (proposal, Q1) | Shown where |
| --- | --- | --- |
| Team Lead | **N audits per agent per month** (you said 2, 3 or 5; default 3) × agents in his team | T-Quality tiles "Audited this month: 9 of 15" + per-agent "2/3" |
| Quality Auditor | **A per agent per month** (default 3) × agents and Team Leads under his Manager | His home: done / target / left, progress by week |
| Manager | **M spot checks per month** (default 10), not per agent | MG-Quality tile |
| CEO | none; sees everyone's done vs target | C-Quality |

- **Where the numbers live:** 3 new nullable whole-number columns on `PricingPolicy` (the Settings table): `qualityTlAuditsPerAgentMonth`, `qualityAuditorAuditsPerAgentMonth`, `qualityManagerSpotChecksMonth`.
  - Defaults come from code until the CEO's Settings screen exists.
  - Before the freeze: constants in `quality.ts`, replacing `QUALITY_WEEKLY_TARGET`.
- Per agent, the screen shows how many audits that agent received this month, from anyone, against N. This tells the Team Lead which agents still need audits.

### 2.4 Score roll-up

- **Per agent per month:** the average score of audits dated in that month (as today). A critical fail counts as 0. Also shown: number of audits, critical fails by item (X1–X9), and the most-missed questions.
- **Per Team Lead's team:** the average over its agents' audits.
- **Per Manager:** the average over his tree.
- A Team Lead's own calls are rolled up as "Team Lead's own calls" (audited by the Manager or the auditor). They are not mixed into his team's average.

### 2.5 What each person sees

| Screen | Sees |
| --- | --- |
| **Quality Auditor console** (`/quality`, new portal) | Q-Home: done / target / left this month, by week; open critical fails he raised. Q-Agents: every agent and Team Lead under his Manager, with calls, in/out, answered, dead/short/medium/long, audited this month vs N, average score. Q-Calls: the filtered list (2.2). Q-Audit: player (link only on ▶) + form v2 + live score. Q-History: his own audits (date, agent, call code, score, FAIL, edited?). No customer screens, no money, no other Manager's people. |
| **Team Lead** (T-Quality, kept) | Same as today minus random picks, plus the new filters and monthly target. Sees the auditor's and Manager's audits of his agents (read-only). |
| **Manager** (MG-Quality, new tab) | Board per Team Lead team → agent → calls (whole tree). Spot check: any un-audited call in his tree. Tiles: his spot checks vs M; each Team Lead's and his auditor's done vs target; team scores; **critical fails this month** (list, newest first, link to the audit). |
| **CEO** (C-Quality, new tab, after the freeze) | All Managers: audits done vs target per Team Lead, auditor and Manager; scores by team and agent; critical fails by type; can audit any call, including Managers' calls. |
| **Agent** | Unchanged for now (week 1 plan: "My call reviews"). He may already play his own audited call (#324). |

### 2.6 Audit log and privacy rules

- **Phone:** last 4 digits only, for everyone except the CEO (`phonesOf()` already does it). The new role must be added to the masking list (section 2.8, critical).
- **Every play is logged:** `call.recording.listened` is written when the link is made, and the screens ask for the link only on ▶ (#324). Same for the auditor.
- **Every audit is logged:** create / change, with before and after (form version, score, critical fails). The action name gets the role: `quality.call_audited`, `quality.call_audit_changed` with `actorRole`. The existing `team_lead.*` names stay for old rows.
- **Comments:** a 10-digit number is refused (`containsPhoneNumber`, already there).
- **Agent's note shown in the audit panel:** it is free text an agent typed. It may contain a number. Run it through `maskAgentPhones`-style masking before showing it (small add).
- **No download or export** for the Team Lead or auditor (AGENTS §7, "nobody below Manager exports").
- **Retention:** recordings are deleted at 1 year (unchanged). Audit rows stay; they hold no number and no recording.
- **Critical fail:** raised to the auditor's Manager (for an auditor), to the Manager (for a Team Lead), and to the CEO (for a Manager's own spot check). Check `TeamLeadChecksService.raiseForManager` routes by the actor's reporting line. It is written for Team Leads today.

### 2.7 Endpoints: reuse first, then add

Plan: move the logic out of the Team Lead module into one shared **`QualityService`** with a scope helper `auditableStaffIds(actor)`:
- Team Lead → `OwnTeam` agents (today's `members`);
- Manager → `managerTreeIds` minus himself;
- auditor → `managerTreeIds(auditor.reportsToId)` minus that Manager, minus himself;
- CEO → everyone except himself.

Same board, call list, call detail and save code for every role.

| Method | Path | Roles | Change |
| --- | --- | --- | --- |
| GET | `/team-lead/quality…` (4 routes) | team_lead | **Kept**, now thin wrappers on `QualityService` (no breaking change for T-Quality) |
| GET | `/quality/board?from&to` | team_lead, manager, quality_auditor, ceo | New shared board (per agent counts, targets, critical fails) |
| GET | `/quality/agents/:staffId/calls?…` | same | New length keys `dead/short/medium/long/very_long`; month default |
| GET | `/quality/calls/:callId` | same | Adds `auditedBy {name, role}` and `canEdit` |
| POST | `/quality/calls/:callId/audit` | same | Own call 403, out of scope 404, **someone else's audit 409**, edit keeps `scoredByStaffId` |
| GET | `/quality/me/history?month` | quality_auditor, team_lead, manager | Own audits list |
| GET | `/quality/targets?month` | manager, ceo | Done vs target per Team Lead / auditor / Manager |
| GET | `/calls/:id/recording` | **add quality_auditor** | `canListen` + `CallAccessGuard` get an auditor branch (scope above). Today an unknown role is refused there, which is safe but blocks him. |

Must change in existing code:
- `team-lead-quality.service.ts` → split into `src/modules/quality/quality.service.ts` + `quality-scope.ts` (M).
- `saveAudit`: on update, do **not** overwrite `scoredByStaffId`; refuse anyone but the original auditor (409); keep the reason rule (S).
- `board`: remove random picks; add length buckets; monthly target (S).
- `quality.ts`: monthly target constants; length thresholds (S).
- `call.service.ts canListen` and `call-access.guard.ts`: auditor branch (S, with tests).
- `badges.ts:29`: "audits left this month" (S).
- `T-Quality/index.tsx`: make the API base path a prop so the same screen serves `/team-lead`, `/manager`, `/quality` and `/ceo` (M; avoids 3 copies).

### 2.8 Adding the `quality_auditor` role safely (after the freeze)

What protects us: all ~690 `@RequireRoles(...)` guards list roles one by one, so a new role is **refused everywhere by default**. `Staff.role` is text, so no enum migration.

**What does NOT protect us (found today):**
- `src/common/rbac/pii-masking.interceptor.ts:319-333`: a role that is not finance, not in `AGENT_PHONE_ROLES` and not CEO falls into the last branch. **Full phone numbers go out unmasked and unlogged.**
- `src/common/rbac/money-visibility.ts:38`: `MONEY_BLIND_ROLES` holds only `manager`, so any other role **sees money**.
- Fix in the same change, and better make both default-deny:
  - mask unless the role is CEO (or finance's own rule);
  - strip money unless the role is CEO or finance.
  - Add a test that loops over every `Role` and asserts this.

Files to touch (role plumbing):

| File | Change |
| --- | --- |
| `src/common/rbac/rbac.types.ts` | `Role` + `RBAC_MATRIX` row (everything `none`). Do **not** add to `ALL_STAFF_ROLES` blindly (16 uses); add the role only where needed (own notifications, own profile, own photo, payslip if salaried) |
| `pii-masking.interceptor.ts`, `money-visibility.ts` | Default-deny (above) |
| `src/common/auth/sign-in-roles.ts` + `web/src/auth/roles.ts` | Authenticator sign-in (like Team Lead) |
| `staff-device.constants.ts` / device approval | Device approved by his Manager or the CEO |
| `src/modules/staff/staff.service.ts` (`ROLES`, `NOT_CREATED_BY_MANAGER`) | Who creates the account (Q3) |
| `reporting-scope.service.ts` (required boss) | Auditor reports to a Manager; one active auditor per Manager |
| `src/modules/attendance/*` | Does he mark attendance (start-of-day at sign-in)? (Q6) |
| `notification.constants.ts` (home path, STAFF_ROLES) | `/quality` |
| `src/modules/web-app/site-routing.middleware.ts` `WEB_APP_ROOTS` | add `quality` (and the Cloudflare Access gate list) |
| `web/src/portals/index.ts`, `screens.ts`, `sidebars.ts` | New portal `quality`, family `portal`, sidebar: Home, Agents, Calls, My audits |
| `web/src/auth/WrongPortalNotice.tsx`, `roles.ts` labels | "Quality Auditor" |
| `staff-photo.controller.ts` `ALL_STAFF` | Selfie at first sign-in |
| C-Team / MG-Teams create form | Role option |
| `AppShell.tsx` `BROWSER_PHONE_PORTALS` | **Not** added: the auditor places no calls |

### 2.9 Tests needed (AGENTS §9: denial tests required)

- **Scope:**
  - Auditor A (Manager 1) opens a call by Manager 2's agent → 404.
  - Auditor → his Manager's own call → 404.
  - Team Lead → own call 403. Manager → own call 403.
  - Manager → another tree → 404.
  - CEO → a Manager's call: allowed.
- **Recording:** the auditor plays an in-scope call (ok + audit row); out of scope → 403; a field agent → 403.
- **Role refused everywhere else:** the auditor gets 403 on `/job-seekers`, `/businesses`, `/payments`, `/finance/*`, `/manager/*`, `/team-lead/*`, `/audit-logs`, login-code reveal, device approve, `POST /calls`.
- **Masking:** every role except CEO/finance gets last-4 only; every role except CEO/finance gets no money. A looped test over `Role` catches the next new role too.
- **One audit per call:** a second auditor → 409. The original auditor edits with a reason; `scoredByStaffId` is unchanged; before/after are in the audit log.
- **Targets:** counts by auditor and month (IST month edges: 30 Nov 23:59 IST vs 1 Dec 00:01 IST).
- **Filters:** dead / short / medium / long edges at 9/10 s, 59/60 s, 299/300 s; unanswered; old keys still work.
- **One auditor per Manager:** the second one → 409; moving him to another Manager is allowed.
- **Board:** no `picked` list; badge = left this month.
- **Browser click-through** as Team Lead, Manager, auditor and CEO (your testing rule).

---

## 3. PART 2 — Call agent console: in-call quick actions

### 3.1 Design

**Where:** a quick-action strip shows while the phone is **ringing (outgoing, auto) or live**, in two places:
1. On top of the Call tab's live panel (`LiveCallPanel`).
2. On the **phone bar** that is on every page (`PhoneBar`). It grows into a small "call dock": name or "Unknown caller ••1234", timer, Mute, Hold, End, and the quick actions.

**Buttons, and what each opens.** Each one opens the **existing full screen** in the same tab. The call keeps running, because the phone sits in the page frame.

| Button | Opens | Shown when |
| --- | --- | --- |
| + Job seeker | CA08-Register | always |
| + Business | CA13-BusinessLead | always |
| + Vacancy | CA09-AddVacancy `?business=<BZ code>` if the call is with a known business, else the business picker | always |
| + Partner | CA15-RegisterReferral | always |
| Find | CA16-Search | always |
| Note / outcome | CA05-OnCall for this call (outgoing with a record); CA17 card (incoming known) | when a record exists |
| Book interview | CA06 `?person=<JS code>&call=<id>` | call with a job seeker |
| Back to call | CA19-Call | when not on the Call tab |

**Why full screens and not slide-over panels:**
- The forms are big (230–630 lines each, with OTP steps, salary checks and minimum-wage checks).
- A slide-over would mean a second copy, or a risky refactor, two days before the freeze.
- The drafts already survive leaving and coming back, and the dock keeps the call one tap away.
- A right-side drawer that hosts the same form components can come later (size L).

**Other screens:** every sidebar tab (Home, My lists, Follow-ups, WhatsApp, Targets, Attendance) works during a call. This is already true. It is now stated and tested.

### 3.2 Passing the call's context (no numbers in URLs)

- New in-memory **call context** in `PhoneProvider`:
  - `{ direction, callRecordId?, callbackTaskId?, subject?: { type, code, name, last4 } }`.
  - Outgoing: filled from `CALL_CREATED_EVENT` + `GET /calls/:id`. That route is allowed for the agent's own call and already masks the phone.
  - Incoming: filled by `IncomingCallWatcher` from the live event.
  - Cleared once the outcome is saved, or 10 minutes after the call ends.
- **URLs carry only codes** (JS-, BZ-, call id, task id), as today. **Never digits of a phone number, and never the encrypted `prefillRef`.** Test: no `href` built by the dock contains a run of 10 digits or a `prefill` parameter.
- **Before the freeze:** forms are pre-filled with the **name** only, when known. The agent asks for the mobile and types it, then the OTP is read aloud (as today).
- **After the freeze (M):** fix the dead wiring in 1.3.
  - `POST /call-context/prefill { callbackTaskId | callRecordId }` (own call or own task only, within 30 minutes of the call) returns `{ maskedPhone, prefillRef }`.
  - `POST /otp/send` and the create routes accept `prefillRef` instead of `phone`. The server resolves it (`resolveRegistrationPrefill`, already written).
  - The full-number search counting and the "Already registered" rule (AGENTS §7 L1) must apply to this path too.
  - Remove the unused `?incomingCall=` link parameter, or wire it to this.
- **Linking the new record to the call:**
  - Incoming: the call record is made after the call ends, matching the caller by number. If the person was registered during the call, it should match automatically (verify in a real test).
  - Outgoing to an unknown number (dial pad): the call record has no person. Add `POST /calls/:id/subject { subjectType, subjectId }`: own call only, only while it has no person, only a record this agent created within 2 hours, audited. After the freeze (S).

### 3.3 When the call ends (After-call work)

- The dock turns into **"Call ended · 1:42 · Save outcome"**:
  - outgoing → CA05 for that call;
  - unknown number → "Add details" (CA08) then the outcome;
  - incoming → CA17 card.
- It stays until the outcome is saved. The form being filled is not touched.
- The server sets After-call work for 2 minutes, then Active. Saving the outcome ends it at once (unchanged).
- **Problem:** a registration takes longer than 2 minutes. When the status goes back to Active, a new incoming call can ring mid-form. The draft is safe and the incoming pop-up shows, but it is stressful. Options (Q7):
  - (a) Keep After-call work while a form opened from the call is unsaved, up to 10 minutes (server heartbeat, S–M, after the freeze).
  - (b) The agent picks a manual status.
  - (c) Leave it as it is.

### 3.4 Stopping the three drop causes

| Cause | Fix | When |
| --- | --- | --- |
| New-version auto reload | `staleBuild.ts`: no reload while the phone is ringing or live. Show "A new version is ready. It loads after this call." Reload when the call ends. Also preload the 5 quick-action screens' files when a call starts, so they never need fetching mid-call | Before the freeze, S |
| Reload / closing the tab | Browser "Leave this page? Your call will end" prompt while live (`beforeunload`) | Before the freeze, S |
| Second console tab | `BroadcastChannel`: a second tab shows "The console is open in another tab. The phone works there." and does not log in to TeleCMI. Quick-action links never open new tabs | After the freeze, S–M (risk until then: tell agents "one tab only") |

### 3.5 Small screens

- Under 900 px the sidebar already folds into a menu button. The live panel goes to 2 columns under 640 px.
- **The dock:** full-width bar at the bottom: name, timer, End, and one **"+ Add"** button. That button opens a bottom sheet with the quick actions as a list, buttons at least 44 px tall.
- The incoming pop-up (which moves to the bottom under 760 px) is stacked **above** the dock, not on top of it.
- **Real phones:** the TeleCMI browser phone on a mobile browser may lose audio when the screen locks or the app is backgrounded. Recommend laptops or desktops for call agents. The narrow layout is for small laptop windows and tablets.

### 3.6 Files and sizes (Part 2)

| # | What | Files | Size | Freeze? |
| --- | --- | --- | --- | --- |
| P2-1 | Call context in `PhoneProvider` (outgoing via event + `GET /calls/:id`; incoming via watcher) | `PhoneProvider.tsx`, `IncomingCallWatcher.tsx` | S | Before |
| P2-2 | Quick-action strip, shared by `LiveCallPanel` and `PhoneBar` (dock); "+ Add" sheet on narrow screens | new `web/src/phone/QuickActions.tsx`, `BrowserPhone.tsx`, `LiveCallPanel.tsx`, `phone.css`, `livecall.css`, `i18n.ts` | M | Before |
| P2-3 | "Call ended · Save outcome" dock state | `BrowserPhone.tsx`, `PhoneProvider.tsx` | S | Before |
| P2-4 | No auto reload while live + preload chunks + leave-page prompt | `lib/staleBuild.ts`, `main.tsx`, `PhoneProvider.tsx` | S | Before |
| P2-5 | Name pre-fill from the call context (no phone) | CA08 / CA13 / CA15 seeding via `seedRegistrationDraft` | S | Before (optional) |
| P2-6 | Number pre-fill by `prefillRef` (server + forms), remove dead `?incomingCall` | `lead-call.service.ts`, new call-context route, OTP send, job-seeker / business / referral create DTOs, CA08/13/15 | M | After |
| P2-7 | Link an unknown-number call to the new record | `call.controller.ts`, `call.service.ts` | S | After |
| P2-8 | One-tab guard | `PhoneProvider.tsx` | S–M | After |
| P2-9 | After-call work held while a form from the call is open | `attendance.service.ts`, small route | S–M | After (Q7) |
| P2-10 | Drawer version (forms beside the call) | CA08/09/13/15 refactor | L | Later |

Team Leads, Managers and the CEO also use the browser phone. The strip shows them only the buttons whose screens exist in their portal (the `can(screenId)` check the Call tab already uses).

### 3.7 Tests (Part 2)

- **Web unit tests** with the fake engine (`BrowserPhone.test.tsx` pattern):
  - Navigating between two routes during a live call never calls `logout` or `terminate`.
  - The strip shows only when ringing or live.
  - The links are correct, carry no 10-digit run and no `prefill`.
  - Narrow screens show the "+ Add" sheet.
  - The ended state links to CA05 / CA17.
  - The stale-build reload is skipped while live and runs after the call ends.
  - The context is cleared after the outcome is saved.
- **Server tests (after the freeze):**
  - prefill only for own task / call, expired after 30 minutes, another agent → refused;
  - linking only own call, only a call with no person, audited;
  - the full-number search counter applies.
- **Real TeleCMI click-through (must do before Monday):**
  - Place a call → open + Job seeker → + Vacancy → WhatsApp → back. The call stays live and the audio continues.
  - An incoming call while a form is half-filled.
  - End the call while on CA08 → "Save outcome" works.
  - Deploy during a call (or simulate it) → no reload.

---

## 4. Recommended order and the freeze line

**Before Thursday 23:00 (in this order; stop where time runs out):**

| Order | Item | Size |
| --- | --- | --- |
| 1 | P2-4 no reload during a call + leave-page prompt | S |
| 2 | P2-1 + P2-2 call context + quick-action dock (incl. narrow screens) | M |
| 3 | P2-3 "Call ended · Save outcome" | S |
| 4 | Quality: remove random pick, new length filters (dead/short/medium/long), month default, monthly target on T-Quality, badge = left this month, `saveAudit` keeps the original auditor (409 for others) | S |
| 5 | Quality: shared `QualityService` + scope helper (TL + Manager), `/quality/*` routes for team_lead/manager, **MG-Quality** tab reusing T-Quality with a base-path prop, Manager spot checks, Manager tiles (team scores, critical fails, his checks vs M) + RBAC tests | M |
| 6 | P2-5 name pre-fill | S |

If time is short, ship 1–4 and move 5 to week 1. The Manager can still listen on MG-Agent and MG-CallCenter today.

**Week 1 after launch:**
- Quality Auditor role + `/quality` console (2.8): L, with default-deny masking and money.
- C-Quality for the CEO: M.
- Targets in Settings (`PricingPolicy` columns + C-Settings): S–M.
- P2-6 number pre-fill: M.
- P2-7 call linking: S.
- P2-8 one-tab guard: S–M.

**Weeks 2–4:**
- P2-9 After-call work hold.
- Agent "My call reviews" + acknowledge/dispute (from the earlier quality plan).
- Calibration.
- Incoming recordings once D1 is decided.
- Speech-based "silence" and keyword detection: needs a paid service, ask first.

---

## 5. Risks

1. **Unknown roles leak full numbers and money today** (`pii-masking.interceptor.ts:319-333`, `money-visibility.ts:38`). Any new role (auditor, HR) must ship with default-deny masking. Highest-impact item in this plan.
2. **A live call drops on a page reload, a new-version reload or a second tab.** Fix 1 before Monday; tell agents "one console tab" until the guard exists.
3. **Dead number pre-fill** (`?incomingCall`, `prefillRef`) suggests a feature that does not work. Agents type the number. The OTP protects correctness, but it is slower. Do not promise "the number fills itself" in training.
4. **Target counts can be wiped** by today's upsert overwriting `scoredByStaffId`. Fix (item 4) before more auditors start.
5. **"Dead call" is a guess from talk time.** TeleCMI gives no silence data. Short real calls (wrong number, "busy, call later") also land in "dead". It is a filter for choosing calls, not a verdict.
6. **Incoming calls have no recordings** (D1). Auditors cannot audit them. Lists show them as "No recording".
7. **After-call work is 2 minutes;** registrations are longer. The next call can ring mid-form (Q7).
8. **The TeleCMI browser phone on mobile browsers** may cut out when the screen locks. Use laptops.
9. **Two auditors on one call:** solved by "first auditor owns it". Disagreements need the dispute or calibration flow (month 1).
10. **The auditor's scope depends on `reportsToId` being right.** A wrong reporting line shows the wrong people. Show "You audit for: <Manager name>" on his home, and test moves.
11. **Agent notes can contain numbers;** mask them in the audit panel.
12. **Freeze pressure:** item 5 (Manager tab) touches RBAC. If its tests are not green by Thursday afternoon, leave it out.

---

## 6. Questions for the owner (8)

1. **Monthly targets:**
   - Team Lead: how many audits per agent a month (2, 3 or 5)?
   - Auditor: how many per agent a month?
   - Manager: how many spot checks a month (I suggest 10)?
2. **One auditor per Manager:** a hard rule (the software refuses a second), or just the normal set-up?
3. **Who creates the auditor's account and approves his device:** the CEO only, or his Manager too?
4. **Call length filters:** dead = answered under 10 s, short 10 s–1 min, medium 1–5 min, long over 5 min. OK?
5. **Can the auditor audit Team Leads' calls?** You said yes. And only the CEO audits a Manager's calls?
6. **Does the auditor mark attendance and get a salary slip** like other staff (sign-in starts his day)?
7. **After a call,** keep After-call work running while the agent is still filling the form (up to 10 minutes), instead of going back to Active after 2 minutes?
8. **During a call,** are the buttons right: + Job seeker, + Business, + Vacancy, + Partner, Find, Note/outcome, Book interview, Back to call? Anything to add or remove?

---

## 7. What I checked and did not

**Checked (code at `c539b43`):**
- `AGENTS.md` in full.
- `/home/claude/quality-audit-plan-2026-12-09.md`.
- `/home/claude/hr-module-plan-2026-12-09.md` (role-adding method).
- `quality.ts`, `team-lead-quality.service.ts`, `team-lead.controller.ts` quality routes.
- `call.service.ts` (`canRead`, `canListen`, `recordingLink`, inbound record).
- `call-access.guard.ts`, `call.controller.ts` recording route.
- `manager-scope.ts`, `reporting-scope.service.ts peopleUnder`, `team-lead-screens.service.ts members`.
- `rbac.types.ts`, `pii-masking.interceptor.ts`, `money-visibility.ts`, `sign-in-roles.ts`, `staff.service.ts` role lists.
- `site-routing.middleware.ts` roots.
- Prisma `CallRecord`, `CallQualityScore`, `Staff` reporting fields, `CallbackTask.phone`.
- `telecmi.ts` duration (`answeredsec`).
- `attendance.service.ts` After-call work.
- Web: `AppShell`, `PortalLayout`, `App.tsx` routes, `PhoneProvider`, `BrowserPhone`, `LiveCallPanel`, `CallTabRedirect`, `phone.ts`, CA19-Call, CA05-OnCall, CA17b, `IncomingCallWatcher`, `useDraft`, `seedRegistrationDraft`, CA09 query params, `screens.ts` paths, `sidebars.ts`, `badges.ts`, `staleBuild.ts`, phone / live / console CSS breakpoints.
- `lead-call.service.ts` dial and prefill.

**Not checked:**
- Did not run the app, the tests or a real TeleCMI call.
- Did not confirm what TeleCMI does with a second browser login, or with audio on mobile browsers.
- Did not confirm that an incoming call registered mid-call links to the new record when the report arrives.
- Did not read `raiseForManager` routing for non-Team-Lead actors line by line.
- Did not read the MG-Agent / MG-CallCenter code.
- Did not read every place that lists "everyone under a Manager" to see whether an auditor row would look odd there (targets, attendance boards, staff lists). Check this when adding the role.
- Thresholds, targets and the one-audit-per-call rule are proposals, not existing rules (section 6).
