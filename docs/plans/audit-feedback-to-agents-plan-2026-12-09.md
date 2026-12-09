# Laboura — Call audit feedback to agents (plan)

Date: Wed 9 Dec 2026. Planning only: no code was written and no PR was opened.
Code read: branch `feat/quality-filters-manager-tab` (`/home/claude/wt-qual2`, on top of `main` `c539b43` plus the default-deny masking commit `6555406`, with the Manager Quality tab still uncommitted there).
Builds on: `quality-audit-plan-2026-12-09.md` and `quality-console-and-in-call-plan-2026-12-09.md` (I read the local copies in `/home/claude`).
For: Agastya. Short lines, phone-readable.

Code freeze: **Thursday 10 Dec, 23:00.** Launch: Monday 14 Dec.
Sizes: **S** = up to half a day of agent work. **M** = about one day. **L** = two days or more.

---

## 0. Summary

1. **Owner decision:** an agent must see the score **and** the comments for every call of his that is audited. Laboura does not email staff, so the feedback is shown **inside the app**. Agents get a bell, a Home card, a "My quality" screen and their own recording.
2. **Already built:** the bell system (`Notification`), the audit form v2 with comments, and coaching notes. An agent can also **already play his own call once it has been audited** (`call.service.ts canListen`, owner decision 9 Dec).
   - What is missing: no screen shows an agent his audits, and the agent gets no bell when one is saved.
3. **A short chat on every audit (owner decision).** Each audit has one message thread. The agent can reply to the auditor's note, and the agent, his Team Lead and the auditor(s) can talk there. The Manager and the CEO can post too. The thread stays open for 7 days after the audit (a setting, default 7), then becomes read-only. No other agent can see it.
4. **Disagreeing (owner decision): a three-way review.** The agent flags the audit with a short reason through his Team Lead. The Team Lead and the auditor are both told. The three talk, in person or in that audit's thread (the same thread as the everyday chat). The auditor keeps or changes the score and writes why. The Manager sees the result. He decides only if the auditor and the Team Lead disagree. The first score always stays in the history.
5. **A critical fail means coaching.** The Team Lead gets a task to coach the agent within 2 working days and writes it down as a coaching note. On the follow-up date, the auditor gets a reminder to audit one more of the agent's calls.
6. **WhatsApp to staff: not now.** No staff WhatsApp number is on file. `callRoutingPhone` is encrypted, used only to route calls, and never sent out. Sending to it would also need a Meta-approved template. A `wa.me` "share" link only works if a person sends it by hand. Later, a WhatsApp nudge *without the score* could be added (section 5).
7. **Laboura Field agents:** their dial-pad calls are never recorded, so most of them will have nothing audited. A field agent call that TeleCMI recorded can be audited. For those, the bell already shows in Laboura Field (FA25). A small read-only screen can come later.
8. **Three kinds of audit on the same form (owner decision):**
   - **Team Lead:** 2 per agent per week.
   - **Quality Auditor:** 3 per agent per week.
   - **Manager:** at least 1 per agent per month (spot check).
   - Each person can change only his own audits.
   - The agent sees every audit, with who did it and which type.
   - A call can be audited by more than one person (owner decision). Every call list shows an **"Audited" badge** (who: Team Lead / Auditor / Manager, and the date), and there is an Audited / Not audited filter. There is no Manager bell when two audits of one call give different scores (section 1a).
9. **Flag window (owner decision):** 48 hours from the moment the audit first became visible to the agent. After that the button is gone. The 48 is a setting, not fixed in code.
10. **Freeze:** nothing from this plan is merged before Thu 23:00 or before launch. The PRs may be **built now on branches** and are merged only after launch and the owner's "ship". PR 1 includes the change to one audit per (call, person).
   - Audits saved from launch day on will show to agents once the screen is live.

---

## 1a. Three kinds of audit and how they combine (owner decision)

| Audit type | Who | Target | Shown to the agent as |
| --- | --- | --- | --- |
| Team Lead audit | His Team Lead | **2 per agent per week** (Mon–Sun IST) | "Team Lead · Suresh" |
| Quality audit | The Quality Auditor of his Manager | **3 per agent per week** | "Quality Auditor · Ramesh" |
| Manager spot check | His Manager | **at least 1 per agent per month** | "Manager spot check · Anil" |
| CEO audit | The CEO (rare) | none | "CEO" |

