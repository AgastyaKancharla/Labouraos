# Laboura — Team Lead call quality (audit) plan

Date: Wed 9 Dec 2026. Read-only. Code read: `main` at `74fc987`.
For: Agastya. Short lines, phone-readable.

---

## 1. Summary

1. A basic quality tab already exists (T-Quality). It shows the last 7 days of recorded calls, a player, and a 6-tick checklist. Every tick counts the same.
2. It has no agent list with call counts, no filters, no critical (auto-fail) items, and nothing for the agent to see. It has no Manager roll-up and no way to edit the questions.
3. Two checklist lines are wrong for Laboura: "asked for recording consent" (the rule is to *say the notice*) and "explained ₹499" (this fails every business call).
4. Only outgoing calls have recordings. Incoming recordings are not copied until you decide (TeleCMI note D1). Field dial-pad calls never have one.
5. TeleCMI does not play the "This call is recorded" notice on outgoing calls, so the agent must say it. The audit should check this first.
6. Proposal: one audit form with 17 weighted questions (100 points) and 9 critical fails. Answers are Yes / Partly / No / Not needed. The CEO can edit the questions later in Settings.
7. Screens: team summary, then an agent page with filters, then the call list (play, length, time, in/out, outcome, last 4 digits), then the audit form under the call.
8. Before Thursday 23:00: new form plus agent counts plus call list, no new screens beyond T-Quality (size M). The agent's view, acknowledge and dispute come in week 1. Manager and CEO roll-ups and calibration come in month 1.
9. Sampling: 3 audited calls per agent per week (2 random, 1 targeted), 5 a week for new agents in their first 2 weeks.
10. 10 questions for you in section 8. The most urgent: is a missed recording notice an auto-fail?

---

## 2. What exists today

### 2.1 Team Lead screens

| Screen | File | What it shows |
| --- | --- | --- |
| T-Quality "Listen to calls" | `web/src/screens/team-lead/T-Quality/index.tsx` | 4 tiles: calls to listen to, listened this month, team average, lowest agent. One table of recorded calls (agent, call with, when, length, result, "Listen and score"). Score panel: audio player, 6 checkboxes, "what he should do differently", Save / Flag / Close |
| T-Agents | `web/src/screens/team-lead/T-Agents/index.tsx` | One row per agent: targets, attendance, late logins, leave, **call quality = average score this month** |
| T-Agent | `web/src/screens/team-lead/T-Agent/index.tsx` | One agent: tiles incl. "Call quality", targets, attendance, last 20 scored calls, coaching notes |
| T-Flags | `web/src/screens/team-lead/T-Flags/index.tsx` | Flags incl. `call_flagged` |
| Sidebar | `web/src/portals/sidebars.ts:155` | "Listen to calls", gold badge = calls picked today (`badges.ts:29`) |

### 2.2 Team Lead endpoints

| Endpoint | Code | Does |
| --- | --- | --- |
| `GET /team-lead/quality` | `team-lead-checks.service.ts:824` | Team's calls with a recording, last 7 days, max 200. Picks up to 3 unscored calls of today (`CALLS_PICKED_PER_DAY = 3`, line 37), spread across agents |
| `POST /team-lead/quality/:callId/score` | `team-lead-checks.service.ts:883` | Body `{checks: bool[6], note, flag}`. Score = ticks/6 × 100. Upsert (one score per call, overwrites). "Flag" raises `call_flagged` to the Manager (CEO if none). Audit `team_lead.call_scored` (after only, no before) |
| `GET /team-lead/agents`, `/agents/:id` | `team-lead-screens.service.ts:239-310` | Month average score, last 20 scored calls |
| `POST /team-lead/agents/:id/notes` | `team-lead-checks.service.ts:906` | Coaching note: note / one_to_one / verbal_warning |

The checklist is fixed in code: `src/modules/screens-team-lead/quality.ts`:
1. Said their name and Laboura at the start
2. Asked for and recorded call-recording consent
3. Explained the ₹499 fee and the 30-day guarantee correctly
4. Picked the right trade and checked the salary against the market range
5. Never promised a job or a salary
6. Booked a follow-up or closed politely

### 2.3 Recording playback

