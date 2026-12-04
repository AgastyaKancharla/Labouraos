# Phase 15 API — offers and interviews: change time and cancel

Owner request, 4 Dec 2026: "add in the whole software that we can reschedule the interview".
Before this there was no way to change or cancel a booked interview anywhere. The rules below are
company policy decided for the owner on 4 Dec 2026 (they are not in the Master Guide yet); the
rules of AGENTS.md §6 on offers, hits and interviews are unchanged.

## Policy (decided 4 Dec 2026)

### Who may change or cancel an interview (server-enforced, `InterviewChangeService.assertMayChange`)

| Role | Interviews |
| --- | --- |
| Field agent | only at his own businesses (he is the account agent) — others `403` |
| Call agent | any |
| Team Lead | his own team's: the business's team (account agent, else lead creator), the job seeker's agent (assigned or registering) or the booking agent is in his team — others `403` |
| Manager | his reporting tree's interviews and those with no owner yet (AGENTS.md §7) — others `404` |
| CEO | any |
| Finance | never (`403`) |

### When

Only an interview that is `offered` or `confirmed`, has **no result**, and whose slot has **not
ended** — or that waits for a new time because he said yes after the slot ended (`needsNewTimeAt`,
below). Anything else answers `409 INTERVIEW_NOT_CHANGEABLE` with a plain message.

### Change time ("Change time")

- Input: new date, time, type (`walk_in`, `at_shop`, `phone`, `laboura_office`), who asked
  (`business_owner`, `job_seeker`, `laboura`) and a reason (required, at most 300 characters).
