# Team Lead and Manager: screen-by-screen test (4 Dec 2026)

Branch `test/roles-tl-mgr-4dec`, from `main` at `50eb3a1` (after #267, the Aadhaar "partly verified" review).

The rules come from AGENTS.md §6 and §7 and from the 4 Dec role-scope decisions (`docs/audits/role-scope-2026-12-04.md` §7):

- **Team Lead:** own team only. The ₹499 public price is OK. No "Export record".
- **Manager:** own tree plus records with no owner yet. Anything else is 404. No rupee figure and no fee percentage anywhere.

## How it was tested

1. **Every button, tab and form → API call → server route.** I took every `api.*` call in `web/src/screens/team-lead/*`, `web/src/screens/manager/*` and in the shared screens those portals reuse:
   - `ceo/JobSeekers`, `C-JobSeeker`, `C-Businesses`, `C-Business`, `C-Vacancies`, `C-Vacancy`, `C-Interviews`, `C-Placements`, `C-Placement`, `C-Referrals`, `C-Partner`, `C-Att-Person`, `ceo/_kit`;
   - `shared/*` (Staff-Timeline, FirstHireCard);
   - `CA18-WhatsApp`, `CA16-Search`, `CA14*`.

   That came to 191 calls. I matched each one against the role decorators of all 802 server routes. Every call has a route, and each route allows the role that calls it.
2. **Code reading of scope for every write** the two portals make. I read the services directly: requests, flags, attendance, leave, login codes, missed calls, WhatsApp, records assign, staff, targets, identity and first hire.
3. **Re-check of the 2 Dec attendance reports** in `attendance.service.ts`, the live board, the timeline and the bells.
4. **Tests run**
   - **Web:** `npx vitest run src/screens/team-lead src/screens/manager src/screens/shared src/attendance src/screens/ceo src/screens/routing.test.tsx src/portals` gave **37 files, 274 tests, all passing** on `main`. After the fixes, `FirstHireCard.test.tsx` passes 6 of 6, and `npx tsc -b` is clean.
   - **Server unit specs:** route-guard coverage, the Prisma write check, money visibility, the RBAC team-scope unit, notification routing and labels, first-hire rules, day rules, leave units, search query and the callback scope. **176 of 176 pass.** The DB and e2e specs run in CI.

Legend:
- **Pass:** matches the rule.
- **Bug:** breaks the rule. Each one says what, where, and whether it was fixed.
- **Needs decision:** Agastya decides.

## Fixes in this branch

| # | What was wrong | Where | Fix | Test |
| --- | --- | --- | --- | --- |
| F1 | **Manager hands out or closes any missed call.** The code said "Managers and the CEO: any". That predates rev 182 and the 4 Dec Q1 decision ("Manager writes outside his tree refused"). The missed-call **list** was already scoped to his tree plus unassigned, but `POST /telephony/callbacks/:id/assign` and `/complete` were not. So a typed id could move another tree's missed call, or give one to another tree's agent. No Manager screen offers it; the hole was in the API. | `src/modules/telephony/telephony.service.ts` `assignCallback`, `completeCallback` | A Manager now acts only on missed calls that are unassigned or held in his tree, and gives them only to his tree (403 otherwise, the same as the Team Lead). The CEO is unchanged. | `callback-team-scope.spec.ts`: "a Manager gives out unassigned or own-tree missed calls…". The old "Managers … any" case was split. |
| F2 | **Fee percentages and the UPI link reach the Manager on the First hire card.** `GET /businesses/:id/first-hire` sent `laterHireFeePercent`, `gstPercent` and, for a pending ₹499, the UPI link and QR (both carry `am=499.00`). Those keys don't end in "Paise", so the interceptor kept them. The card showed "15% with the guarantee" and "15% of the first month's salary". Its `?? 15` fallback would print 15% even without the field. The Manager pipeline already drops these (`manager-records.service.ts:125,147`), and Q3 hid percentages from Managers in signed copies. | `src/modules/first-hire/first-hire.controller.ts`; `web/src/screens/shared/FirstHireCard.tsx` | The server leaves these four out for a Manager (`firstHireForManager`). The card shows "With the guarantee" / "The usual fee, with the guarantee" when `showMoney` is off. | `first-hire-manager.spec.ts`; `FirstHireCard.test.tsx` "a Manager sees no fee percentage either". |
| F3 | **Team Lead bells show a raw UTC time.** For example: "Signed in at 2026-12-01T19:16:00.000Z…" and "Idle since 2026-…Z". The 1 Dec fix covered only the system-problem bell. | `src/modules/notification/notification-sources.service.ts` `syncIdle`, `syncStartOfDay` | Both bells now use `istDateTimeLabel`, for example "Wed 2 Dec, 12:46 AM". | `attendance-start-22nov.spec.ts` new case (body has no ISO stamp). |
| F4 | **The early sign-in still rang the Team Lead at 1:01 AM.** The 3 Dec rule (after the 2 Dec 12:46 AM report): Start of day before the shift is not held against the person. The totals follow that rule, but the "still in Start of day after 15 minutes" bell counted from the sign-in. So a 12:46 AM sign-in rang the Team Lead at 1:01 AM (the Manager, for a Team Lead). | same file, `syncStartOfDay`; helper `startOfDayBellDue`; `shiftStartOnDate` moved to `attendance/staff-shift.ts` (re-exported as `shiftStartOn` from `attendance.service.ts`) | The 15 minutes now run from the **later of the sign-in and the person's own shift start**. A sign-in after the shift start rings exactly as before. The company shift is read from the policy in force today, like `PricingService.current()` (first CI run, 4 Dec: reading the policy "as of" the test's 24 Nov clock found none, so the bell still rang 20 minutes after an early sign-in). | `start-of-day-bell.spec.ts` (unit); `attendance-start-22nov.spec.ts` new e2e case. |
| F6 | **The plan choice answer also gave a Manager the fee percentages and the UPI link** (Codex review, 5 Dec). `POST /businesses/:id/first-hire/plan` allows a Manager (business write in his tree) and answers with the full first-hire status, so F2's redaction could be skipped through this route. | `src/modules/first-hire/first-hire.controller.ts` `choosePlan` | The answer goes through `firstHireForManager` for a Manager, like GET. The other first-hire writes (₹499 request, paid outside, guarantee upgrade) do not admit a Manager at all. | `first-hire-manager.spec.ts`: "First hire plan choice answer for a Manager" (redacted for a Manager, whole for CEO/agent, and no other first-hire write lists the Manager role). |
| F7 | **A Manager could get a broken temporary password** (found by CI, 5 Dec). The Manager's answers pass through the money stripper, which hides rupee text such as "Rs 9". A temporary password that happened to contain "RS" next to a digit (for example `YHTX-RS9C`) came back as "YHTX-₹ (hidden)C" after Reactivate (and the same for create, New temporary password, Reset sign-in). The senior could not hand it over. It happened only for some random passwords, so CI failed now and then. | `src/common/rbac/money-visibility.ts` `stripMoney` | A `tempPassword` text value is passed through whole; everything else is hidden as before. | `money-visibility.spec.ts` "stripMoney keeps one-time credentials whole"; `first-login-setup.spec.ts` (CI, Manager reactivation) passes for any password. |
| F5 | **Team Lead search misses people assigned to the team.** It found job seekers and partners the team *registered*, but not people *assigned* to it (rev 194). This was the open RISK in the 4 Dec audit §4.4. It showed too little; nothing leaked. | `src/modules/screens-call-agent/search.service.ts` | Uses `peopleOwnedBy(team)`, the same rule as `own-team.ts` `personOwners`. | `referral-team-scope.spec.ts`: "finds a partner assigned to the Team Lead's team in the search bar…". |

