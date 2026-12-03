# Role-scope audit: Team Lead and Manager (4 Dec 2026)

Prepares Stage 4 (Team Lead alone) and Stage 5 (Manager alone) of the pre-launch test plan.
Branch `audit/role-scope`, from `main` at `97594784`.

Rules checked (AGENTS.md §7):

- **Team Lead:** sees only their own team's records. Approves IDs, leave and corrections, and hands out login codes. Payments column: *none*.
- **Manager:** reads only their own teams' records plus records with no owner yet (rev 182). No rupee figure anywhere, and no pricing or policy.
- **Phones:** agents, Team Leads and Managers see the last 4 digits. Only the CEO sees full numbers.
- **Routes:** every route has a role guard, and edit routes write an allowlist.

## How it was checked

1. **Code reading.** I read every `/team-lead/*` and `/manager/*` controller and service, plus the shared routes the portals call (`web/src/screens/{team-lead,manager}` and the shared `web/src/screens/ceo` record screens used through `useRecordsPortal`).
2. **Probe.** I ran a throw-away e2e probe (not committed) against a local Postgres. It set up two Manager trees (A, B), each with a Team Lead and agents, and gave team B a job seeker, business, vacancy, placement and partner. It then called **every GET route a Team Lead or Manager can reach** (209 paths, ids filled in with team B's records, then team A's). For each answer it recorded:
   - the status;
   - whether team B's records showed up;
   - any full phone number;
   - any money key or rupee text.

   The findings below marked *(probe)* come from that run.

Legend: **PASS**: matches the rule. **BUG**: breaks the rule (fixed in this branch unless it says otherwise). **RISK**: no proven leak, but fragile or unclear. **Q**: needs Agastya's decision.

## 1. Cross-cutting controls

| Control | Evidence | Verdict |
| --- | --- | --- |
| Phone masking for Team Lead and Manager | Global `APP_INTERCEPTOR` `PiiMaskingInterceptor` (`src/common/rbac/rbac.module.ts:12`). `AGENT_PHONE_ROLES` includes `team_lead` and `manager` (`src/common/rbac/pii-masking.interceptor.ts:55`). Keys are matched by name (`PHONE_KEY`, line 32), and every phone column in `prisma/schema.prisma` matches it. *(probe: no full number in any TL/MG answer)* | PASS |
| Money stripping for Manager | `MONEY_BLIND_ROLES = {manager}` (`money-visibility.ts:34`), and `stripMoney` runs on every intercepted answer (`pii-masking.interceptor.ts:324`). *(probe: no money key in any Manager answer)* | PASS |
| Answers that skip the interceptor (`@Res()`) | `GET /businesses/:id/agreement` sends the stored HTML raw (`business.controller.ts:113`). `GET /whatsapp/messages/:id/media` is binary. | **BUG, fixed** (agreement, see 4.3) |
| Role guard on every route | `route-guard-coverage.spec.ts` fails the build for a route with no `@RequireRoles`/`@Public`. Every TL/MG controller has a class-level `@RequireRoles` (`team-lead.controller.ts:17`, `team-lead-records.controller.ts:25`, `screens-manager.controller.ts:31`) and per-method ones. | PASS |
| Record scope for a Team Lead on shared routes | `RBAC_MATRIX.team_lead` is `own_team` (`rbac.types.ts`). `RbacGuard.checkRecordScope` places the record from the declared route (`rbac.guard.ts`, `INFERRED_TARGETS`), and `SERVICE_SCOPED_ROUTES` lists the rest. *(probe: every team-B record or list as Team Lead A returned 403/404 or left B out)* | PASS |
| Record scope for a Manager on shared routes | `RBAC_MATRIX.manager` is `scope: 'all'` for job seekers, partners, businesses, vacancies and placements (`rbac.types.ts:43-48`), so the guard returned early. Only `/manager/*` applied the tree (`record-scope.ts`). | **BUG, fixed** (see 4.1) |

## 2. `/team-lead/*` routes

All are in `TeamLeadController` (`src/modules/screens-team-lead/team-lead.controller.ts`) or `TeamLeadRecordsController` (`team-lead-records.controller.ts`). Both are `@RequireRoles('team_lead')` at class and method level and use the global interceptor (masked phones).