- **Same form, same score maths** for all four types (`quality.ts` v2).
- **Each person changes only his own audits** (409 for anyone else), and every change needs a reason. The three-way review is the only other way a score changes.
- **Type is stored on the audit** (`auditType`, from the auditor's role at save time). It does not change if he later changes role.
- **Combined score (decided):**
  - My quality shows **one line per type**: average and number of audits this week / month (e.g. "Team Lead 85 (2) · Quality Auditor 78 (3) · Manager 90 (1)").
  - It also shows **one overall average**: every audit in the period counts once, whatever its type. A critical fail counts as 0.
  - The overall number is the one on the Home card, the weekly summary, T-Agents and the pass mark (80).
  - Why a simple average: it is easy to explain, and the auditor naturally weighs most because he does the most audits. (Decided: simple average.)
- **Targets on the screens:**
  - The Team Lead sees his 2/agent/week.
  - The auditor his 3/agent/week.
  - The Manager his 1/agent/month (agents still missing a spot check are listed).
  - Each is counted from `scoredByStaffId` and the audit date.
  - The numbers live in Settings: new nullable `PricingPolicy` columns `qualityTlAuditsPerAgentWeek` (2), `qualityAuditorAuditsPerAgentWeek` (3), `qualityManagerAuditsPerAgentMonth` (1). The defaults are in `quality.ts` until the CEO's Settings screen exists.
  - **Change needed:** `QUALITY_AUDITS_PER_AGENT_WEEK = 3` in `quality.ts` today is the Team Lead's target. It becomes 2 for Team Leads.
- **Audited calls are not blocked (owner decision, replaces "one audit per call"):**
  1. Every call list shows an **"Audited" badge** on calls that already have an audit: who and when, e.g. "Audited · Team Lead · 14 Dec". With two audits it reads "Audited · Team Lead 14 Dec · Auditor 15 Dec". This applies to T-Quality, MG-Quality, the auditor console, the CEO view and the agent's own list.
  2. A filter offers **Audited / Not audited** (and Critical fail). "Not audited" is the default when choosing calls, so people rarely pick the same call by accident.
  3. Another auditor **may** still pick an audited call. Each person saves **his own** audit on it: at most one audit per person per call, and he edits only his own (409 for anyone else's).
  4. **No Manager bell** when two audits of the same call give different scores. The Manager sees both audits in the call's panel if he opens it.
  5. The agent sees each audit separately. **Each audit counts once** in his averages, so a call audited twice counts twice. Targets count audits, not calls.
  6. A re-check after a critical fail should be a different call. The "Not audited" filter helps; it is not enforced.
  7. **Schema change (needs your OK, AGENTS §11):** today `CallQualityScore.callRecordId` is `@unique`, which allows only one audit per call. It must become `@@unique([callRecordId, scoredByStaffId])` plus `@@index([callRecordId])`. No data is lost and no column is dropped or renamed, but it removes a unique rule, so it is not purely additive. Code that assumes one audit per call must change too:
     - `saveAudit` upsert (`where: { callRecordId }` becomes the pair);
     - `callDetail` (returns a list of audits);
     - the call list's `audited` filter and badge (a list);
     - `canListen` (a count of more than 0 still works).

---

## 1. What the agent sees, step by step (plain language)

**Step 1: the bell rings.**
- An auditor (Team Lead, Quality Auditor or Manager) saves an audit of one of his calls.
- His bell shows: *"Your call on Tue 15 Dec, 11:42 was reviewed: 84 / 100 · Good."*
- A critical fail reads: *"Your call on … was reviewed: FAIL. Please read it and talk to your Team Lead."* That one stays in "To do" until he presses "I have read this".
- Tapping the bell opens that review.

**Step 2: a Home card.**
- His Home shows a card: *"Call quality this week: 82 / 100 · 3 reviews · 1 new"*. It has a button: **Open my reviews**.
- A new critical fail adds a red line: *"1 call needs your attention."*

**Step 3: "My quality" (a new tab named **My quality** in the call agent console sidebar; Team Leads get the same tab in their portal for their own audited calls).**
- Top: this week and this month (average score, number of reviews, pass mark 80), plus the last 8 weeks as small numbers or bars.
- Most-missed points for him: *"You most often miss: Repeating details back (B3)."*
- List of his reviews: date, call code, the person's first name, In/Out, score or FAIL, a status (New · Read · Under review · Final) and an **unread messages** count (e.g. "2 new messages").
- He sees **only his own reviews**. There are no other agents' scores and no team ranking.

**Step 4: one review.**
- Every question with his answer: Yes / Partly / No / Not needed, the points, and the group totals.
- Any critical fail, with the auditor's comment.
- "What went well" and "What to do differently".
- The coaching step (talk 1:1, listen together, training, reminder) and the follow-up date.
- **Play my call** (▶): the recording is fetched only when he presses play, and every play is logged. There is no download button.
- Who reviewed it and the type: the name and role, e.g. "Quality Auditor · Ramesh", "Team Lead audit · Suresh" or "Manager spot check · Anil" (owner decision).

**Step 4b: chat on the audit (every audit, owner decision).**
- Under each review there is a short thread. The auditor's note is the first thing in it.
- The agent can reply, e.g. "The person hung up before I could say the notice". His Team Lead and the auditor(s) of that call can answer. The Manager and the CEO can post too.
- Messages are short (500 characters at most), with no phone numbers, and cannot be edited or deleted. Each one is logged.
- When someone posts, the others get a bell: *"New message on your call review"*. The bell never shows the message text.
- The thread is open for **7 days** after the audit (owner decision; a setting, default 7), then read-only. While a formal review is open, it stays open until the review is decided.
- The chat is **not** the formal route. To change a score, the agent uses "I think this score is wrong" (48 hours), and that review uses **the same thread**.

**Step 5: "I have read this".**
- One tap. His Team Lead can see who has read their reviews and who has not.
- It is optional for a normal review. For a critical fail it is **required**: the To-do stays open until he taps it (decided).

**Step 6: "I think this score is wrong" (the three-way review).**
- He writes a short reason (at least 10 characters, no phone numbers). He can do this only **within 48 hours of the audit first becoming visible to him** (owner decision). After that the button is gone and the screen says "The time to ask for a review has ended".
  - The 48 hours is a setting (`PricingPolicy.qualityReviewFlagHours`, default 48; a constant in `quality.ts` until Settings exists).
  - The clock starts at `sharedAt`, the moment he could first see it, not when he first opened it.
- His **Team Lead** and the **auditor** both get a bell: *"Ravi asked for a review of his call audit."*
- The three talk, in person or in **that audit's thread** (the same one used for everyday chat). Everyone in the thread sees it, and the Manager and the CEO can read and post. A line "Review requested: <reason>" is added to the thread.
- He can flag **any** audit, including one his Team Lead wrote.
- Who decides:
  - Normally the **person who wrote the audit**.
  - For a Team Lead's own audit, the **Manager's Quality Auditor** decides (the Manager if there is no auditor yet).
- The decider either:
  - **Keep the score**, with a reason, or
  - **Change it**: edit the answers on the same form and give a reason. The new score replaces the old one in averages. The old score stays visible as "First score: 72".
- The agent gets a bell with the result. The status becomes **Final**. He can flag a review **only once**.
- If the Team Lead does not agree with the auditor's decision, he presses **"Ask the Manager to decide"** within 2 working days. The Manager reads the thread and listens to the call, then keeps or sets the final score, with a reason.
- **The Manager always sees the outcome** as an info bell, and on his Quality tab.
- If nobody acts: after 2 working days the auditor gets a reminder. After 4, the Manager gets a To-do.

**Step 7: coaching after a critical fail.**
- His Team Lead gets a To-do: *"Coach Ravi on his failed call (no recording notice) by Thu."*
- The Team Lead writes down what they discussed. The agent sees that note under the review.
- On the follow-up date (default +7 days), the auditor is reminded to audit one more of his calls. That audit shows "Re-check" in the list.

**Step 8: weekly and monthly summary.**
- **Every Monday morning**, a bell: *"Last week: 3 reviews, average 82 (pass 80). Most missed: B3. 0 fails."*
- **On the 1st of each month**, the same for the whole month.
- Both also sit at the top of My quality.

**What the Team Lead is told.**
- An info bell for every audit of one of his agents (by the auditor or the Manager).
- A To-do for coaching after every critical fail.
- A bell for each review request, a place in the thread, and the result.
- On T-Quality, per agent: new / read / under review counts, and the date he last read a review.

**What the Manager is told.**
- Critical fails, as today (`call_flagged`, MG-Flags).
- An info bell with every review outcome.
- A To-do only when the Team Lead and the auditor disagree (tie-break), or when a review has waited 4 working days.
- A To-do to decide a review of a Team Lead's own audit, but only while his tree has no Quality Auditor.
- **No bell when audit types disagree.** On MG-Quality he has a quiet **side-by-side view** (owner decision): for each agent, and for each Team Lead's team, the average score and count **per audit type** (Team Lead / Auditor / Manager) for the chosen week or month, next to the overall average. Example: "Ravi: Team Lead 92 (2) · Auditor 74 (3) · Manager 80 (1) · Overall 81". A big gap is shown only as the plain numbers: no colour alarm and no bell. It helps him spot a Team Lead who scores too kindly or too harshly.
- On MG-Quality: open reviews, outcomes this month, and how often each auditor's score was changed (a fairness check).

---

## 2. Rules (server-enforced, not hidden buttons)

| Rule | How |
| --- | --- |
| Agent sees only his own | `/me/quality*` reads `CallQualityScore.staffId = actor.id` only. Another person's audit gives **404**. No list of other agents and no team averages for agents |
| Who sees an audit, its thread and any review | The agent, his Team Lead (`OwnTeam`), every auditor who audited that call, the Quality Auditor of that Manager (when he decides a review), the Manager (`managerTreeIds`) and the CEO. Anyone else gets 404. **Agents never see other agents' audits or threads** |
| Who may post in a thread | The agent, his Team Lead, any auditor who audited that call, the Manager (own tree) and the CEO. Others get 403/404. Posting is allowed until `sharedAt + qualityThreadOpenDays` (default 7, a setting), or longer while a review on that audit is open. After that: 409 `THREAD_CLOSED`, and the screen shows it read-only |
| Message rules | Text, 1–500 characters. 10+ digits are refused (`containsPhoneNumber`). No edit and no delete. Each message is audit-logged as `quality.audit_message` with the audit id and length only, never the text |
| Auditor and Team Lead stay in their Manager's tree | The Quality Auditor's scope is `managerTreeIds(auditor.reportsToId)` minus the Manager and himself, worked out live (console plan 2.1). A Team Lead's scope is `OwnTeam` |
| Phone numbers | Last 4 only below the CEO (`phonesOf`, default-deny masking `6555406`). Comments, reasons and thread messages with 10+ digits are refused (`containsPhoneNumber`). The agent's own call note is masked before it is shown |
| No money | Audits hold no rupee figures. Money stripping still applies through `money-visibility.ts` |
| Recording | Agent: his own call, only once it is audited (exists). Field agent: add the same branch when field audits exist. Every link is audited as `call.recording.listened`, and is fetched only on ▶. No download |
| No self-review | The auditor decides the review. The Manager is the tie-break (the CEO if the Manager wrote the audit). Nobody decides a review of his own call |
| History kept | Every score change writes a revision row (old answers, score, who, why) and an audit-log row with before/after. The first score is never overwritten |
| One review per audit | A second flag gives 409. A flag is allowed only until `sharedAt + qualityReviewFlagHours` (48, a setting). After that the server refuses (409 `REVIEW_WINDOW_ENDED`) and the screen hides the button |
| Own audits only | Only the author edits an audit (409 for others); `scoredByStaffId` is never overwritten. One exception: the reviewer's or the Manager's decision inside a review, stored as a revision |
| Any audit can be flagged | Team Lead, Auditor, Manager or CEO audits, all within the 48-hour window. Who decides: the auditor decides his own audits; a Team Lead's audit goes to the Manager's Quality Auditor (else the Manager); a Manager's audit is decided by the Manager with the CEO as tie-break; a CEO audit is decided by the CEO |
| Who decides is worked out live | From `auditType` and the reporting line when the review opens (`reviewerOf(audit)`), stored on the review as `deciderStaffId`, and checked again on every request |
| Side-by-side averages | Manager (own tree) and CEO only. Never shown to agents, Team Leads or the auditor. No bell |
| Respectful wording | Buttons read "I have read this" and "I think this score is wrong — ask for a review". Nothing says "dispute" or "appeal" to the agent |
| Audit trail | Shared, read (opened), acknowledged, message posted, review asked, decided, escalated, Manager decision: each is an audit row with no personal data |
| Export | None for agents, Team Leads or the auditor (AGENTS §7) |

**Who joins the three-way review when roles overlap:**
- Normal case: the agent, his Team Lead and the auditor who wrote the audit (the Quality Auditor, or the Manager on a spot check).
- **The Team Lead wrote the audit himself (owner decision):** the agent may flag **any** audit, including his Team Lead's own.
  - The **Quality Auditor of that Manager reviews it**: he is told, joins the thread, and decides keep or change with a reason. If no auditor exists yet (before the role ships), the **Manager** does this.
  - The Team Lead stays in the audit's thread as its author.
  - If the Team Lead disagrees with the reviewer's decision, the **Manager** breaks the tie. If the Manager was the reviewer, his decision is final, and the CEO only reads it.
  - A change made by the reviewer is the one allowed exception to "each person edits only his own audit". It is stored as a revision with `source = 'review_auditor'` (or `'review_manager'`) and the reviewer's name. The Team Lead's first score stays in the history.
- **The audited person is a Team Lead:** the auditor and the Manager act as the Team Lead side.
- **The Manager wrote the audit:** the tie-break goes to the CEO.

---

## 3. What exists today and is reused

| Need | Already there | Reuse |
| --- | --- | --- |
| Bell | `Notification` table, `NotificationService.open/clear/syncSubject`, closed kind list and links per role (`notification.constants.ts`), bell in `AppShell` / `NotificationBell`, Laboura Field FA25 | Add kinds; links to `/call-agent/quality/:id`; field_agent link `''` (FA25 shows the text) |
| "To do" vs "For your info" | `INFORMATIONAL_KINDS`, info expires after 7 days | Shared audit = info; critical fail = To-do, cleared on acknowledge |
| Audit data | `CallQualityScore`: answers, criticalFails, criticalNotes, strengths, note, coachingAction, followUpOn, formVersion | Add only status and time columns (section 4) |
| Form text and score maths | `quality.ts` (`qualityForm`, `scoreAudit`, `bandOf`, `containsPhoneNumber`) | The agent screen uses the same form definition |
| Play own call | `canListen` call_agent branch + `GET /calls/:id/recording` | As is |
| Coaching | `StaffCoachingNote` (note / written_warning), `POST /team-lead/agents/:id/notes` | Add a nullable `callQualityScoreId` and the kind `quality_coaching`. Agents see **only** quality coaching notes linked to their reviews, never warnings or other notes (decided) |
| Requests with routing and escalation | `StaffRequest` + `requests-routing.ts` (Team Lead → Manager → CEO, 24/48 h) | **Not reused for the decision:** here the auditor decides and the Manager only breaks ties, which `routeStaffRequest` cannot express. Reused: the 24/48-hour placement idea, the "decided" bell pattern and the "Decided" list look |
| Flags to the Manager | `call_flagged` review flag on a critical fail (`saveAudit`) | Unchanged |
| Weekly cadence | `weekly_report` job (Monday) | Add the agent summary next to it, as its own job (AGENTS §9a recipe) |
| Scope helpers | `OwnTeam`, `managerTreeIds`, the console plan's `auditableStaffIds(actor)` | Same helper for "who may see / join this review" |
| Manager Quality tab | `manager-quality.controller.ts` (in progress on `wt-qual2`) | Add the reviews list there |

**Not found:** no staff push, SMS or WhatsApp channel exists (push code is customer-only, in `customer-notification`). The bell is the only staff channel, so this plan uses it.

---

## 4. Technical plan

### 4.1 Tables (additive only: new nullable columns and new tables)

**A. `CallQualityScore`: new columns**

| Column | Type | Why |
| --- | --- | --- |
| `sharedAt` | DateTime? | When the agent could first see it; the 48-hour flag window counts from here. Set on save. Audits saved before the agent screen (PR 4) goes live get `sharedAt` = the time PR 4 is released, so their 48 hours start when the agent can actually see them |
| `auditType` | String? | `team_lead` · `quality_auditor` · `manager` · `ceo`, from the auditor's role at save time (backfill from the auditor's current role) |
| `firstSeenAt` | DateTime? | First time the agent opened it |
| `acknowledgedAt` | DateTime? | "I have read this" |
| `reviewStatus` | String? | null · `requested` · `with_manager` · `kept` · `changed` |
| `originalScore` | Int? | Score before the first change (also in revisions) |
| `revision` | Int @default(1) | Goes up by 1 on each change |
| `isRecheck` | Boolean @default(false) | Audit done as the follow-up after a critical fail |

Note (threads): every audit has its own thread from the moment it is saved, with or without a review.

Note: replaces the console plan's "one audit per call". Now it is one audit **per person** per call, and each person edits only his own. A change made through a review is an edit by that same auditor, or the Manager's tie-break, with a reason. Each audit has its own review, if one is asked for.

**B. New `CallQualityRevision`** (the history; never updated or deleted)
`id, callQualityScoreId, revision, answers Json, criticalFails String[], criticalNotes Json?, score Int, changedByStaffId, changedByRole, reason String, source ('edit' | 'review_auditor' | 'review_manager'), createdAt`. Index `(callQualityScoreId, revision)` unique.

**C. New `CallQualityReview`** (one per audit at most)
`id, callQualityScoreId @unique, agentStaffId, teamLeadStaffId?, auditorStaffId, reason, status ('open' | 'decided' | 'with_manager' | 'closed'), auditorDecision ('kept' | 'changed')?, auditorReason?, auditorDecidedAt?, teamLeadAgrees Boolean?, escalatedAt?, escalatedByStaffId?, managerStaffId?, managerDecision?, managerReason?, managerDecidedAt?, createdAt, updatedAt`. Indexes `(agentStaffId)`, `(auditorStaffId, status)`, `(teamLeadStaffId, status)`.
- Access is checked **live** from the reporting line on every request.

**D. New `CallQualityAuditMessage`** (one thread per audit; it exists without any review)
`id, callQualityScoreId, authorStaffId, authorRole, text (≤ 500, no 10-digit numbers), kind ('message' | 'review_requested' | 'review_decided' | 'escalated' | 'manager_decided'), createdAt`. Index `(callQualityScoreId, createdAt)`. No edits or deletes (audited).
- The review steps add a system line to the same thread (the `kind` values other than `message`), so the whole story is in one place.

**D2. New `CallQualityThreadRead`** (for unread counts)
`callQualityScoreId, staffId, lastReadAt`, unique on the pair. Set when the person opens the audit. Unread = messages by others after `lastReadAt`.

**E. `StaffCoachingNote`: new column** `callQualityScoreId String?` (indexed), plus the kind `quality_coaching` (text column, no enum).

**F. Retention:** these rows hold no phone number and no recording. Keep them while the person is employed + 1 year (decided; lawyer to confirm). A clean-up job is added to the retention sweep in a later PR. Recordings are still deleted at 1 year, after which ▶ shows "Recording deleted after 1 year".

**G. Settings (new nullable `PricingPolicy` columns; defaults in `quality.ts` until the CEO's Settings screen has them)**

| Setting | Default | Used for |
| --- | --- | --- |
| `qualityReviewFlagHours` | 48 | How long after `sharedAt` the agent may ask for a formal review |
| `qualityThreadOpenDays` | **7** | How long after `sharedAt` the audit's chat accepts messages (longer while a review is open) |
| `qualityTlAuditsPerAgentWeek` | 2 | Team Lead target |
| `qualityAuditorAuditsPerAgentWeek` | 3 | Quality Auditor target |
| `qualityManagerAuditsPerAgentMonth` | 1 | Manager spot-check target (a CEO audit counts) |

Changing a setting is CEO only and audited, as with other `PricingPolicy` fields. A change applies at once to open windows: the server always computes the window from the current setting.

### 4.2 Routes

**Agent** (`@RequireRoles('call_agent', 'field_agent')`; Team Leads get the same data under their portal, see PR 8)

| Method | Path | Does |
| --- | --- | --- |
| GET | `/me/quality?month=` | Own shared audits (newest first, 50 a page) with `unreadMessages` per audit and in total, week and month averages, last 8 weeks, most-missed keys, counts by status |
| GET | `/me/quality/:auditId` | One audit: form, answers, comments, critical items, coaching action and follow-up, linked quality coaching notes, review, thread (`threadOpenUntil`, `canPost`), revisions (score only), `canPlay`. Sets `firstSeenAt` and `lastReadAt`, and clears the info and message bells for that audit |
| POST | `/me/quality/:auditId/messages` | `{ text }`. Own audit only, while the thread is open. Rings the other participants |
| POST | `/me/quality/:auditId/acknowledge` | Sets `acknowledgedAt` once and clears the critical To-do. A repeat does nothing |
| POST | `/me/quality/:auditId/review` | `{ reason }`. Only until `sharedAt` + `qualityReviewFlagHours` (48), once. The detail answer carries `reviewOpenUntil` so the screen can hide the button. Creates `CallQualityReview` and rings the Team Lead and the auditor |
| GET | `/calls/:id/recording` | Exists (call_agent own audited). Add a field_agent branch in PR 9 |

**Auditor, Team Lead, Manager, CEO** (one shared service; roles `team_lead`, `quality_auditor` once it exists, `manager`, `ceo`)

| Method | Path | Does |
| --- | --- | --- |
| GET | `/quality/reviews?status=` | Reviews I am part of, or in my scope (Manager: his tree; CEO: all) |
| GET | `/quality/reviews/:id` | Audit + thread + revisions |
| GET | `/quality/audits/:auditId/messages` | The thread, for the Team Lead, the call's auditors, the Manager and the CEO in scope. Sets `lastReadAt` |
| POST | `/quality/audits/:auditId/messages` | `{ text }`, same rules. Rings the other participants |
| POST | `/quality/reviews/:id/decide` | **Auditor only:** `{ decision: 'kept' }` or `{ decision: 'changed', answers, criticalFails, criticalNotes, reason }`. Writes a revision, updates the score and rings everyone |
| POST | `/quality/reviews/:id/escalate` | **Team Lead only**, within 2 working days of the decision: `{ reason }` sends it to the Manager |
| POST | `/manager/quality/reviews/:id/decide` | Manager (the CEO when the Manager was the auditor): keep the auditor's result or set the final answers, with a reason |
| POST | `/team-lead/agents/:id/notes` | Exists. Accepts `callQualityScoreId` and kind `quality_coaching`, and clears the coaching To-do |

**Changes to existing code**
- `saveAudit` (moving to the shared `QualityService` per the console plan): sets `sharedAt`, writes a `CallQualityRevision` on every edit, and opens the bells (4.3). On a critical fail it also opens the coaching To-do. It refuses edits while a review is open (409 "Decide the review instead").
- `team-lead-screens` agent page: add read / under review counts per agent.

### 4.3 Bell kinds (added to `NOTIFICATION_KINDS`, with links and actions)

| Kind | To | Type | Link | Clears when |
| --- | --- | --- | --- | --- |
| `quality_audit_shared` | agent | info | `call_agent: 'quality/:id'`, `field_agent: ''`, `team_lead: 'my-quality/:id'` | opened / Got it / 7 days |
| `quality_audit_failed` | agent | To-do "Read your review" | same | acknowledged |
| `quality_agent_audited` | Team Lead | info | `team_lead: 'quality?agent=:staffId'` | seen |
| `quality_coaching_due` | Team Lead | To-do "Coach the agent" | `team_lead: 'agents/:staffId'` | a linked `quality_coaching` note is saved |
| `quality_recheck_due` | auditor (Team Lead / auditor / Manager) | To-do "Audit a re-check" | quality call list for that agent | an `isRecheck` audit of that agent is saved |
| `quality_review_requested` | Team Lead + auditor | To-do (auditor), info (Team Lead) | review page | decided |
| `quality_audit_message` | the other thread participants (never the author) | info, title only ("New message on a call review"), **no message text** | `call_agent: 'quality/:id'`, `team_lead: 'quality/audits/:id'` (own: `my-quality/:id`), `manager: 'quality/audits/:id'`, `ceo: 'quality/audits/:id'`, `field_agent: ''` | the audit is opened (one open bell per person per audit, via `openKey`) |
| `quality_review_decided` | agent, Team Lead, Manager | info | review page | seen |
| `quality_review_tiebreak` | Manager (CEO) | To-do "Decide the review" | `manager: 'quality/reviews/:id'` | Manager decides |
| `quality_weekly_summary` | agent (and Team Lead for own calls) | info | `quality` | seen / 7 days |

- The bell text carries the score and band only. Comments are never in bell text.
- No money kinds.
- `quality_auditor` gets a `PORTAL_ROOT` entry `/quality` when the role ships. Until then his column in the links table is empty.

### 4.4 Screens

| Screen | Where | Notes |
| --- | --- | --- |
| **CA-MyQuality** (list + summary) | `web/src/screens/call-agent/CA-MyQuality/`, sidebar tab named **"My quality"** in `callAgentSidebar` | Phone-first layout. Unread message count per row and on the sidebar badge. No other agents' data |
| **CA-QualityReview** (one review) | `/call-agent/quality/:id` | Read-only form (reuses the T-Quality form component in read-only mode), ▶ player (link on press, a new link after 5 min), read button, review button, and the **audit thread** (reply box while open, "Closed on <date>" after) |
| **CA03-Home card** | `CA03-Home` | One `GET /me/quality?summary=1` call |
| **T-Quality additions** | Agent row: New / Read / Under review; review panel with thread, plus "Agree" / "Ask the Manager" | Team Lead |
| **T-MyQuality** | Team Lead portal, sidebar tab named **"My quality"**, the same screens on `/me/quality` | A Team Lead's own audited calls (by the auditor or Manager), with the thread |
| **Thread in auditor views** | T-Quality, MG-Quality, the auditor console and CEO call panels: the thread under each audit, with unread counts on the call list | Reuses one `AuditThread` component |
| **Q console reviews** | `/quality/reviews` in the auditor console (console plan, week 1) | Decide keep / change |
| **MG-Quality reviews** | Tab "Reviews": open, tie-breaks, outcomes, "score changed %" per auditor | Manager |
| **MG-Quality "By audit type"** | A table with one row per agent, grouped under each Team Lead, plus a row per Team Lead's team. Columns: Team Lead avg (n), Auditor avg (n), Manager avg (n), Overall. Date range as on the board. Data from `GET /manager/quality/by-type?from&to` (own tree; CEO: `GET /ceo/quality/by-type`, all). Read-only, no bell, no export | Manager, CEO |
| **Laboura Field** | FA25 shows the bell text. Later: FA-MyQuality, read-only, no ▶ until the field branch | Only when field audits exist |

### 4.5 Tests (AGENTS §9: denial tests are required)

- **Scope:**
  - Agent A opens agent B's audit → 404.
  - Agent A opens his own unshared audit → 404.
  - A Team Lead opens another team's review → 404.
  - An auditor of Manager 1 opens a review in Manager 2's tree → 404.
  - Finance → 403 on all quality routes. A field agent → 403 on `/quality/reviews/*` decide.
- **Review flow:**
  - Flag only once (409).
  - Flag window: allowed at 47 h 59 m after `sharedAt`, refused at 48 h 00 m (injectable clock). Counted from `sharedAt`, not `firstSeenAt`. Changing the setting changes the window.
- **Flagging a Team Lead's audit:** the agent flags it (201). The decider is the Manager's Quality Auditor, or the Manager when there is no auditor. The Team Lead cannot decide his own audit (403). A reviewer's change is stored as a revision and the Team Lead's first score is kept. The Team Lead escalates → the Manager decides.
- **By-type view:** a Manager sees only his tree (another tree's agent is missing; `?staffId=` from another tree gives 404). A Team Lead, the auditor, an agent and Finance → 403. The averages per type are correct, and a critical fail counts as 0. No notification rows are created.
- **Audit types and own-only edits:**
  - `auditType` is saved from the role.
  - Team Lead A edits the auditor's audit → 409. The auditor edits the Team Lead's → 409.
  - A second person audits an already-audited call → allowed (201). Both audits show in the badge and in the agent's list, and both count in the averages.
  - The same person audits the same call again → it updates his own audit (with a reason) and never creates a second row. Two racing saves hit the unique rule.
  - The badge lists every audit (who and date). The Audited / Not audited filter is correct.
  - No Manager bell is created when two audits of a call differ.
  - Per-type and overall averages are correct (a critical fail = 0).
  - Targets: Team Lead 2/week, auditor 3/week, Manager 1/month, with IST week and month edges.
  - Only the auditor decides (the Team Lead → 403, the agent → 403).
  - Only the Team Lead escalates, and only within 2 working days.
  - The Manager decides only when escalated. The CEO decides when the Manager was the auditor.
  - A change writes a revision. `originalScore` is kept. Averages use the new score.
  - The audit log has before/after with no personal data.
  - Overlapping roles: the Team Lead is the auditor → the Quality Auditor or Manager is the second voice.
- **Audit thread:**
  - The agent posts on his own audit (201). On another agent's audit → 404. A thread that never had a review works.
  - The Team Lead of another team → 404. An auditor who did not audit that call and is not deciding a review → 403. Finance → 403.
  - The Manager in his tree and the CEO may post. A Manager from another tree → 404.
  - Text over 500 characters → 400; with a 10-digit number → 400. There is no edit or delete route.
  - The thread is open at 6 days 23:59 after `sharedAt`, closed at 7 days 00:00 (409 `THREAD_CLOSED`, injectable clock). With the setting changed to e.g. 3, it closes at 3 days. It stays open while a review is open. Changing the setting changes the window.
  - Bell `quality_audit_message` goes to every participant except the author. Its title has no message text. One open bell per person per audit.
  - Unread counts go up for others and drop to 0 when the audit is opened.
  - The audit-log row has the length only, not the text.
  - Review steps add system lines to the same thread.
- **Bells:** each kind goes to the right person. Critical fail To-do cleared on acknowledge. Coaching To-do cleared by a linked note. Re-check To-do cleared by an `isRecheck` audit. A repeat save does not duplicate (openKey).
- **Privacy:**
  - A comment or reason with a 10-digit number → 400.
  - The agent's note is masked in the agent view.
  - Bell text holds no comment.
  - Loop over every role: only CEO responses carry full numbers (default-deny masking test exists, extend it to the new routes).
- **Recording:** an agent plays his own audited call (200 + audit row), his own unaudited call (403), another agent's (403).
- **Summary job:** Monday counts the IST Monday–Sunday week; the 1st counts the IST month; runs twice → one bell.
- **Web:** list, review, ▶ asks for a link only on press, read button, review flow; and a click-through as agent, Team Lead, Manager and CEO (your testing rule).

### 4.6 Small PRs (Sonnet-sized, in order)

| PR | What | Size | Depends on |
| --- | --- | --- | --- |
| 1 | Migration 4.1 A–E (incl. `auditType`) + `PricingPolicy` columns `qualityReviewFlagHours`, `qualityThreadOpenDays` (default 7), `qualityTlAuditsPerAgentWeek`, `qualityAuditorAuditsPerAgentWeek`, `qualityManagerAuditsPerAgentMonth` + `sharedAt` backfill + unique rule `callRecordId` → (`callRecordId`, `scoredByStaffId`) (owner approved) + `saveAudit` / `callDetail` / filter changed to a list of audits + "Audited" badge data (who, type, date) on every call-list answer + own-audit-only edit (409) + Team Lead target 3 → 2 + revision written on every `saveAudit` edit + refuse edit during an open review | S | — |
| 2 | `/me/quality` list, detail, acknowledge + RBAC denial tests + masking of the agent note | M | 1 |
| 3 | Bell kinds 4.3 (shared, failed, TL audited, coaching due, re-check due) wired into `saveAudit` and coaching notes | S | 1 |
| 3b | **Audit thread API:** `CallQualityAuditMessage` + `CallQualityThreadRead` (tables come in PR 1), `/me/quality/:id/messages`, `/quality/audits/:id/messages`, open-window rule (`qualityThreadOpenDays`), `quality_audit_message` bell, unread counts in `/me/quality` + thread tests | S–M | 1, 2 |
| 4 | Web: **"My quality"** tab in the call agent sidebar, CA-MyQuality (with unread counts), CA-QualityReview (read-only form, ▶, read button, **audit thread with reply box**), Home card | M | 2, 3, 3b |
| 5 | Three-way review API: request (posts a system line in the audit thread; uses the same thread, no separate comments), auditor decide, TL escalate, Manager / CEO tie-break, review bells, 2/4-working-day reminders (on the 5-minute notification sweep) + tests | M | 2, 3 |
| 6 | Web: review buttons and states for the agent (the thread is already in PR 4); review panel + the `AuditThread` component on T-Quality and MG-Quality "Reviews" tab (base-path prop from the console plan); "Audited" badge (who and date, several audits) and Audited / Not audited filter on every call list; the call panel lists every audit, with others' audits read-only | M | 5 (badge part needs only 1) |
| 6b | MG-Quality "By audit type" (API + table) and the CEO version, read-only + RBAC tests | S | 1 |
| 7 | Weekly + monthly summary job (AGENTS §9a recipe) + summary block on My quality | S | 2 |
| 8 | Team Lead **"My quality"** sidebar tab (own audited calls, with the thread) on the same routes and screens | S | 4 |
| 9 (later) | Laboura Field: read-only "My call reviews" + `canListen` field_agent branch (own audited call) | S–M | 2; only if field audits happen |
| later | Quality Auditor console reviews page (part of the auditor-role PR in the console plan); WhatsApp nudge (section 5) | — | auditor role, owner decisions |

### 4.7 Freeze line

- **Before Thu 23:00:** nothing from this plan (decided: no PR 0).
- **Owner decision (9 Dec):** the agent screens may be **built now on branches**, but **nothing is merged** until after launch **and** the owner says "ship". So the freeze rule is unchanged: nothing from this plan reaches `main` before Thu 23:00, or before launch.
- PRs 1–9 are built in that order on their own branches (each based on the previous one, as the PR list shows). Each must have green tests and a browser click-through before the owner's "ship".
- **Suggested order after launch:** week 1: PRs 1–4 (agents see everything and can mark read). Week 2: PRs 5–7 (review and summaries). Then PRs 8–9.
- **Until PR 4:** Team Leads tell agents their scores in person. The agent can already play an audited call if he is given its call page.

---

## 5. WhatsApp to staff (checked)

- **No staff WhatsApp number exists.** `Staff` has `email` (optional, not used for messages) and `callRoutingPhone`: AES-encrypted, "never selected into an API response", used to route calls. Using it for messages is a new purpose, so ask staff first.
- Laboura's WhatsApp is the business API. Every message to someone outside a 24-hour chat needs a **Meta-approved template**. Staff never write to that number, so every message would be a template.
- `wa.me` links (used today to share a temporary password) only open WhatsApp on the sender's own phone. A person must send each one, so they cannot be automatic.
- **Recommendation:** no WhatsApp before launch. Later, if wanted, add:
  - a "staff WhatsApp number + consent" field (additive);
  - one utility template, *"You have a new call review in the Laboura console. Please open it today."*, with **no score and no comments**;
  - sending only for critical fails or unread reviews older than 2 days.
  - Size M. This adds a template and a staff opt-in.

---

## 6. Decisions (all DECIDED, 9 Dec 2026, by the owner or the coordinator on his behalf)

| # | Topic | Decision |
| --- | --- | --- |
| 1 | Flag window and escalation | The agent may flag an audit until 48 hours after it first became visible to him (`PricingPolicy.qualityReviewFlagHours`, a setting). The Team Lead may send a review to the Manager within **2 working days** of the decision |
| 2 | Which audits can be flagged | **Any** audit. A Team Lead's own audit is decided by the Manager's Quality Auditor, or the Manager if there is no auditor. MG-Quality has a quiet side-by-side view by audit type, with no bell |
| 3 | Bells | A bell for **every** audit |
| 4 | Who audited | The agent sees the auditor's name and the audit type |
| 5 | Coaching notes | Agents see **only** coaching notes linked to their reviews. Warnings and other notes stay hidden |
| 6 | Retention | Audits, revisions, reviews and thread messages are kept **while the person is employed, plus 1 year**. The lawyer is to confirm. Recordings are still deleted at 1 year |
| 7 | "I have read this" | Required **only for critical fails** (a To-do until tapped). Optional otherwise |
| 8 | Laboura Field | A read-only screen comes **later**, once field calls can be audited (masked calling). Until then, only the FA25 bell |
| 9 | Before the freeze | **Nothing merged before Thu 10 Dec 23:00.** No PR 0. Branches may be built now and merged only after launch and the owner's "ship" |
| 13 | Chat on every audit | One thread per audit (agent, his Team Lead, the call's auditors, Manager, CEO). 500 characters, no phone numbers, no edit or delete, audited. Bell with no text. Unread counts on My quality. Open **7 days** after the audit (`qualityThreadOpenDays`, a setting, default 7), then read-only. Flagging stays the formal 48-hour route and uses the same thread |
| 15 | Chat open period | **7 days** after the audit, then read-only (`PricingPolicy.qualityThreadOpenDays`, default 7). Replaces the 14 days proposed earlier |
| 14 | Tab name | **"My quality"**, in the call agent console sidebar and the Team Lead portal (for his own audits) |
| 10 | Overall score | A **simple average of all audits** in the period. A critical fail counts as 0 |
| 11 | Manager's monthly spot check | A **CEO audit** of that agent counts toward the Manager's 1 per agent per month |
| 12 | Several audits per call | **Yes.** The unique rule changes to one audit per (call, person), delivered in **PR 1 after the freeze** |
| — | Audit types and targets | Team Lead 2 per agent per week, Quality Auditor 3 per agent per week, Manager at least 1 per agent per month. Each person edits only his own audits. Audited calls get an "Audited" badge and are not blocked. No Manager bell on score differences |

Still to confirm outside this plan: the retention period, with the lawyer. The staff handbook or contract should also mention that calls are audited and that agents can play their own audited recordings.

---

## 7. What I checked and did not

**Checked:**
- `AGENTS.md` (masking §7, export rule, audit, recordings, attendance, owner-keeps-contact)
- Both quality plans (local copies)
- `quality.ts`, `team-lead-quality.service.ts` (`AUDITABLE_ROLES`), `manager-quality.controller.ts` (uncommitted)
- `call.service.ts canListen` (the agent may play his own audited call)
- Prisma `CallQualityScore`, `StaffCoachingNote`, `StaffRequest`, `Notification`, `Staff` (`callRoutingPhone`, `email`)
- `notification.constants.ts` (kinds, info vs To-do, links, roles), `notification.service.ts`/controller (roles include call_agent and field_agent)
- `requests.constants.ts` and `requests-routing.ts`
- Default-deny masking spec (lists `quality_auditor`)
- `wa.me` use in `staffAccess.tsx`
- Call agent screen list, `AppShell` bell, Laboura Field FA25
- Push code: customer-only

**Not checked:**
- Did not run the app or tests.
- Did not read the project copies of the two quality docs (no Projects tool in this session). I used the local files of the same names.
- Did not read `CA03-Home` in detail or the Field FA25 code line by line.
- Did not read the weekly-report job.
- The working-day counting helper for the review windows is to be confirmed. Leave and claims have 24/48-hour helpers; a working-day one may need adding.
- All open points were decided on 9 Dec (section 6). The retention period still needs the lawyer. Nothing here is legal advice. Telling staff about recording playback and quality scoring may belong in the staff handbook or contract.