No business rule changed. F1, F2 and F6 apply the written §7 rule and the 4 Dec decisions to routes that skipped them. F4 applies the 3 Dec early sign-in decision to the bell.

## Attendance reports from 2 Dec, re-checked

| Report | Verdict |
| --- | --- |
| **Production over-counted:** Sunday 29 Nov showed 15 h 03 m of work inside an 11:05–19:30 (8 h 25 m) login. | **Pass in code since #227 (1 Dec).** Status switches run under a per-day lock, `finishDay` closes every open status, and `countedOnce` counts every moment once. The live board (`liveBoard` → `today()`), T/MG attendance, the timeline and C-Att-Person all read those stored or worked-out totals. **Needs decision (data):** days saved before 1 Dec keep their wrong stored totals. Nothing re-adds a closed day unless a correction is approved on it, and `clear-test-data` keeps attendance. Either approve a correction on 29 Nov, or treat November attendance as test data (staff start 7 Dec). |
| **Day starting at 12:46 AM** counted 14 h 58 m of Start of day. | **Pass in code since #253 (3 Dec):** `totals()` counts Start of day only from the shift start. **Fixed here:** the 15-minute bell (F4) and its timestamp (F3). Rows saved before 3 Dec keep their old stored figure, as above. |

## Team Lead portal (`/team-lead`)