| Route | Scope evidence | Money / phones | Verdict |
| --- | --- | --- | --- |
| GET `team`, `today`, `targets`, `targets/plan`, `agents`, `attendance`, `leave`, `reports`, `access` | `TeamLeadScreensService.members()` (`team-lead-screens.service.ts:55`) | Only "₹499" in target labels ("Paid the ₹499 fee…"), which is the price agents quote, not a figure about the company *(probe)* | PASS |
| GET `agents/:id` | `screens.agent` → `requireMember` (`team-lead-screens.service.ts:71,243`) | — | PASS |
| POST `agents/:id/notes` | `requireMember` (`team-lead-checks.service.ts:801-802`). No written warning (asks the Manager). | — | PASS |
| PUT `targets`, POST `targets/reset`, `targets/transfer` | `memberIds(actor)` / `OwnTeam.includes` (`team-lead-targets.service.ts:150-175`) | — | PASS |
| GET `work` | `members()` (`team-lead-checks.service.ts:139-140`) | — | PASS |
| POST `remind` | The agent must be a member (`requireMember`, line 198). `jobSeekerId` is **not** checked against the team (lines 201-203). | The reminder goes to the TL's own agent with the seeker's code and first name. Agents read job seekers city-wide anyway. | **Fixed (4 Dec):** a job seeker outside the team is 404, like an unknown id (`team-lead-checks.service.ts` `remind`, `OwnTeam.includesAny` + `personOwners`). |
| POST `businesses/:id/move` | The account agent and the target must both be in the team (`team-lead-checks.service.ts:232-238`) | — | PASS |
| GET `registrations`, `registrations/:id/selfie`, POST `registrations/:id/check` | `requireTeamSubject` (`team-lead-checks.service.ts:457-488`). Refuses checking one's own registration (line 483). | Selfie as a short-lived link, audited | PASS |
| GET `visits`, `visits/:id/photos`, POST `visits/:id/check` | `requireTeamVisit` (`team-lead-checks.service.ts:703-706`) | Signed links, audited | PASS |
| GET `quality`, POST `quality/:callId/score` | The call's `staffId` must be in the team (`team-lead-checks.service.ts:776-779`) | Checklist text "Explained the ₹499 fee…" | PASS |
| GET `pipeline`, `close-to-refund` | `TeamLeadRecordsService.scope` / `RefundPriorityService.scopeFor` with `money: false` (`refund-priority.service.ts:264-269`) | Counts only | PASS |
| GET `assignees`, POST `assign` | `RecordSectionsService.assign`: own team, or unowned in his city (`record-sections.service.ts:185-196`) | Audited, bell to receiver | PASS |
| GET lists `job-seekers`, `businesses`, `vacancies`, `interviews`, `placements`, `referrals`, `business-checks` | `sectionScope` "My team" / "Not assigned" (`record-section-scope.ts`, `record-scope.ts`). `stripMoney` on every answer (`record-sections.service.ts:58-125`). | Existing `team-lead-records.e2e.spec.ts` asserts no money and no full phone | PASS |
| GET profiles `…/:id`, photos | `viewable` = team ∪ unassigned-in-city. Anything else is 404 (`record-sections.service.ts:62-131`). | — | PASS |

## 3. `/manager/*` routes

`ScreensManagerController` (`src/modules/screens-manager/screens-manager.controller.ts`) is `@RequireRoles('manager')` at class and method level, with `PiiMaskingInterceptor`. Every service loads `ManagerTreeService.load` (`manager-tree.service.ts:73`).