- The new time follows the booking's rules: in the future, at most 14 days ahead, 15-minute steps;
  walk-in at that day's walk-in hours (`PricingPolicy.walkInStart`–`walkInEnd`; a picked time is an
  in-person start time, 10:30 AM–5:00 PM by default, without one the slot starts at `walkInStart`); at the shop or the Laboura office
  at a time whose hour ends inside the walk-in hours (as booking does since #266); by phone inside
  the calling hours, and only once 3-way calls are switched on. The same time and type as now is
  refused ("Pick a different time").
- Refused while the business is suspended, and when the vacancy is closed, filled or cancelled
  (cancel instead).
- **One transaction**, the old interview locked `FOR UPDATE` first and changed only if it is
  still offered or booked with no result (else `409`): the old interview gets status
  **`rescheduled`** (with `rescheduleAskedBy`, `rescheduleReason`, `rescheduledAt`,
  `rescheduledByStaffId`), a new slot (capacity 1) and a **new interview** for the same vacancy
  and job seeker are created, linked by `rescheduledFromId`, with `rescheduleCount` = old + 1, a
  fresh offer (`offerSentAt` now, `replyDueAt` = now + `PricingPolicy.offerReplyHours`,
  `resultDueAt` as booking computes it for the new day), the same booking agent
  (`proposedByStaffId`), the same suitability snapshot and the same "field agent attends"
  flags (`agentAttendanceRequired`, `agentWillAttend`). A replacement candidate's row follows the
  new interview; an open attendance visit for the old time is cancelled (a new one comes when he
  accepts); open "change the time" follow-up tasks of the old interview close (`answer:
  rescheduled`).
- The job seeker must accept the new time through the usual offer link (48 hours, the usual offer
  rules apply to the new offer). Only approved WhatsApp templates are used (owner, 4 Dec 2026), so
  he gets the normal offer message (`interview_offer`, WhatsApp and SMS together) whether or not he
  had accepted the old time.
- There is no approved template for "the time changed" to the owner. If the owner had already been
  told who comes (`businessDetailsSentAt`) the answer says `callOwner: true` and the screens tell
  the agent to call him; he gets the usual `interview_candidate_for_owner` with the new time once
  the job seeker accepts it.
- **No hit for anyone** from a reschedule; `rescheduled` is never a no-show, a decline or a hit.
  The 30-day guarantee clock (`guaranteeStartsAt`) is not touched.
- **Limit:** call and field agents may change one interview chain at most **2** times
  (`AGENT_RESCHEDULE_LIMIT`, counted by `rescheduleCount`); a third change needs a Team Lead,
  Manager or the CEO (`403 RESCHEDULE_LIMIT`: "This interview's time has already been changed 2
  times. Another change needs a Team Lead, Manager or the CEO.").
- Audited: `interview.rescheduled` on the old interview, before (status, time, type) and after
  (new interview code, time, type, who asked, count, `hit: false`), with the reason.

### Cancel ("Cancel interview")

- Same people, same "when". Reason from a fixed list: `business_filled_elsewhere`,
  `business_closed_or_unavailable`, `vacancy_changed`, `booked_by_mistake`,
  `job_seeker_does_not_want`; an optional note (300 characters).
- **`job_seeker_does_not_want` is not a cancel**: it is his "no" to the offer and goes to the
  existing declined path — status `declined`, a hit `offer_declined` under §6 (not when the offer
  was below his guaranteed salary floor, as on the link). The screens say so before it is
  confirmed. An owner already told who comes is called by the agent (`callOwner: true`).
- Every other reason: in one transaction with the interview locked, status `cancelled` with
  `cancelReason`, `cancelNote`, `cancelledAt`, `cancelledByStaffId`; no hit; the job seeker is free
  for other matches (only offered and confirmed interviews hold him); the attendance visit and open
  time-change tasks close. Both sides get the app notification `interview_cancelled`. The job
  seeker gets the approved `interview_cancelled` (WhatsApp first, SMS backup) only when the business
  side is the reason (`business_filled_elsewhere`, `business_closed_or_unavailable`,
  `vacancy_changed`), because its approved words say "the business is not taking interviews right
  now"; after `booked_by_mistake` nothing is sent and the answer says `callJobSeeker: true`. There
  is no approved owner template: an owner already told who comes is called (`callOwner: true`). Audited
  `interview.cancelled` (before / after status, reason, `hit: false`).

### A "yes" after the interview slot has ended (owner policy, 4 Dec 2026)

If the job seeker presses "Yes" on an offer (link, app or recorded call) **after the slot has
ended** but before `replyDueAt`: nothing is confirmed and no business details are sent. His reply
is recorded (`candidateRespondedAt`, so the reply sweep never makes it a no-reply hit), the
interview is marked `needsNewTimeAt` (status stays `offered`), and a follow-up task
`interview_time_change` goes to his agent (assigned, else who registered him, else the booking
agent) to give a new time with "Change time". The answer is `{ status: 'offered', timePassed:
true }` and the page says "This interview time has passed. We'll call you with a new time." A
"yes" while the slot (or the walk-in window) is still open confirms as before; "No" is unchanged
(declined, a hit). Audited `interview.yes_after_slot`.

The reply uses the link up, but opening it again (`GET /interviews/reply/:token`) still answers
with `needsNewTime: true` and `awaitingReply: false`, so the page keeps saying "This interview
time has passed…" — only while the interview is still `offered` with `needsNewTimeAt` set. Once
it is moved (`rescheduled`) or cancelled the used link opens nothing again, and a used link from
an ordinary yes or no never opens. A used link can never send a second reply. On the Laboura app
Home, such an interview stays (`state: needs_new_time`) however long ago the slot was, until it
is moved or cancelled; an upcoming offered or booked interview is shown first.

### Customer side ("Ask to change the time")

The job seeker (on his upcoming interview) and the business (owner or branch manager, on one of its
own) can ask in the Laboura app. Nothing changes on the interview: a follow-up task
`interview_time_change` with the request text (at most 300 characters, kept on the task, never in
the audit log) goes to the job seeker's agent or the business's account agent (else lead creator,
else the booking agent); one open task per interview and side. Staff then use "Change time" (or
"Cancel"), which closes the task; a call with nothing to change closes it with the answer
`no_change_needed`. See `docs/customer-app-api.md` §20.

### Status `rescheduled` everywhere

Interviews on a day (Team Lead today and checks, CEO Today, the interview list's "today" count,
the field "first interview here" check, the home-workplace first-interview rule) leave
`rescheduled` out; lists that read `offered` / `confirmed` never saw it. Offer counts
(`OFFER_STATUSES`) never counted it. The interview lists show the old row with "Rescheduled to
<time>" (`rescheduledTo`) and the new one with the time it replaced (`rescheduledFrom`), and never
"Result overdue" for a moved or cancelled one. A moved interview's photo link opens nothing.

## Endpoints

All staff routes: `Authorization: Bearer <staff token>`, roles call agent, field agent, Team Lead,
Manager, CEO; the scope above is checked on every request.

### `GET /interviews/:id/change-options`

```json
{
  "interviewId": "uuid", "code": "INT-00012", "canChange": true, "blockedReason": null,
  "rescheduleCount": 0, "agentLimit": 2, "needsSenior": false,
  "types": ["walk_in", "at_shop", "laboura_office"],
  "askedBy": ["business_owner", "job_seeker", "laboura"],
  "cancelReasons": ["business_filled_elsewhere", "business_closed_or_unavailable", "vacancy_changed", "booked_by_mistake", "job_seeker_does_not_want"],
  "walkInStart": "10:30", "walkInEnd": "18:00", "callingHoursStart": "09:00", "callingHoursEnd": "21:00",
  "currentType": "at_shop", "slotStartsAt": "…", "slotEndsAt": "…", "needsNewTime": false
}
```

`phone` is listed only when 3-way calls are switched on. `needsSenior`: the caller is an agent and
the chain already used its 2 changes.

### `POST /interviews/:id/reschedule`

Body `{ "date": "2026-12-08", "time": "11:00", "type": "at_shop", "askedBy": "job_seeker", "reason": "…" }`
(`time` optional for `walk_in`). `201`:

```json
{
  "interview": { "id": "uuid", "code": "INT-00013", "status": "offered", "slotStartsAt": "…", "slotEndsAt": "…", "interviewType": "at_shop", "replyDueAt": "…", "rescheduleCount": 1 },
  "rescheduledFrom": { "id": "uuid", "code": "INT-00012", "status": "rescheduled" },
  "messageSent": true, "callOwner": true, "hit": false
}
```

`messageSent: false` means neither WhatsApp nor SMS went: call him (the offer still stands, and
an offer nobody followed up is cancelled by the reply sweep without a hit, as for any offer).
Errors: `400` (input, time rules, suspended business, closed vacancy), `403` (scope,
`RESCHEDULE_LIMIT`), `404` (unknown, or another Manager tree), `409 INTERVIEW_NOT_CHANGEABLE`.

### `POST /interviews/:id/cancel`

Body `{ "reason": "booked_by_mistake", "note": "…" }`. `201`:
`{ "id", "code", "status": "cancelled", "cancelReason", "hit": false, "callJobSeeker", "callOwner" }`,
or for `job_seeker_does_not_want` `{ "status": "declined", "cancelReason": null, "hit": true|false, "callOwner", … }`.

### Changed answers

- `GET /interviews` rows carry `rescheduledTo` (`id`, `code`, `status`, `slotStartsAt`,
  `slotEndsAt`, `interviewType`) and `rescheduledFrom` (`id`, `code`, `slotStartsAt`,
  `rescheduleAskedBy`, `rescheduleReason`), plus the new columns.
- `GET /ceo|manager|team-lead/interviews` rows carry `rescheduledTo`, `rescheduledFrom`,
  `rescheduleAskedBy`, `rescheduleReason`, `rescheduleCount`, `cancelReason`, `needsNewTime`;
  "awaiting reply" leaves out offers that wait for a new time.
- The call agent's person page (`introductions`) carries `canChange`, `slotEndsAt`,
  `interviewType`, `rescheduleCount`, `rescheduledTo`, `cancelReason`, `needsNewTime`; the CEO /
  Manager / Team Lead job seeker page's `activity` rows carry `rescheduledTo` and `cancelReason`.
- Laboura Field's `GET /screens/field-selling/interviews/:id` carries `canChange`,
  `rescheduleCount`, `rescheduledTo`, `cancelReason`, `needsNewTime`.
- `GET /interviews/reply/:token` (P03) carries `needsNewTime`; `POST /interviews/reply/:token`
  answers `{ status: 'offered', timePassed: true }` for a yes after the slot.
- Follow-up kind `interview_time_change` (label "Change the interview time"); completing it by
  hand takes the answer `no_change_needed`.

## Messages

No new WhatsApp / SMS template and no changed text (owner, 4 Dec 2026: approved template texts
must not change; only templates that exist are used): a new time goes out as `interview_offer`, a
cancel for a business-side reason as `interview_cancelled`; everything else is a call by the agent
(the screens say who to call). The app notification `interview_cancelled` (not a WhatsApp
template) now reads "This interview is cancelled. Open Laboura for details." because staff cancels
use it too.

## Data (migration `20261219000000_interview_reschedule`, nullable or defaulted columns only)

`Interview.rescheduledFromId` (unique, self relation `rescheduledFrom` / `rescheduledTo`),
`rescheduleCount` (default 0), `rescheduleAskedBy`, `rescheduleReason`, `rescheduledAt`,
`rescheduledByStaffId`, `cancelledAt`, `cancelledByStaffId`, `cancelNote`, `needsNewTimeAt`;
status `rescheduled` added to the status list.