| Screen | Buttons / API | Verdict |
| --- | --- | --- |
| T-Home | `/team-lead/today`, `/team-lead/pipeline`, `/requests/waiting`, `/attendance/live`, `/whatsapp/overview`, `/team-lead/close-to-refund`, `/growth/*`. Numbers link to the lists with `?from&to` (and `dateField=paid` for "Paid"). | Pass. Counts only. ₹499 appears only in target labels (Q2). |
| T-Work | `/team-lead/work`, `POST /team-lead/remind` (agent in team; job seeker in team, 404 otherwise, fixed 4 Dec), `POST /team-lead/businesses/:id/move` (both agents in team) | Pass |
| T-Agents / T-Agent | `/team-lead/agents`, `/agents/:id` (`requireMember`), `POST /agents/:id/notes`, `/staff/:id/lock\|unlock\|temp-password\|reset-sign-in` (team only) | Pass |
| Day timeline (Staff-Timeline) | `GET /attendance/staff/:id/timeline` (`canSee` = `personIsUnder`) | Pass. Stored totals (see the attendance section). |
| Job seekers (incl. "Not assigned" and date filter) | `/team-lead/job-seekers?section=team\|unassigned&fromDate&toDate[&dateField=paid]`. The server reads every filter (`team-lead-records.controller.ts listQuery`). Profile `/team-lead/job-seekers/:id` = team ∪ unassigned in his city, 404 otherwise. No "Export record" for a TL (`C-JobSeeker` `!teamLead`; no TL export route). | Pass |
| Businesses (incl. "Not assigned") | `/team-lead/businesses?section=…`, Assign `POST /team-lead/assign` (own team or unowned in city; only active people receive) | Pass |
| Leavers ("Agent has left") | `OwnTeam.memberIds` has no status filter, and deactivation keeps `teamLeadId`, so a leaver's records stay in "My team" with Reassign. They can only be reassigned to an active person. | Pass |
| T-Checks | `/team-lead/business-checks`, `POST /vacancies/:id/tl-check`, `/businesses/:id/verification/approve\|reject`, `small-business/owner-id\|address-proof\|video-call` (business write guard = own team) | Pass. Salary columns are job salaries only. |
| **T-Verify** (#267, Aadhaar partly verified) | Side-by-side table (photo, name, DOB, gender, area, phone). "The photo comes first, then the date of birth, then the name." Approve is disabled until **Show photos** and **Same person in both photos** are done. For class B/C it also needs **I spoke to him** plus a reason of 3+ characters. The server enforces all of this again (`other-id.service.ts` `checkAadhaarApproval`: `samePerson`, `needsCall` worked out on the server, `spokeToHim`, reason; `hasViewedPhoto`). The web's `note` maps to the server's `reason` (`registration-decision.ts`). "Not the same person": mistake (no flag) or on purpose (flag, no refund). "Ask for another ID": keeps waiting. Other IDs (PAN/DL/voter): Looks right / Fake · flag it. | Pass. Small edge: a name-review row whose comparison is gone falls back to the plain "Looks right", which the server answers with 400 "Same person…". That is acceptable. |
| T-Visits | `/team-lead/visits`, `/visits/:id/photos`, `POST /visits/:id/check`; assign: `POST /businesses/:id/visit-assignments/:id/assign` or `/signup-tracker/visit-requests/:id/assign` (TL, MG, CEO) | Pass |
| T-Flags | `GET /requests/flags?status=open`: the team's flags, no money kinds. Bypass shows as "Goes to the CEO" with no buttons; flag details are codes only. Result mismatch, result due and others can be resolved, or **Send to Manager**. Unpaid fee (`payment_overdue`) is a money flag: never shown. | Pass |
| T-MissedCalls | `GET /telephony/missed-calls` (team + nobody's), `POST /telephony/callbacks/:id/assign` (team only) | Pass |
| T-Quality | `/team-lead/quality`, `POST /quality/:callId/score` (call by the team), `/calls/:id/recording` (`CallAccessGuard`: team) | Pass |
| T-Requests / T-Decided / T-Req-Sneha (leave, correction, day change) | `/requests/waiting\|open\|decided\|:ref`, `POST /requests/:ref/decide` (approve, reject, part of the dates), `POST /requests/:ref/forward` (TL → Manager, note required). Leave beyond balance: the approve box says "N of M days unpaid" (`unpaidIfApproved`). `/attendance/leave/balance?staffId` uses `canSee`. | Pass |
| T-Leave | `/team-lead/leave` (team) | Pass |
| T-Attendance / change a day | `/team-lead/attendance`, `POST /attendance/days/:id/day-type` (reason required; not one's own day; `canManage`) | Pass |
| T-Attendance-Live | `/attendance/live` (scope = team), Remind `POST /team-lead/remind`. Start of day has its own colour. | Pass |
| T-Targets | `/team-lead/targets`, `/targets/plan`, `PUT /team-lead/targets`, `POST /targets/reset` (team only, via the shared split service the agent targets read) | Pass |
| T-Reports | `/team-lead/reports`. No download for a TL (`canExportLists`). | Pass |
| T-LoginCodes | `/login-codes/pending`, `POST /login-codes/:id/reveal\|refuse` (own team; never one's own), devices `POST /requests/device.:id/decide`, password resets | Pass |
| T-AppSignups | `/signup-tracker/team-lead`, `POST /signup-tracker/:id/reassign` | Pass |
| T-Notifications | `/notifications`, `POST /notifications/seen` | Pass. Idle and Start of day bells now show an India time (F3). |
| WhatsApp (CA18) | `visibleWhere`: own team + unassigned. Hand over: only to an active call agent in the team. | Pass |
| My attendance (CA14*) | own day, leave, correction | Pass |
| Search (CA16) | `/search`: own team | **Fixed (F5)** |

## Manager portal (`/manager`)

| Screen | Buttons / API | Verdict |
| --- | --- | --- |
| MG-Home / MG-Plan / MG-Reports | `/manager/overview`, `/manager/reports/weekly`, `/weekly-reports`. The CSVs (plan vs actual, weekly) are counts and percentages of work only. | Pass |
| MG-Teams / MG-TL / MG-Agents / MG-Agent / MG-Staff | `/manager/teams[/:id]`, `/agents[/:id]`, `/staff` (tree; another tree's person is 403). Notes, lock, unlock, deactivate, reactivate, temporary password, move reporting line (`assertManagerMayMove`) | Pass |
| Job seekers / Businesses / Vacancies / Interviews / Placements / Referrals (and profiles) | `/manager/*` (tree + unowned, 404 otherwise). Money sections and fee/GST percentages are dropped. "Export record" uses the audited `/manager/job-seekers/:id/export`. Shared routes the profiles call (agreement, legal acceptances, calls, shortlist, first hire) apply the tree rule (4 Dec). | Pass, except the First hire card's percentages: **fixed (F2)** |
| MG-Pipeline | `/manager/pipeline`, remind (agent in tree), `/close-to-refund` (`money: false`) | Pass |
| MG-CallCenter / MG-FieldOps | `/manager/call-center`, `/field-ops`, field assignments hand-over/back/reassign, visit assign (business write guard = tree) | Pass |
| MG-Flags | `/manager/flags`: money and bypass kinds never shown. Resolve, Send to CEO, possible banned person Confirm / Not the same. | Pass |
| MG-Requests / MG-Decided / MG-Req-Ravi | `/requests/*` decide, send back to TL, overturn, forward | Pass |
| MG-Leave / MG-Attendance / Attendance live / one person / timeline | `/manager/leave`, `/manager/attendance` (CSV: days, lateness, production, no money), `/attendance/live`, `/attendance/staff/:id/*` (`personIsUnder`) | Pass |
| MG-Targets (incl. Split) | `/manager/targets`, `PUT targets`, `PUT targets/split`, reset, copy, transfer (tree only) | Pass |
| MG-LoginCodes | `/manager/login-codes`, reveal and refuse (people under him), devices, password resets | Pass |
| MG-AppSignups | `/signup-tracker/manager` (counts) | Pass |
| MG-Notifications | `/notifications` (₹ text hidden by `stripMoney`) | Pass |
| T-Checks (Manager) | `/manager/business-checks` | Pass |
| Other ID / registration fallback (`OtherIdWaiting`) | `/identity/other-id/waiting`, `AadhaarCheckCard` decision, `/identity/:s/:id/registration-check` (manager, ceo; `rightFor`) | Pass |
| Missed calls (Manager, API only: no Manager screen) | list = tree + nobody's | **Fixed (F1)** for assign and complete |
| WhatsApp (CA18) | own teams + unassigned + owner agent accounts (`teamIds`) | Pass |
| My attendance / payslip | own day; own payslip (the only money a Manager sees, by decision of 11 Nov) | Pass |

## Still open (not leaks; listed for a decision or later)

1. **Old stored attendance totals** (29 Nov, 2 Dec) stay as saved. See the attendance section. **Needs decision:** approve a correction on those days, or ignore them as test data.
2. **`PATCH /calls/:id` (notes, outcome) and follow-up completion by a Manager** are not limited to his tree (`CallAccessGuard` and `FollowUpService.assertMayComplete` let any Manager through). No Manager screen does either, and the call text is not money. This is low risk. **Needs decision:** limit them to the tree like F1.
3. **Team Lead First hire card:** the server answer still carries the ₹499 UPI link and QR for a pending request. The card never shows them to a TL (agent-only), and ₹499 is the public price (Q2). No change.
4. **Flags "about nobody"** (no staff named) go to every Manager by design (`effectiveOwner`). With several Managers in a city, each sees them. This is how it was built; mention it if two Managers share a city.

## Click-through checklist for the browser (25 checks, in order)

Use two Team Leads in different teams (TL-A, TL-B), their Manager (MG-A, over TL-A only), a second Manager (MG-B), the CEO, and one agent in each team. "Record of team B" means a job seeker or business registered by TL-B's agent.

| # | Who | Do | Expected |
| --- | --- | --- | --- |
| 1 | Agent A | Sign in an hour **before** the shift start and leave the status menu alone. | TL-A gets **no** "still in Start of day" bell 15 minutes after sign-in. It comes 15 minutes after the shift start, and its body shows an India time like "Sat 5 Dec, 8:30 AM", not "2026-12-…Z". |
| 2 | TL-A | Attendance → Live | Agent A shows **Start of day** in its own colour. The Start of day time counts only from the shift start. Production 0. |
| 3 | Agent A | Pick Active, wait, Lunch, Active, then Log out. | TL-A Attendance / Day timeline: work + breaks + start of day ≤ the time between sign-in and log-out. Nothing larger than the login span (the 29 Nov 15 h 03 m bug). |
| 4 | TL-A | Attendance → Agent A's day → change to Half day with a reason; then try with an empty reason. | Saved with the reason. Empty reason refused ("A reason is required"). TL-A cannot change TL-A's own day. |
| 5 | Agent A | Request 2 days of planned leave beyond the balance. | TL-A Requests → open it: the approve box says how many days are unpaid. Approve works and "closed for everyone". |
| 6 | Agent A, TL-A | New leave request → TL-A **Forward to Manager** with a note. | It disappears from TL-A "waiting". MG-A Requests shows it as "Forwarded by the Team Lead". MG-A can approve, reject or **Send back to the Team Lead**. |
| 7 | Agent A, TL-A | Submit an attendance correction → TL-A rejects it with a reason. | Rejected. It appears under Decided with the reason. |
| 8 | TL-A | Verify → a job seeker whose Aadhaar is "partly verified" (name differs). | Side-by-side table, summary line, "The photo comes first, then the date of birth, then the name." **Approve is greyed** until Show photos **and** "Same person in both photos" are ticked. |
| 9 | TL-A | Same, with a different date of birth (class C). | "I spoke to him" and a Reason (required) appear. Approve stays greyed until both are given. After approval, the toast says the name and date of birth are now as on the Aadhaar, and the profile shows the Aadhaar name and DOB. |
| 10 | TL-A | Another partly verified person → **Not the same person** → "Someone else's ID on purpose" + reason. | Rejected. MG-A sees a flag. The job seeker gets no refund path. "Mistake / not sure" instead: rejected with no flag. |
| 11 | TL-A | A PAN / DL / voter ID card waiting → Show photos → Looks right. | Approved. If he had paid, his 30 days start. "Fake · flag it" needs a reason and opens a Manager flag. |
| 12 | TL-A | Checks → a no-documents business → owner ID, address proof, video call, then Approve. | Each step is saved. Approve works only after the steps. Candidates are shown to the business only after approval. |
| 13 | TL-A | Job seekers → "Not assigned" tab → Assign one to agent A. Then set the date filter to Today and to a custom range. | It moves to "My team" with agent A. Lists change with the dates. There is **no Download button** and **no "Export record"** on a profile. |
| 14 | TL-A | Job seekers → a record of a deactivated agent. | "Agent has left" with Reassign. The picker lists only active agents. |
| 15 | TL-A | Type the address of a team-B job seeker (`/team-lead/job-seekers/<id>`) and search its code in the search bar. | 404 / "Not found". Search shows nothing for team B. A person **assigned** to team A (registered by someone else) **is** found (F5). |
| 16 | TL-A | Missed calls → give one to agent A; try one held by team B (if visible). | Given to agent A. Team B's are not listed. |
| 17 | TL-A | Flags → a "result mismatch" or "result due" flag → Resolve with a note; another → Send to Manager. | Resolved / with the Manager. A bypass flag shows only "Goes to the CEO". No payment-overdue (unpaid fee) flag appears. |
| 18 | TL-A | Targets → change agent A's target → Save. Agent A opens My targets. | Agent A sees the new number. |
| 19 | TL-A | Login codes → reveal agent A's code; try TL-B's agent (should not be listed). | Code shown and recorded. No other team's people. |
| 20 | TL-A | WhatsApp → hand a waiting chat to agent A. | Moved. Only team A's and unassigned chats are listed. |
| 21 | MG-A | Businesses → open a business on agreement 1.3 (First hire card). | **No ₹ and no %** anywhere on the card ("Starter · no replacement" or "With the guarantee", "The usual fee, with the guarantee"). No buttons (F2). |
| 22 | MG-A | Job seekers, Businesses, Placements → open lists and a profile; then type the address of a team-B record of MG-B. | Lists show MG-A's tree and unassigned only. Phones are masked. No rupee figures (salaries only). The typed team-B address gives "Not found". |
| 23 | MG-A | WhatsApp → the chat list; hand one waiting chat to an agent. | Chats of MG-A's teams, unassigned ones and the founders' owner agent accounts are listed; none of MG-B's teams. The picker offers only MG-A's call agents. (F1, missed calls, has no Manager screen: it is checked by the server spec only.) |
| 24 | MG-A | Attendance → Download; Plan → Download; Reports → Download. Open each file. | Counts, days, lateness, percentages of work only. **No ₹.** |
| 25 | MG-A | Flags; Requests → overturn a TL decision with a reason; Login codes → reveal for a TL-A agent; Notifications. | No money or bypass flags. Overturn is recorded. The code is revealed only for people under MG-A. No ₹ in any bell. |