| Route | Scope evidence | Verdict |
| --- | --- | --- |
| GET `overview`, `reports/weekly`, `teams`, `teams/:id`, `agents`, `agents/:id`, `staff`, `attendance`, `login-codes`, `leave` | The tree, plus `tree.person()`, which gives 403 outside the tree (`manager-tree.service.ts` `person`, `manager-people.service.ts:145-248`) | PASS |
| POST `people/:id/notes` | `tree.person` (`manager-people.service.ts:489-498`) | PASS |
| GET/PUT `targets`, PUT `targets/split`, POST `targets/reset`, `targets/transfer`, `targets/copy` | Tree leads/agents only (`manager-targets.service.ts:87-233`) | PASS |
| GET `pipeline`, POST `pipeline/remind`, `pipeline/stuck/:kind/remind` | The agent must be in the tree (`manager-ops.service.ts:224-225, 250-252`) | PASS |
| GET `nav-counts`, `call-center`, `field-ops` | Calls are filtered by tree ids (`manager-ops.service.ts:306`) | PASS |
| GET `flags`, POST `flags/:id/resolve`, `flags/:id/escalate` | Money and bypass flags refused (`manager-ops.service.ts:481-488`) | PASS |
| GET lists and profiles `job-seekers`, `businesses`, `vacancies`, `interviews`, `placements`, `referrals`, photos, `business-checks`, POST `assign` | `ManagerRecordsService.sectionScope` + `RecordSectionsService`. Payments, refunds, payouts, fee and GST sections dropped (`manager-records.service.ts:110-172`), then `stripMoney`. | PASS |

**Was a visibility gap, fixed (Q5, 4 Dec):** `ManagerTreeService.build` leaves deactivated staff out (`manager-tree.service.ts:93`), so a leaver's records dropped out of both sections. `ManagerRecordsService.sectionScope` now takes the whole reporting tree, deactivated people included (`managerTreeIds`); only active people can receive an assignment. `RecordSectionsService` marks such rows `ownerLeft: true` in the job seeker, business and partner lists and on the profile's `assignment`. The web shows "Agent has left" with **Reassign** until someone who is still there takes the record.

## 4. Shared routes the portals call

### 4.1 Manager reads of another tree's records (BUG, fixed)

`RBAC_MATRIX.manager` gives `scope: 'all'` on every record resource (`src/common/rbac/rbac.types.ts:43-48`), and `RbacGuard` returned at `if (roleRule.scope === 'all')`. So a Manager could:

- open another tree's records by typed id or code: GET `/job-seekers/:id`, `/:id/registration-status`; `/businesses/:id`, `/:id/vacancies`, `/:id/introductions`, `/:id/first-hire`, `/:id/agreement`; `/vacancies/:id`, `/:id/shortlist`; `/placements/:id`, `/:id/worker-left`; `/referrals/:id`, `/:id/registration-status`, `/:id/share-link`; and `/screens/call-registration/{job-seekers,businesses,referrals}/:id`, `…/signed-consent` *(probe: all 200 with team B's record)*;
- list every record: GET `/job-seekers` (`job-seeker.service.ts` `findAll`, Team Lead branch only), `/businesses`, `/vacancies`, `/referrals`, `/placements` (`placementListScope` returned `{}` for a Manager), `/interviews`;
- export every placement: GET `/placements/export` (`placement.service.ts` `exportPlacements`, no scope) *(probe)*;
- find every record: GET `/search` (`search.service.ts` `teamIds` returned `null` for everyone but a Team Lead);
- read and listen to every call: GET `/calls/:id`, `/calls/:id/recording`, `/calls?subjectType&subjectId` (`call.service.ts` `canRead`/`canListen`/`visibleStaffIds` returned "all" for a Manager; `CallAccessGuard` lets the Manager through, `call-access.guard.ts:30`).

The Team Lead was already refused on all of these.

**Fix.** One rule, the one `/manager/*` already used: `src/common/rbac/manager-scope.ts` (`managerRecordWheres` = `record-scope.ts` `scopeWheres` over the Manager plus `ReportingScopeService.peopleUnder`). It is applied in these places:

- **Guard:** `RbacGuard` checks a Manager's **read** of a named record against those filters and answers 404 outside them (`rbac.guard.ts:114`, `checkManagerRecords` / `managerSees`).
- **Lists and export:** job seekers (`job-seeker.service.ts:442`), businesses (`business.service.ts:1051`), vacancies (`vacancy.service.ts:663`), partners (`referral.service.ts:347`), placements and their finder (`placement.service.ts:1890`), the placement export (`placement.service.ts:2665`) and interviews (`interview.service.ts:474`).
- **Search:** each type in `/search` (`search.service.ts:118`).
- **Calls:** call read, list and recording (`call.service.ts:822, 905, 921, 933`).