- `GET /calls/:id/recording` (`call.controller.ts:57`, `call.service.ts:985`). Roles: Team Lead, Manager, CEO. Guard `CallAccessGuard`.
- Who may listen (`canListen`, `call.service.ts:1067`): the CEO can play any call, a Manager calls in his tree, and a Team Lead his own team's calls. **A Team Lead cannot play his own calls** (line 1078).
- Gives a signed link that lasts **5 minutes** (`RECORDING_LINK_TTL_SECONDS`, `recording-storage.ts`). Files sit in a private Supabase bucket.
- Every link given is audited as `call.recording.listened`.
- Gap: T-Quality asks for the link as soon as the panel opens, so "listened" is logged even if nobody pressed play.
- Agents cannot play any recording.

### 2.4 Call data (table `CallRecord`, `prisma/schema.prisma:2303`)

| Field | Use for quality |
| --- | --- |
| `direction` | `outbound` / `inbound` |
| `answered`, `durationSec`, `startedAt` | Picked up?, length, time |
| `purpose` | offer, follow_up, verification, consent_explain, exit_call, check_in, interview_result, refund_check, joining_confirmation, general, phone_interview |
| `subjectType` | job_seeker / business / referral, which tells you the call type |
| `agentOutcome` | interested, accepted_offer, rejected_offer, callback_requested, not_interested, working_now, wrong_number, do_not_call, busy, switched_off, other (`call-outcomes.ts`) |
| `agentOutcomeReason` | The agent's note (editable with a reason, `call.service.ts:97-131`) |
| `recordingStoragePath`, `recordingDeletedAt` | Recording kept / deleted |
| `announcementPlayed` | True only if the phone system played the notice. TeleCMI never does (`telecmi.ts:228`) |

Facts that matter:
- **Outgoing recordings are copied** (TeleCMI B2 fixed).
- **Incoming answered calls** are saved as a call record with the agent, but **the recording is not copied** (`call.service.ts:312-319`, decision D1 open).
- **Missed incoming calls** are not call records. They become missed-call list items (`callbackTask`) with no agent until someone picks them up.
- **Field dial-pad calls** are a separate table `FieldDialpadCall` (made yes/no, outcome, note). They have no recording and no call record.
- **Phone interviews** (3-way, `purpose = phone_interview`) are saved under the agent who booked them, with `announcementPlayed: true` written in code (`field-selling.service.ts:810`). That flag is not confirmed with TeleCMI, and no agent talks on these calls, so leave them out of audits.
- Recording retention: deleted after 1 year unless a claim protects them (`retention.service.ts:843-900`).

### 2.5 Scores table `CallQualityScore` (`schema.prisma:3127`)

`callRecordId` (unique), `staffId`, `scoredByStaffId`, `checks` (JSON list of 6 yes/no), `score`, `note`, `flagged`, dates.
- `checks` is stored by **position**. If the questions change, old scores read wrong. It needs a form version.

### 2.6 Manager and CEO

- MG-Agent: "quality" block = average talk time, calls this month, stuck registrations, overdue follow-ups, flags (`manager-people.service.ts:352`). **No audit scores.**
- MG-Agent "calls" tab: one day of calls, in/out, answered, length, Listen (`AgentCalls.tsx`, `manager-people.service.ts:261`).
- C-CallCenter: recordings list for a period (`ceo-ops.service.ts:180-264`).
- `callQualityScore` is read nowhere outside the Team Lead module. Managers and the CEO see no scores.

### 2.7 Missing (owner's wish vs today)