Records with no owner stay visible (rev 182).

Test: `src/common/rbac/role-scope-audit.e2e.spec.ts`, tests 1 to 4. They fail on `main` and pass here.

### 4.2 Payment amounts to Team Leads (and agents) (BUG, fixed)

GET `/job-seekers/:id` returned `payments[]` (amount, UTR, refund fields) to every reader (`job-seeker.service.ts` `findById` includes `payments: true`). GET `/referrals/:id` returned partner payouts the same way (`referral.service.ts` `findById`). *(probe: `tlAA /job-seekers/<A> money=$.payments[0].amount`)*

That broke "Payments: none" for Team Leads, call agents and field agents. Managers were already stripped by the interceptor.

**Fix.** `withoutPaymentAmounts` (`money-visibility.ts`, `PAYMENT_READ_ROLES = {ceo, finance}`) runs `stripMoney` in both controllers (`job-seeker.controller.ts:86`, `referral.controller.ts:98`), the same way `PlacementService.findById` already handled placements. Job salaries stay. No web or Field screen reads these `payments` (grep of `web/src`, `field/`).

Test: `role-scope-audit.e2e.spec.ts` test 5.

### 4.3 Signed agreement HTML to Managers (BUG, fixed)

GET `/businesses/:id/agreement` (`team_lead, manager, ceo`; `business.controller.ts:110-121`) used `@Res()`, so the interceptor never ran. A Manager got the signed text with its rupee amounts ("₹499" first hire). The signed copy's own phone is already masked (`maskAgreementPhone`, `business-agreement.template.ts`).

**Fix.** For a Manager, the controller applies `stripMoney` to the HTML ("₹ (hidden)"), the same as `/legal/acceptance-text/:id` already does through the interceptor. The stored copy and `X-Content-SHA256` are unchanged. Another tree's business gives 404 (4.1).

Test: `role-scope-audit.e2e.spec.ts` test 6.

### 4.4 Other shared routes

| Route | Evidence | Verdict |
| --- | --- | --- |
| `/requests/*` (waiting, open, decided, flags, `:ref`, decide, send-back, forward, overturn) | `RequestsService` view and `canDecide` (`requests.service.ts:319, 381, 422, 447`). Existing e2e coverage. | PASS |
| `/login-codes/pending`, `/without-code`, `/report`, `:id/reveal`, `:id/refuse` | Team Lead: `OwnTeam.includes`. Manager: `personIsUnder`. Nobody reveals their own code (`login-code.service.ts:405-430`). | PASS |
| `/identity/other-id/*` decision, `/identity/:subjects/:id/registration-check` | `OtherIdApprovalService` own-team, another-TL-in-city or Manager-in-city modes (`other-id-approval.service.ts:112-145`) | PASS |
| `/attendance/*` (live, leave, requests, day-type, corrections) | `attendance-requests.service.ts:408-720`, `attendance-days.service.ts:155,194` (tree or team) | PASS |
| `/whatsapp/*` | `visibleWhere` per role (`whatsapp-inbox.service.ts:524, 1069`), listed in `SERVICE_SCOPED_ROUTES` | PASS |
| `/telephony/missed-calls`, `/telephony/callbacks` | Team Lead team / Manager `scope` (`telephony.service.ts:139-167`) | PASS |
| `/review-flags`, `/signup-tracker/{team-lead,manager}` | `review-flag.service.ts:152-206`, `signup-views.service.ts:421` | PASS |
| `/close-to-refund` (T-Work, MG-Pipeline) | `scopeFor` has `money: false` for both (`refund-priority.service.ts:257-269`). Only the CEO's bell carries "₹ at stake" (line 428). | PASS |
| `/notifications`, `/notifications/bell` | Per recipient. For a Manager, any ₹ text is hidden by `stripMoney` (strings too). Money bells in `notification-sources.service.ts:779-937` go to the CEO and Finance. | PASS |
| `/audit-logs` | `auditRowForViewer` (AC-4) and tree / team rows (`manager-access.spec.ts`) | PASS |
| `/legal/acceptances/:type/:id`, `/legal/acceptance-text/:id` | **Fixed (Q3):** a Manager gets 404 for a person outside his tree (`legal.controller.ts` `assertManagerSees`, through `managerSeesRecord`). In the signed copy he sees rupees as "₹ (hidden)" and percentages as "(hidden) %" (`hidePercentInHtml`, text between tags only). The CEO sees the text as signed. | PASS |
| `/businesses/:id/first-hire` | Gives `firstHireFeePaise` (₹499) to Team Leads and agents (`first-hire.controller.ts:25-30`) *(probe)*. It is the price the agent quotes, and `/screens/call-registration/options` `scriptTerms` gives the same figures. | PASS (Q2: decided, the public price; no change) |
| `/screens/call-registration/referral-partners`, `/businesses`, `/records/:code` (pickers) | **Fixed (Q1):** for a Manager they list or open only his tree's records and unowned ones (`screens-call-registration.service.ts` `findReferralPartner`, `searchBusinesses`, `assertCanRead`) | PASS |
| Manager **writes** on another tree's record (pause, close vacancy, hit, add vacancy by phone, account agent …) | **Fixed (Q1):** `RbacGuard.checkManagerRecords` applies to every action, so writes as well as reads are 404 outside his tree (`rbac.guard.ts:114`) | PASS |
| GET `/search` as a Team Lead | Job seekers and partners are matched on `registeredByStaffId` only, so a person *assigned* to the team (rev 194) is not found (`search.service.ts:166, 275`). Not a leak; it shows too little. | RISK |

## 5. Web screens (`web/src`)

| Screen | Evidence | Verdict |
| --- | --- | --- |
| Shared record screens, Manager/TL (`useRecordsPortal`: `ceo` false for both, `screens/ceo/_kit/records.ts:21-29`) | Every company-money render is behind `ceo`: C-JobSeeker activation and refunds (`C-JobSeeker/index.tsx:257, 337`), C-Business "Fees paid", bypass charges and subtitle (`C-Business/index.tsx:161, 212, 405`), C-Placement fee, refund, payouts and joining reward (`C-Placement/index.tsx:105, 137-160, 179-192`), C-Placements fee column and refundable sum (`C-Placements/index.tsx:84, 158-163`), C-Partner earned, due and payouts (`C-Partner/index.tsx:79-197`), C-Referrals earned and payouts due (`C-Referrals/index.tsx:105-131`). Only job salaries (vacancy, seeker, placement salary, guarantee floor) show, as allowed. | PASS |
| List downloads | `canExportLists` (CEO, Manager, Finance; `lib/csv.ts:12`) in `DataTable` and `kit.tsx`. The rows come from the stripped server answer. | PASS |
| C-JobSeeker "Export record" (JSON of the profile) | **Fixed (Q4):** Manager and above only. The file comes from the audited `GET /manager/job-seekers/:id/export` or `GET /ceo/job-seekers/:id/export` (`job_seeker.record_exported`). The Team Lead portal has no export route (404) and the button is hidden for Team Leads. | PASS |
| T-Checks salary column | Vacancy salary and the trade's usual salary only (`T-Checks/index.tsx:273, 311`) | PASS |

## 6. Fixes in this branch