| Owner wants | Today |
| --- | --- |
| How many agents in the team | Not on T-Quality (it's on T-Agents) |
| Click agent → calls, inbound, outbound | No per-agent counts on T-Quality |
| "See full list" of each call | Only recorded calls, 7 days, no filters |
| Play button, how long | Yes (player in panel, length column) |
| Audit form with terms and a score | 6 equal ticks, no weights, no N/A, no critical fails |
| Research on audit terms | None (section 3 and 5 here) |
| Agent sees feedback | Nothing. Coaching notes are not shown to the agent either |
| Settings for criteria | Hard-coded |

Other gaps:
- The company audit (`audit-company-gaps-2026-12-09.md`) says "no scoring form". That is not quite right: a 6-tick form exists, but it is too thin.
- "Conduct" (`src/modules/conduct`) is customer bans and suspensions, not staff conduct. Staff conduct today = coaching notes + warnings.

---

## 3. How professional call-quality audit works (short)

**Scorecard.** A fixed list of questions grouped in sections, usually opening, understanding the need, accuracy, soft skills, compliance and closing ([MaestroQA](https://www.maestroqa.com/learning-center-articles/call-center-quality-scorecards)). Weights favour what matters most, e.g. compliance over speed.

**Rating scale.** Yes/No for facts (did he say the notice?). A short scale for skills (tone, listening): Yes / Partly / No. Add "Not needed" so a question that does not apply does not lower the score.

**Critical (auto-fail) items.** A small list of things so serious that the call fails whatever else went well. Examples: wrong or misleading information, mishandling private data, a privacy breach ([MaestroQA](https://www.maestroqa.com/learning-center-articles/call-center-quality-scorecards)). A critical fail is reported up at once.

**How many calls.** No single rule. Practitioners say about 4–10 calls per agent per month, more for agents with problems ([Call Centre Helper](https://www.callcentrehelper.com/number-of-calls-analysed-207022.htm)). Mix random calls (fair picture) with targeted ones (short calls, complaints, refunds, new agents).

**Calibration.** Team Leads and the Manager score the same call separately, then compare and agree. Do it at least monthly, ideally weekly, and whenever the form changes. The aim is scores within about 5 points of each other ([SQM Group](https://sqmgroup.com/resources/library/blog/call-calibration-comprehensive-guide)).

**Feedback loop.** Audit, then coaching (what to do differently), then the agent acknowledges, then follow-up date, then re-check.

**Disputes.** If the agent disagrees: the auditor listens again, a senior scores it too, and they agree a final score that replaces the first ([Verint](https://www.verint.com/blog/5-steps-to-resolve-agent-evaluation-disputes/)).

**Trends.** Weekly team average, each agent's trend, the most-missed questions, critical fails by type. Coach the whole team on the most-missed question.

### Adapted to Laboura

- Two call types, one form: **job seeker calls** and **business calls** (partner calls use the job seeker version). The form knows the type from the call (`subjectType`) and shows the right facts.
- **Job seeker call topics:** registration help, payment / ID follow-up, offers and interviews, no-pickup follow-up, refund questions.
- **Business call topics:** onboarding, agreement, vacancy, first-hire payment, replacements, complaints.
- **Laboura rules every audit checks:**
  - recording notice said on outgoing calls
  - no promise beyond the guarantee terms
  - correct fees and refund statements
  - never asks religion, caste, marital status or health
  - no pressure or abuse
  - do-not-call respected
  - correct outcome and notes (a wrong "rejected offer" can end someone's refund)

---

## 4. Proposed screens and flow

### 4a. Team Lead Quality home (T-Quality)

Top: date range (This week · Last week · This month · Pick dates).

Tiles:
- Agents in team: 5
- Calls (all): 1,240 · in 210 · out 1,030
- Audited this week: 9 of 15 target
- Team score: 82 / 100
- Critical fails: 1

Agent table (one row per agent, tap opens 4b):

| Agent | Calls | In | Out | Not answered | Avg talk | Audited | Score | Crit. | Flags |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ravi K | 260 | 40 | 220 | 70 | 2:45 | 3/3 | 84 | 0 | 1 |

Definitions:
- Calls = the agent's call records in the range, without phone interviews.
- In = `direction = inbound`. Out = `outbound`.
- Not answered = outbound with `answered = false`, plus busy / switched off.
- Avg talk = average `durationSec` of answered calls.
- Audited = audits done / weekly target.
- Score = average of his audits in range (a critical fail counts as 0).
- Flags = open `call_flagged` flags for him.
- Field agents show a separate small table: TeleCMI calls (if any) plus dial-pad calls (count, made / not made). No score column for dial-pad calls.

Below: "Picked for you today" (3 calls, as today), each with a reason chip: Random · Very short · Very long · Refund question · New agent · Low score last week.

### 4b. Agent page (T-Quality → agent)

Header: name, role, joined date, this range's tiles (calls, in, out, not answered, avg talk, audited, average score, last 4 weeks' scores as small numbers).

Filters (one row, folds on phone):
- Dates
- Direction: all / in / out
- Answered: all / answered / not answered
- Outcome: any of the 11 outcomes
- Length: under 30 s / 30 s–3 min / 3–10 min / over 10 min
- Call type: job seeker / business / partner
- Audit: all / audited / not audited / critical fail
- Recording: has recording / none

### 4c. Call list (on the agent page, "See full list")

| ▶ | Time (IST) | In/Out | With | Phone | Length | Outcome | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ▶ | Today 11:42 | Out | JS-00123 · Suresh | ••6789 | 3:12 | Interested | Not audited |
| — | Today 11:30 | In | BZ · Sri Hotel | ••4410 | 1:05 | — | No recording |

- ▶ appears only when a recording is kept. If there is none: "No recording" with the reason (incoming / not answered / deleted after 1 year / field dial-pad).
- The phone column shows the last 4 digits only, for everyone below the CEO.
- 50 rows a page, newest first. No download (nobody below Manager exports).

### 4d. Call detail and audit form

Top:
- Call code, time, in/out, length, purpose, outcome, call type
- Player: loads the signed link **only when ▶ is pressed**. A new link comes automatically if 5 minutes have passed.
- Agent's note (`agentOutcomeReason`), read-only
- "Notice played by phone system: No. The agent must say it."

The form (section 5 has the questions):
- Each question: Yes · Partly · No · Not needed (Partly only where it makes sense).
- Critical fails: tick boxes, each needs a short comment.
- The live score shows as you go: "78 / 100 · Good". With a critical fail: "FAIL (critical)".
- Strengths (optional, 1 line)
- What to do differently (required if score < 80 or any critical fail)
- Coaching action: none / talk 1:1 / listen to a good call together / training / verbal reminder
- Follow-up date (default +7 days; puts a check on the Team Lead's day)
- Buttons: Save draft · Share with agent · Flag to Manager (automatic with a critical fail)

After sharing, an edit needs a reason and keeps the old answers in the audit log.

### 4e. What the agent sees (call agent console, new "My call reviews")

- List: date, call (code + first name), score / FAIL, status (New · Seen · Disputed · Final).
- Open one: every question with his result, the comments, the coaching action, the follow-up date.
- Optional (your decision, Q3): ▶ his own recording, for audited calls only, audited.
- Buttons:
  - **I have read this** (acknowledge)
  - **I disagree** (reason required, within 3 working days, proposal) → goes to the Team Lead's Manager
- Tile on his home: "Quality this month: 84 / 100 (3 audits)".
- He never sees other agents' scores.

### 4f. Manager and CEO

**Manager** (MG-Quality, new):
- Each Team Lead's team: audits done vs target, average score, critical fails, open disputes
- Trend by week
- Most-missed questions
- Decide disputes: keep score / change score, with a reason
- Audit a Team Lead's own calls (same form)
- Run a calibration: pick a call; each TL scores it without seeing the others; compare; the Manager sets the agreed score

**CEO** (C-Quality, new):
- The same for all teams
- Settings → "Call audit form": edit questions, weights, critical fails and the weekly audit target. Each save makes a new version; old audits keep their version.

### 4g. Rules

| Rule | How |
| --- | --- |
| Who plays recordings | Team Lead (own team), Manager (own tree), CEO. Agent: own audited calls only, if you say yes (Q3). Server check, not hidden buttons |
| Every play audited | Already (`call.recording.listened`). Change the screen so a link is asked for only on ▶ |
| Every audit audited | Create, share, edit (with before/after), acknowledge, dispute, decision. No personal data in the audit text |
| Own team only | Same scope as `canListen` / `CallAccessGuard`. Another team's call → 404 |
| No self-audit | A Team Lead cannot audit his own calls (403). A Manager audits a Team Lead's calls |
| Auditor ≠ dispute judge | The Manager decides, or the CEO if the Manager did the audit |
| Retention | Recording deleted at 1 year (unchanged). The audit record stays (it holds no recording and no phone number) |
| Field dial-pad calls | No recording, so no audit. Only the note is shown. The quality view counts them separately |
| Incoming calls | Listed and counted. Audit only when a recording exists (after decision D1) |
| Comments | Must not contain phone numbers, Aadhaar, or religion/caste/health details. The screen warns, and the server refuses a 10-digit number |

---

## 5. Audit form: criteria, weights, critical fails

Scale: **Yes** = full points · **Partly** = half · **No** = 0 · **Not needed** = left out (score counted over what applies).
Score = points earned ÷ points that apply × 100, rounded.
Bands (proposal, Q5): **90+ Excellent · 80–89 Good · 70–79 Needs coaching · under 70 Below standard** (1:1 plus a re-check within 7 days).
Any critical fail = **FAIL**, counted as 0 in averages and flagged to the Manager.

### 5.1 Weighted questions (100 points)

**A. Opening, 10 points**

| # | Question (what the auditor listens for) | Pts | Partly? |
| --- | --- | --- | --- |
| A1 | Greeting, own name and "Laboura" | 4 | Yes |
| A2 | Confirmed the right person (name, Laboura ID) before giving any details | 3 | No |
| A3 | Said why he is calling, in one line | 3 | Yes |

**B. Understanding the person, 20 points**

| # | Question | Pts | Partly? |
| --- | --- | --- | --- |
| B1 | Listened: let the person finish, no talking over them | 5 | Yes |
| B2 | Asked the right questions. Job seeker: trade, salary, area, shift, start date. Business: role, how many, salary, timings | 8 | Yes |
| B3 | Repeated key details back to check (time, place, amount, name) | 7 | Yes |

**C. Correct information, 25 points**

| # | Question | Pts | Partly? |
| --- | --- | --- | --- |
| C1 | Fees, guarantee and refund said correctly for this call type (fact card below) | 10 | No |
| C2 | Process steps correct: link, consent, selfie, payment by Laboura's link only, ID check, interview time and place, what happens next | 8 | Yes |
| C3 | Answered questions correctly, or said "I will check and call you back" (and did not guess) | 7 | Yes |

**D. Manner, 20 points**

| # | Question | Pts | Partly? |
| --- | --- | --- | --- |
| D1 | Handled doubts calmly ("is this a scam?", "why pay?", "salary too low", "send someone faster") using the facts | 7 | Yes |
| D2 | Polite, patient, respectful tone all through | 8 | Yes |
| D3 | Clear speech in a language the person understands, no jargon | 5 | Yes |

**E. Close and record, 25 points**

| # | Question | Pts | Partly? |
| --- | --- | --- | --- |
| E1 | Clear next step agreed (what, when, who), e.g. "I'll send the link now, pay by 6 PM" | 8 | Yes |
| E2 | Polite close: asked "anything else?", thanked them | 4 | Yes |
| E3 | Outcome picked in the software matches what really happened | 6 | No |
| E4 | Note is clear and true, with no extra personal data | 7 | Yes |

Total: 10 + 20 + 25 + 20 + 25 = **100**.

### 5.2 Critical fails (any one = FAIL)

| # | Critical fail | Example |
| --- | --- | --- |
| X1 | **No recording notice** on an outgoing call: the agent never said the call is recorded | Not said within the first 30 seconds (Q1: auto-fail or warning?) |
| X2 | **Promise beyond the terms** | "You will surely get a job", "salary will be ₹20,000", "refund any time", "replacement for 6 months" |
| X3 | **Wrong money statement or money asked outside Laboura's link** | Wrong fee, "pay me on my UPI", cash, "screenshot is enough" |
| X4 | **Asked or noted religion, caste, marital status or health** | "Are you married?", "Which caste?" |
| X5 | **Pressure, abuse or discrimination** | Shouting, threats, "pay today or lose it", insults, refusing someone for gender or community |
| X6 | **Do-not-call ignored** | Kept talking or called again after "don't call me" or a do-not-call mark |
| X7 | **Private data misused** | Asked for the Aadhaar number or a card photo on the call or WhatsApp; told one person another's phone or details |
| X8 | **False outcome or note** | Marked "rejected offer" when he said yes (this can end his refund), or "not interested" to skip work |
| X9 | **Helped bypass Laboura** | "Contact the owner directly, no need to go through us" |

### 5.3 Fact card for C1 (shown next to the form, numbers read from Settings)

**Job seeker:**
- ₹499 to register, no GST on top.
- 30 days start when **paid and ID verified**, whichever is later.
- No suitable offer in 30 days → full refund (released by a person after a check).
- An offer = a confirmed interview that fits trade, salary range, distance and shift. He has 48 hours to answer.
- Hits: no pickup (system-reported), declining, not replying, not turning up. 3 hits → deactivated, no refund. The last three also end the refund.
- Not verified ID → ₹499 back only if he asks. Forged ID → no refund.
- No joining reward.

**Business:**
- First hire ₹499 after signing, one person, no replacement or refund once given. Full refund if nobody is selected in 15 days (unless they turned down 2).
- Or 15% of the first month's salary with a 60-day guarantee and up to 2 free replacements. GST 0 until Laboura is registered.
- Every later hire 15%, paid at selection within 24 hours.
- Hiring someone Laboura introduced outside Laboura within 12 months costs 22.5%.

**Partner:**
- ₹150 when the referred person **joins**, not when they pay.

### 5.4 Hints by topic (shown under C2, not scored separately)

| Topic | Listen for |
| --- | --- |
| JS registration help | Notice → consent ticks are his → selfie → pay by link → ID check. No Aadhaar number spoken |
| JS payment / ID follow-up | Never "send a screenshot". The 30 days start only after the ID check |
| JS offer / interview | Business, time, place, 48-hour reply. A decline is a hit, warned clearly and without pressure |
| JS no-pickup follow-up | Polite. Never says "you got a hit" as a threat |
| JS refund question | Correct rule, "a person releases it after a check". No date promised unless the system shows one |
| Business onboarding / agreement | ₹499 vs 15% explained fairly, agreement by OTP, no-bypass clause said |
| Business vacancy | Salary at or above minimum wage, shift ≤ 16 h, headcount, timings repeated back |
| First-hire payment | Laboura's link only, invoice by SMS |
| Replacement / claim | Within 7 days of leaving, reason from the list, exit call. Never promises the outcome |
| Complaint | Listens, logs it (callback "other" + "COMPLAINT:" until a complaint table exists), gives a time to call back |

### 5.5 What changes from today's 6 ticks

| Old | New |
| --- | --- |
| "Asked for and recorded recording consent" | X1 "said the notice" (consent is written, at registration) |
| "Explained ₹499 and 30 days" | C1 by call type (business calls no longer fail) |
| "Right trade, salary vs market" | B2 / C2 (job seeker only, else Not needed) |
| "Never promised a job or salary" | X2 critical |
| "Follow-up or closed politely" | E1 + E2 |
| "Said name and Laboura" | A1 |

---

## 6. Data and access rules

### 6.1 Additive migrations only (no drops, no renames)

**A. `CallQualityScore`: new nullable columns** (old rows keep `checks`/`score`)

| Column | Type | Why |
| --- | --- | --- |
| `formVersion` | Int? | Which form was used (null = old 6 ticks) |
| `answers` | Json? | `{ "A1": "yes", "B2": "partly", "C3": "na" … }` keyed by question key, not position |
| `criticalFails` | String[] default [] | e.g. `["X1"]` with comments in `criticalNotes` Json? |
| `criticalNotes` | Json? | `{ "X1": "no notice in first 30 s" }` |
| `callType` | String? | job_seeker / business / referral at audit time |
| `strengths` | String? | Optional |
| `coachingAction` | String? | none / one_to_one / listen_together / training / verbal_reminder |
| `followUpOn` | DateTime? | Re-check date (UTC) |
| `status` | String default `'shared'` | draft / shared / acknowledged / disputed / final |
| `sharedAt`, `acknowledgedAt` | DateTime? | |
| `disputeReason`, `disputedAt` | String?, DateTime? | |
| `disputeDecision`, `disputeDecidedByStaffId`, `disputeDecidedAt`, `disputeNote` | | kept / changed |
| `originalScore` | Int? | Score before a dispute change |

The existing `note` = "what to do differently". The existing `flagged` stays.
`checks` is non-null JSON today: new rows write `[]`.

**B. New `QualityFormVersion`** (CEO-editable later; v2 seeded from section 5)

| Column | Type |
| --- | --- |
| `id` | uuid |
| `version` | Int unique |
| `criteria` | Json: list of `{key, section, label, help, points, partlyAllowed, appliesTo[]}` |
| `criticalItems` | Json: list of `{key, label, help}` |
| `weeklyTargetPerAgent` | Int (default 3) |
| `active` | Boolean (one active) |
| `createdByStaffId`, `createdAt` | |

Rules:
- A save makes a new version and keeps the old ones.
- Points must add up to 100. Keys never change once used.

**C. New `QualityCalibration` + `QualityCalibrationScore`** (month 1)
- Calibration: `id, callRecordId, createdByStaffId, status (open/closed), agreedAnswers Json?, agreedScore Int?, createdAt, closedAt`
- Score row: `calibrationId, staffId, answers Json, criticalFails String[], score Int, submittedAt`. Unique per calibration and person.

**D. Indexes:** `CallRecord @@index([staffId, createdAt])` helps the agent counts (today only `[staffId]`).

### 6.2 Endpoints

**Team Lead** (role `team_lead`, own team, never own calls)

| Method | Path | Does |
| --- | --- | --- |
| GET | `/team-lead/quality?from&to` | Extend today's: add `agents[]` with the counts in 4a, plus `weeklyTarget` |
| GET | `/team-lead/quality/agents/:staffId/calls?from&to&direction&answered&outcome&len&type&audited&recording&page` | Call list 4c. Phone last 4 only |
| GET | `/team-lead/quality/calls/:callId` | Detail 4d: call, note, active form, existing audit |
| POST | `/team-lead/quality/calls/:callId/audit` | Save draft or share. Body: answers, criticalFails, notes, coachingAction, followUpOn, share, reason (required on edit after share) |
| POST | `/team-lead/quality/:callId/score` | Keep for old screens; refuse once v2 is live (410 with a clear message) |

**Agent** (`call_agent`, `field_agent`, only own rows)

| Method | Path | Does |
| --- | --- | --- |
| GET | `/me/quality` | Own shared audits + month average |
| POST | `/me/quality/:auditId/acknowledge` | Sets acknowledged |
| POST | `/me/quality/:auditId/dispute` | Reason, within the window → Manager bell + flag |
| GET | `/me/quality/:auditId/recording` | Only if Q3 = yes. Own audited call, audited |

**Manager** (own tree; no money anyway)

| Method | Path | Does |
| --- | --- | --- |
| GET | `/manager/quality?from&to` | Per-team and per-agent roll-up, trends, most-missed questions |
| GET | `/manager/quality/disputes` | Open disputes |
| POST | `/manager/quality/:auditId/decide` | keep / change (answers) + reason |
| POST | `/manager/quality/calls/:callId/audit` | Audit a Team Lead's (or agent's) call in his tree |
| POST/GET | `/manager/quality/calibrations…` | Month 1 |

**CEO**

| Method | Path | Does |
| --- | --- | --- |
| GET | `/ceo/quality` | All teams |
| GET/PUT | `/quality/form` | CEO only. New version on save, audited |

### 6.3 Tests needed (AGENTS §9: RBAC denials are required)

- Team Lead: another team's call → 404, own call → 403, agent / Finance → 403 on TL routes, Manager outside tree → 403.
- Score maths: all Yes = 100, Partly = half, Not needed left out, all Not needed refused, critical = FAIL/0.
- Form version: old v1 rows still show. A v2 audit stores keys, not positions.
- Edit after share needs a reason. The audit row has before and after (no personal data).
- Comment with a 10-digit number → 400.
- Phone shows last 4 only for TL / Manager.
- Recording link asked for only on ▶ (web test).
- Agent sees only own audits. Dispute only once, only inside the window.

---

## 7. Phased plan

Code freeze: **Thursday 10 Dec, 23:00.** Launch Monday 14 Dec.

### 7a. Before the freeze (be ruthless): total about M, one agent-day

| # | What | Where | Size |
| --- | --- | --- | --- |
| 1 | New form v2 **in code** (section 5 list, not editable yet). Yes / Partly / No / Not needed + 9 critical fails + score maths | `screens-team-lead/quality.ts` | S |
| 2 | Additive migration: `formVersion, answers, criticalFails, criticalNotes, callType, coachingAction, followUpOn` on `CallQualityScore` + index on `CallRecord(staffId, createdAt)` | `prisma/` | S |
| 3 | `GET /team-lead/quality`: add `from/to`, per-agent counts (calls, in, out, not answered, avg talk, audited, avg score, critical fails) and filters `staffId, direction, audited` on the call list. Include calls without a recording (no ▶). Last 4 digits. Leave out `phone_interview` | `team-lead-checks.service.ts` | M |
| 4 | Save audit v2 (same route, new body), refuse own call explicitly, critical fail → auto `call_flagged`, edit keeps before/after in audit | same | S |
| 5 | T-Quality screen: tiles + agent table → tap agent → filtered call list → panel with player (link on ▶ only), agent's note, new form, live score | `T-Quality/index.tsx` | M |
| 6 | Call agent console: on every outgoing call, show a line at the top: **"Say first: This call is recorded for quality and service."** | call agent on-call screen | S |
| 7 | Tests in 6.3 for the routes above | specs | S–M |

If time runs short, cut in this order: keep 1, 2, 4, 6 (form + notice reminder), and do 3 and 5 as filters only (no agent table).
Not before freeze: agent view, disputes, Manager/CEO, Settings editor, calibration.

### 7b. First month

| Week | What | Size |
| --- | --- | --- |
| 1 | Agent "My call reviews" + acknowledge + home tile. Share/draft status. Follow-up date shows on T-Home "today" | M |
| 1 | Manager: scores on MG-Agent and a team roll-up. Manager can audit Team Leads' calls | M |
| 2 | Disputes (agent → Manager decides, CEO if Manager audited) | M |
| 2 | "Picked for you" with reasons: random + very short (< 20 s answered) + very long (> 15 min) + refund / complaint outcome + new agent (first 14 days) + last week under 70 | S |
| 3 | CEO Settings: edit form (new version), weekly target | M |
| 3 | Calibration (Manager picks a call, TLs score blind, compare) | M |
| 4 | Trends: weekly team score, per-agent trend, most-missed questions, critical fails by type (Manager + CEO) | M |
| Any | Incoming recordings, once D1 is decided (copy is one line, `call.service.ts:319`) | S |

### 7c. Later

- Field agents: masked TeleCMI calling (AGENTS §7 "later"), so their calls can be audited. Until then: TL spot-checks dial-pad notes (call the job seeker back and ask "did our agent call you?"). Size M.
- Speech-to-text summaries and keyword alerts (caste, religion, "pay on my UPI") to pick risky calls. Needs a new paid service (ask first, AGENTS §11). Size L.
- Customer one-question survey after calls (WhatsApp template), to mix into quality. Size M.
- Quality in staff reviews and appraisal (no commission rule stays). Size S.

---

## 8. Questions for the owner

1. If an agent does not say "This call is recorded" on an outgoing call: **auto-fail**, or a big warning for the first 2 weeks, then auto-fail?
2. Incoming calls: shall we ask the lawyer and switch on copying incoming recordings (TeleCMI welcome message announces it)? Until then incoming calls cannot be audited.
3. May an agent **play his own recording** for an audited call? (I suggest yes, audited calls only.)
4. Audits per agent per week: **3** (my suggestion) or 2 (what the screen says today)?
5. Pass mark **80**, and under 70 = 1:1 plus re-check in 7 days. OK?
6. Disputes: agent has **3 working days**, the **Manager** decides (the CEO if the Manager did the audit). OK?
7. Do quality scores feed into warnings or appraisals? How long should audit records be kept (suggest: while employed + 1 year)?
8. Who audits a Team Lead's own calls: the **Manager**? (Suggested.)
9. Are the 17 questions, their points and the 9 critical fails right? Anything to add or remove?
10. Field dial-pad calls (not recorded): should Team Leads spot-check by calling the job seeker back, or no quality check until masked calling?

---

## 9. What I checked and did not

**Checked (code at `74fc987`):**
- `AGENTS.md` in full (roles, masking, Managers no money, audit, recordings 1 year, hits only from the phone system, dial-pad rule)
- `src/modules/screens-team-lead/` (quality.ts, team-lead.controller.ts, team-lead-checks.service.ts quality and score, team-lead-screens.service.ts agents and agent)
- Web: T-Quality, T-Agent, T-Agents, sidebar and badge, MG-Agent AgentCalls
- `src/modules/call/` (controller recording route, `recordingLink`, `canListen`, `recordTeleCmiInbound`, place, outcomes, announcement, recording-storage, note edit)
- `call-access.guard.ts`
- `telecmi.ts` (no announcement on click-to-call), `docs/testing/telecmi-research-4dec.md` (B2, B3, B6, D1)
- Prisma models: CallRecord, CallQualityScore, StaffCoachingNote, ReviewFlag, FieldDialpadCall
- review-flag kinds; retention clean-up of recordings
- manager-people (agent, agentCalls); ceo-ops recordings
- call agent registration scripts (they start with "This call is recorded"; other call types have no such line)
- job seeker terms 12.1 (promises every call starts with the notice; 11.1 since terms 1.4, 15 Dec 2026)
- `/home/claude/audit-company-gaps-2026-12-09.md`

**Web research:** MaestroQA (scorecard sections, auto-fail, scales), SQM Group (calibration monthly or weekly, 5% variance), Verint (dispute steps), Call Centre Helper (4–10 audits per agent per month).

**Not checked:**
- Did not run the app, tests or a real TeleCMI call. Did not play a recording.
- Did not confirm whether TeleCMI 3-way phone interviews play a notice (code writes `announcementPlayed: true` without proof; worth checking).
- Did not read every call agent console screen for other notice text.
- Did not read `specs/data-design.md` or the T-Quality design file (`T-Quality.dc.html`).
- Legal points (recording notice wording, incoming recording consent under DPDP) need the lawyer. Nothing here is legal advice.
- Weights, bands, dispute window and sampling numbers are proposals, not existing rules. They need your OK (section 8).