1. `src/common/rbac/manager-scope.ts` (new) and `rbac.guard.ts`: a Manager's read of a named record outside his tree is 404.
2. Manager lists, export, search and calls: `job-seeker.service.ts`, `business.service.ts`, `vacancy.service.ts`, `referral.service.ts`, `placement.service.ts`, `interview.service.ts`, `search.service.ts`, `call.service.ts`.
3. `money-visibility.ts` `withoutPaymentAmounts`, in `job-seeker.controller.ts` and `referral.controller.ts`: no payment amounts for Team Leads and agents.
4. `business.controller.ts`: rupee amounts hidden in the signed agreement for a Manager.
5. Tests: `src/common/rbac/role-scope-audit.e2e.spec.ts` (6 tests, CI e2e). `worker-left.spec.ts`'s guard mock gained `staff.findMany` and `placement.count`, which the Manager check reads.
6. Four older specs asserted the pre-rev-182 behaviour, where a Manager read everything city-wide:
   - `business.spec.ts`: "Manager can read any business";
   - `vacancy.spec.ts`: "Manager can list all vacancies";
   - `phase-6.7-task-1-attribution.spec.ts`: "Manager can list all vacancies city-wide";
   - `calling-screens.spec.ts`: a Manager outside the tree listens to a recording.

   They now assert §7: refused outside the tree, allowed once the agent or Team Lead reports to the Manager.

   Three more specs were adjusted:
   - `referral-team-scope.spec.ts`: "CEO and Managers see every partner" is split into "the CEO sees every partner" and "a Manager sees his teams' partners plus unowned ones", for the list, the profile and the search.
   - `candidate-cards.spec.ts`: the Team Lead now reports to the Manager, so the shortlist's vacancy is in his teams.
   - `screens-call-registration.controller.spec.ts`: its guard mock gained `count` and `staff.findMany`.

   Nothing was skipped or disabled.

No business rule changed. Every fix applies the written §7 rule to a route that skipped it.

Added after the decisions (§7):

7. `rbac.guard.ts`: the Manager tree check covers writes too. `managerSeesRecord` and `hidePercentInHtml` are in `manager-scope.ts`.
8. Call-registration pickers and record lookup are scoped for a Manager.
9. `legal.controller.ts` checks the tree and hides percentages; `business.controller.ts` hides percentages in the signed agreement.
10. New audited `GET /manager/job-seekers/:id/export` and `GET /ceo/job-seekers/:id/export`. `web/src/screens/ceo/C-JobSeeker` hides "Export record" for Team Leads and downloads from these routes.
11. Leavers' records stay in "My team" (`ManagerRecordsService.sectionScope`, `SectionScope.leftStaffIds`, `RecordSectionsService.markLeft`). The web marks them in `_kit/assign.tsx` `AgentLeftCell` and the JobSeekers, C-Businesses and C-Referrals lists.
12. `team-lead-checks.service.ts` `remind`: the job seeker must be in the Team Lead's team.
13. Codex review on #262: `managerRecordWheres` now treats a customer-app sign-up (no registering agent) whose `SignupTracker` was given to an agent as that agent's record. It belongs to the Manager's tree when the agent is in it, and is not "unowned" when the agent is in another tree, the same rule as `/manager/*` (`record-section-scope.ts` `loadOwnership`). Tested in `role-scope-audit.e2e.spec.ts`.

## 7. Decisions (4 Dec 2026, least privilege, decided by the coordinator for Agastya)

All are implemented on this branch, each with a test in `role-scope-audit.e2e.spec.ts` (and web tests in `manager-records.test.tsx`).

- **Q1, Manager writes:** a Manager's writes on records outside his tree (his own teams plus records with no owner yet) are refused the same way as reads (404). That covers pausing a business, closing a vacancy, recording a hit and adding a vacancy by phone. The call-agent pickers he uses when registering by phone list only his tree and unowned records. Code: `RbacGuard` for every action; `screens-call-registration.service.ts` pickers and `records/:code`.
- **Q2, ₹499 on Team Lead screens:** acceptable. It is the public price agents quote. No change.
- **Q3, signed copies:** a Manager sees fee percentages hidden too ("(hidden) %"), as with rupees, on `/legal/acceptance-text/:id` and `/businesses/:id/agreement`. `/legal/acceptances` and `/legal/acceptance-text/:id` are limited to his tree (404 otherwise).
- **Q4, "Export record":** Manager and above only. The server has the audited export routes for the Manager and the CEO and none for the Team Lead; the web hides the button for Team Leads.
- **Q5, leavers:** a deactivated agent's records stay in the Manager's (and Team Lead's) "My team", marked "Agent has left", with Reassign, until reassigned.
- **Open risk fixed:** `POST /team-lead/remind` refuses (404) a job seeker outside the Team Lead's team.

Two items remain open, neither a leak: Team Lead search finds only people the team registered, not people assigned to it (§4.4), and Team Lead lists show an empty extra column where no row has an agent who left.
