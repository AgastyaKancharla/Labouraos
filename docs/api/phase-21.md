# Phase 21 API — attendance and reporting lines

Tasks 1 to 7.

## GET /staff/without-reporting-line

Who: CEO only.

Request: none.

Response: `200` array of staff who must have a reporting line and do not (call agents, field agents, Team Leads, Managers, Finance). Deactivated accounts are left out. The CEO is never in this list. Each item is the usual staff view: `id`, `code`, `name`, `email`, `role`, `teamLeadId`, `reportsToId`, `status`, `createdAt`, `deactivatedAt`.

Errors: `403` for anyone who is not the CEO.

Example:

```json
[
  {
    "id": "…",
    "code": "FIN-00012",
    "name": "Sneha Patel",
    "role": "finance",
    "reportsToId": null,
    "status": "active"
  }
]
```

Until a Team Lead, Manager or Finance is given a line, their login-code and device requests are handled by the CEO.

## GET /staff/reporting-tree

Who: CEO and Managers. A Manager sees their own part: themselves and everyone below them. The CEO sees everyone who is not deactivated.

Request: none.

Response: `200`

```json
{ "viewerId": "…", "people": [ { "id": "…", "code": "TL-00003", "role": "team_lead", "reportsToId": "…" } ] }
```

Errors: `403` for a Team Lead, agent or Finance.

## POST /staff/:id/reporting-line

Who: the CEO can move anyone. A Manager can move a call agent or field agent between Team Leads who are both in that Manager's teams. The agent must already be under that Manager.

Request:

```json
{ "reportsToId": "team-lead-id", "reason": "Team reshuffle", "moveOpenWork": true }
```

`reason` is required. `moveOpenWork` defaults to `true`.

The new line must match the role: an agent reports to an active Team Lead, a Team Lead to an active Manager, a Manager or Finance to the CEO, and the CEO to nobody. For an agent, `teamLeadId` is written to the same Team Lead.

When the move changes the agent's Team Lead and `moveOpenWork` is true, this month's target, pending follow-ups, open visit assignments and the businesses they account-manage stay with the person. When `moveOpenWork` is false, those items are reassigned to the previous Team Lead. If that Team Lead already has a target for the month, the agent's target stays on the agent.

Response: `201` the updated staff view.

Errors:

- `400` when the reason is missing, the new line is the wrong role or inactive, or the account is deactivated.
- `403` when a Manager moves someone outside their own teams.
- `404` when the staff id does not exist.

The reason and the before/after line are stored in status history and in the audit log (`staff.reporting_line_moved`).

## POST /staff

Creating staff now requires the same line. An agent may send `teamLeadId` or `reportsToId` (they must be the same person when both are sent). Both columns are stored. A Team Lead sends `reportsToId` of an active Manager. A Manager or Finance sends `reportsToId` of the CEO. A CEO sends neither.

Errors add: `400` "A call agent or field agent must report to an active Team Lead", "A Team Lead must report to an active Manager", "A Manager or Finance must report to the CEO", "The CEO reports to nobody".

## Task 2 — the working day

Times come from the server. A time sent in the request is ignored. One day per person: logging in again on a closed day is `400` "This day is already closed". Logging in when the day is already open returns today.

A Manager reading `GET /pricing` no longer receives the attendance settings (`shiftStart`, `shiftEnd`, `productionHoursFullDay`, `halfDayBelowHours`, `dayToleranceMinutes`, `lateGraceMinutes`, `shortBreakMinutes`, `lunchMinutes`, `idleAfterMinutes`, `casualLeavePerMonth`, `emergencyLeavePerMonth`, `refundPriorityWindowDays`). The CEO still reads and writes them. Defaults are 09:30–18:30, 8 production hours, half day under 4.5, 10 minutes tolerance and late grace, 15-minute short break, 30-minute lunch, "Still there?" after 30 minutes (was 10 before 21 Nov; 5–120 allowed), 1 casual and 1 emergency leave a month, refund priority 15 days.

`POST /calls` is `400` "Calls are placed only while you are Available" when the caller is not Available. `POST /telephony/callbacks/:id/assign` does not give the callback to someone who is not Available. It assigns the next Available call or field agent, or leaves the callback pending when nobody is Available.

### POST /attendance/login

Who: any staff member, for themselves.

Request: `{}`. A field agent must send `latitude` and `longitude`. Office staff may send them; they are not stored.

Response `201`: today (see `GET /attendance/today`). `lateMinutes` is 0 at `shiftStart` plus the grace, and the minutes after `shiftStart` once grace has passed.

Errors: `400` when a field agent sends no location, or the day is already closed.

Example:

```json
{ "date": "2026-11-10", "status": "available", "loginAt": "2026-11-10T04:00:00.000Z", "logoutAt": null, "lateMinutes": 0, "productionSeconds": 0, "breakSeconds": 0, "idleSeconds": 0, "shortfallSeconds": 28800, "clocks": { "shiftStart": "09:30", "shiftEnd": "18:30", "now": "2026-11-10T04:00:00.000Z" }, "flagged": false, "closedReason": null, "dayType": "open" }
```

### POST /attendance/logout

Who: any staff member, for themselves.

Request: none.

Response `201`: today, with `closedReason` `logout`. Session idle and the two-hour session limit do not call this.

Errors: `400` "Log in before changing status" when the day is not open.

### POST /attendance/status

Who: any staff member, for themselves.

Request: `{ "status": "available" }`. Allowed: `available`, `team_meeting`, `training`, `one_to_one`, `system_problem`, `short_break`, `lunch`.

Response `201`: today.

Errors: `400` when the status is `on_call`, `after_call_notes`, `on_visit`, `travelling` or `idle`, or when the day is not open.

A short break past 15 minutes, or lunch past 30, raises a `break_overrun` review flag for the Team Lead.

### POST /attendance/heartbeat

Who: any staff member, for themselves. The screen sends one while the person is using it.

Request: `{ "kind": "presence" | "activity" }` (21 Nov). `presence`: the console or Laboura Field is open and visible (about once a minute, no input needed). `activity` (or no body, as older apps send): a click, key or tap.

Response `201`: today. An activity heartbeat ends Idle and returns the person to Available; a presence heartbeat never ends Idle.

### GET /attendance/today

Who: any staff member, for themselves.

Request: none.

Response `200`: the same shape as login. Before the first login, `status` and `loginAt` are null and `shortfallSeconds` is a full day. While Available, Idle starts at whichever comes first (21 Nov): no heartbeat of any kind for 11 minutes (the console closed or hidden: `policy.presenceMinutes` 10 plus the screen's one minute), or no click, key, call or saved work for the "Still there?" setting plus one minute (`policy.idleAfterMinutes`, 30 by default, a CEO setting). Both count from the start of the current Available period at the earliest, so a call starts them again. After-call notes become Available after 2 minutes. `clocks.shiftStart` / `shiftEnd` are the person's own shift when one is set (`ownShift` true). `canResume` is true after a Log out today.

### POST /attendance/system-problem/:segmentId/approve

Who: that person's Team Lead, a Manager over them, or the CEO. Not the person themselves.

Request: none.

Response `201`: `{ "approved": true }`. Until this, the system-problem time is not production. A repeat approve is a no-op.

Errors: `403` for anyone else. `404` when the segment is not an open system problem.

### POST /attendance/business-check-in

Who: a field agent, for themselves. Sets On visit.

Request: none. The day must already be open.

Response `201`: today, `status` `on_visit`.

### POST /attendance/business-check-out

Who: a field agent, for themselves. Sets Travelling.

Request: none.

Response `201`: today, `status` `travelling`.

The call-status webhook sets On call when `answeredAt` is first stored, and After-call notes when an answered call receives `endedAt`. A call that was never answered does not change the status.

A nightly job closes any day still open from an earlier date (never today's, 21 Nov), at the last segment or heartbeat, with `closedReason` `auto_closed_no_logout` and `flagged` true.

## Task 3 — full days, half days, shortfall and the month

When a day closes (logout or the nightly close), its `dayType` is set from production time, with the settings `productionHoursFullDay` (8), `halfDayBelowHours` (4.5) and `dayToleranceMinutes` (10):

| Production | Day type | Shortfall |
|---|---|---|
| 8h − tolerance or more (7h 50m and up) | `full` | 0 |
| under 4.5h − tolerance (under 4h 20m) | `half` | 0 |
| in between | `full` | 8h − production |

Production above 8h is make-up time (`makeUpSeconds`). The month's make-up reduces the month's shortfall; what is left is the deductible shortfall. Make-up never crosses into another month and is not paid.

The nightly job (05:30 IST) also writes an `absent` day (`closedReason` `no_login`, no `loginAt`) for yesterday for everyone who marks attendance (not the CEO), is active, existed on that date, and has no day on it. Weekly days off (`weeklyOffDays`, Sunday to start, CEO setting hidden from Managers) are skipped. A day worked on a weekly day off is `off`: no shortfall, and all its production is make-up.

`GET /attendance/today` on a closed day now returns the stored shortfall (0 on a half day).

### GET /attendance/month?month=YYYY-MM&staffId=…

Who: the person (`staffId` left out means yourself); their Team Lead; a Manager over them; Finance and the CEO for anyone. Days and minutes only, no money.

Response `200`:

```json
{
  "staff": { "id": "…", "code": "CA-00007", "name": "Ravi", "role": "call_agent" },
  "month": "2027-02",
  "fullDays": 4, "halfDays": 1, "absentDays": 1, "offDaysWorked": 0,
  "paidLeaveDays": { "casual": 0, "emergency": 0, "total": 0 },
  "unpaidLeaveDays": 0,
  "lateLogins": { "count": 2, "days": [ { "date": "2027-02-02", "minutes": 15 }, { "date": "2027-02-06", "minutes": 30 } ] },
  "productionSeconds": 127260, "breakSeconds": 1200, "breakOverSeconds": 300, "idleSeconds": 1140,
  "shortfallSeconds": 4740, "makeUpSeconds": 4200, "deductibleShortfallSeconds": 540,
  "days": [
    { "id": "…", "date": "2027-02-01", "dayType": "full", "loginAt": "…", "logoutAt": "…", "lateMinutes": 0,
      "productionSeconds": 28800, "breakSeconds": 0, "breakOverSeconds": 0, "idleSeconds": 0,
      "shortfallSeconds": 0, "makeUpSeconds": 0, "flagged": false, "closedReason": "logout",
      "leaveKind": null, "leaveUnpaid": false, "change": null }
  ]
}
```

`breakOverSeconds` is break time past the allowance, break by break (15 minutes a short break, 30 minutes lunch). Today's open day is listed with `dayType` `open` and does not count in the totals of days or shortfall.

Errors: `400` "month must look like 2026-11"; `403` for anyone else; `404` unknown staff.

### POST /attendance/days/:dayId/day-type

Who: the person's Team Lead, a Manager over them, or the CEO. Never the person themselves (a Team Lead or Manager cannot change their own day).

Request: `{ "dayType": "full", "reason": "System was down from 1 PM" }`. `dayType` is `full` or `half`; `reason` is required.

A `full`, `half` or `absent` day can be changed. The change clears the day's shortfall (a changed full day counts as a whole day; a half day never carries shortfall) and keeps make-up time on a full day. It is kept: a later correction recalculates the clocks but not the day type. Every change is written to status history (`attendance_day`) and the audit log (`attendance.day_changed`).

Response `201`: the day row (as in the month summary), with `change: { byStaffId, at, reason }`.

Errors: `400` wrong day type, no reason, day still open, or a leave day; `403` anyone else; `404` unknown day.

### GET /attendance/days/:dayId/history

Who: anyone who may see that person's month.

Response `200`: `[ { "from": "half", "to": "full", "reason": "…", "changedByStaffId": "…", "changedAt": "…" } ]`, newest first.

## Task 4 — leave and corrections

Leave and corrections are asked for by everyone who marks attendance (Managers, Team Leads, agents, Finance). The CEO does not mark attendance and gets `403` on the asking routes.

**Routing (live, along the reporting line):**

| Who asks | Goes to | `routeReason` |
|---|---|---|
| Agent | their Team Lead | `team_lead` |
| Agent, casual leave taking them past 3 planned days in a month | their Manager | `over_limit` ("More than 3 planned days in a month") |
| Agent, their 3rd (or later) correction in a month | their Manager | `third_correction` ("Third correction this month") |
| Team Lead | their Manager | `team_lead_own` |
| Manager | the CEO | `manager_own` |
| Finance | the CEO | `finance_own` |
| Anyone with no line yet | the CEO | `no_line` |

Emergency leave never counts towards the 3 planned days. Pending casual requests count, so the limit cannot be split across requests.

**Escalation (no job; worked out when lists are read):** a request still with the Team Lead after 24 hours also shows for the Manager (`team_lead_24h`) and stays with the Team Lead. A request with the Manager for 48 hours (from when it reached them) also shows for the CEO (`manager_48h`). The first decision closes it for everyone; a later decision gets `409` with who decided. A forwarded request leaves the Team Lead and starts the Manager's clock.

**Who decides:** the Team Lead while it is with them; a Manager over the person while it is with the Manager (before the 24 hours, `403` "This request is still with the Team Lead"); the CEO at any time. Nobody decides their own request. A reason is required.

**Balances:** `casualLeavePerMonth` and `emergencyLeavePerMonth` are earned on the 1st of each month (a person created on the 1st earns that month; otherwise from the next 1st), with no limit on carry forward. The nightly job writes the accrual; reading a balance also fills any missing month.

**Nothing is blocked:** at approval, the first days up to the paid balance are paid leave and the rest unpaid leave (`AttendanceDay` rows with `dayType` `leave`, `leaveKind`, `leaveUnpaid`). Weekly days off inside the range are not leave days. A day the person already worked is left alone.

The person gets an SMS with each decision (`attendance_leave_decision` / `attendance_correction_decision`, to their routing phone; logged in `MessageLog` with `subjectType` `staff`).

Bell hook: `AttendanceRequestHooks` (`requestRouted`, `requestForwarded`, `requestDecided`) is called at each step; it only logs until Task 6 adds the bells.

### POST /attendance/leave

Who: Manager, Team Lead, call agent, field agent, Finance — for themselves.

Request: `{ "kind": "casual", "fromDate": "2027-05-03", "toDate": "2027-05-05", "reason": "Family function" }`. Whole days; `toDate` defaults to `fromDate`; at most three months.

Response `201` (the request view, used by every list below):

```json
{
  "kind": "leave", "id": "…", "staff": { "id": "…", "code": "CA-00007", "name": "Ravi", "role": "call_agent" },
  "status": "pending", "reason": "Family function",
  "where": "with_team_lead", "withTeamLead": true, "withManager": false, "withCeo": false,
  "routedToRole": "team_lead", "routeReason": "team_lead", "routeReasonText": "Sent to the Team Lead",
  "createdAt": "…", "forwarded": null, "decided": null, "canDecide": false,
  "leaveKind": "casual", "fromDate": "2027-05-03", "toDate": "2027-05-05", "days": 3,
  "paidDays": 0, "unpaidDays": 0,
  "casualDaysTakenThisMonth": 0, "casualDaysPendingThisMonth": 0, "overturned": null
}
```

`decided` is `{ at, by: { id, code, name, role }, role, reason }` once decided. `casualDaysTakenThisMonth` counts approved casual days in the month of `fromDate`.

Errors: `400` kind not casual/emergency, missing reason, bad dates, all weekly days off; `403` the CEO.

### GET /attendance/leave/balance?staffId=…

Who: the person (default), their Team Lead, a Manager over them, Finance, the CEO.

Response `200`: `{ "staffId": "…", "asOfMonth": "2027-05", "casual": { "earned": 5, "taken": 2, "paidTaken": 2, "unpaidTaken": 0, "left": 3 }, "emergency": { … } }`

Errors: `403` anyone else.

### POST /attendance/corrections

Who: as for leave, for themselves.

Request: `{ "date": "2027-05-10", "from": "09:30", "to": "10:15", "status": "available", "reason": "System was down, I was working 9:30 to 10:15" }`. `status` is `available` (default), `team_meeting`, `training` or `one_to_one`. Times are IST.

Response `201`: the request view with `kind` `correction`, `date`, `startAt`, `endAt`, `segmentStatus`, `monthNumber` (this person's nth correction in that month).

Errors: `400` missing reason, `to` not after `from`, time not yet passed, a leave day, or today with no login yet.

When approved: the range becomes one segment with `source` `correction`; overlapping segments are trimmed, split or removed and kept on the correction (`replacedSegments`); the login time moves earlier if the range starts before it (late minutes are worked out again); an absent day becomes a worked day; the day is recalculated (a day changed with Change day keeps its day type).

### POST /attendance/requests/:kind/:id/approve · …/reject

`kind` is `leave` or `correction`. Who: see "Who decides". Request: `{ "reason": "Covered by the team" }`.

Response `201`: the request view. Errors: `400` no reason; `403` not yours to decide, or your own; `404`; `409` already decided (`details.decidedBy` names who).

### POST /attendance/requests/:kind/:id/forward

Who: the person's Team Lead, while it is with them. Request: `{ "note": "Your call, busy week" }` (required). Response `201`: the request view, now with the Manager (`forwarded`).

### POST /attendance/requests/leave/:id/overturn

Who: a Manager over the person, for a Team Lead's decision; the CEO for any decision but their own. Once per request. Request: `{ "reason": "Wedding, approved" }` (required). Flips approved ↔ rejected: approving writes the leave days; rejecting removes future leave days and turns past ones back to absent. Response `201`: the view, with `overturned`. Corrections cannot be overturned.

Errors: `400` no reason, not decided yet, already overturned, or a correction; `403` anyone else.

### GET /attendance/requests/mine

Who: anyone who marks attendance. Their own leave and corrections, newest first.

### GET /attendance/requests/team

Who: Team Lead (their team), Manager (their tree), CEO (everyone). Pending requests and those decided in the last 30 days, with `where`.

### GET /attendance/requests/waiting

Who: Team Lead, Manager, CEO. What is waiting for the caller, each with `whyWithYou` and `whyWithYouText`: for a Team Lead, their team's requests with them; for a Manager, requests in their tree that are with the Manager (`team_lead_own`, `forwarded`, `team_lead_24h`, `over_limit`, `third_correction`); for the CEO, requests sent or escalated to the CEO (`manager_own`, `finance_own`, `no_line`, `manager_48h`), and Manager-stage requests of people with no Manager.

### GET /attendance/requests/decided

Who: Team Lead, Manager, CEO. Requests in their scope decided since Monday (IST), by anyone, with who decided.

## Task 5 — attendance reports and the live board

Who sees whom follows the reporting line: a Team Lead their team, a Manager their tree, the CEO everyone. Only people who mark attendance are listed (not the CEO). No money in any of these answers.

### GET /attendance/live

Who: Team Lead (their team), Manager (their tree), CEO (everyone). Finance and agents `403`.

Response `200`:

```json
{
  "asOf": "2027-06-07T04:30:00.000Z",
  "counts": { "short_break": 1, "idle": 1, "not_logged_in": 1, "overBreak": 1 },
  "people": [
    { "staff": { "id": "…", "code": "CA-00007", "name": "Ravi", "role": "call_agent" },
      "status": "short_break", "since": "2027-06-07T04:10:00.000Z", "loginAt": "…", "lateMinutes": 0,
      "productionSeconds": 600, "breakSeconds": 1200, "breakOverSeconds": 300,
      "overBreak": true, "idle": false, "idleSeconds": 0 }
  ]
}
```

`status` is the current status, or `not_logged_in`, `logged_out` or `on_leave`. `overBreak` is true while a short break is past 15 minutes or lunch past 30 (shown red). Reading the board applies the automatic statuses (Idle, end of after-call notes) first.

### GET /attendance/report?staffId=…&from=YYYY-MM-DD&to=YYYY-MM-DD

Who: the person (default), their Team Lead, a Manager over them, Finance, the CEO. Any range up to 92 days.

Response `200`: `{ staff, from, to, lateLogins: { count, days: [ { date, minutes } ] }, days: [ { date, dayType, loginAt, logoutAt, lateMinutes, productionSeconds, breakSeconds, breakOverSeconds, idleSeconds, shortfallSeconds, makeUpSeconds, hoursLostSeconds } ], totals: { productionSeconds, breakOverSeconds, idleSeconds, shortfallSeconds, makeUpSeconds, hoursLostSeconds, lateLogins, absentDays } }`. Hours lost = shortfall + idle.

Errors: `400` bad or reversed dates, range over 92 days; `403`; `404`.

### GET /attendance/team-summary?from=…&to=…

Who: Team Lead (their team), Manager (their tree), CEO and Finance (everyone).

Response `200`: `{ from, to, people: [ { staff, productionSeconds, hoursLostSeconds, lateLogins, absentDays } ], total: { people, productionSeconds, hoursLostSeconds, lateLogins, absentDays } }`.

### GET /attendance/month-sheet?month=YYYY-MM[&format=csv]

Who: Finance and the CEO only. Managers, Team Leads and agents `403`.

One row per person who marks attendance (active, or with days in that month), built from the same month summaries as `GET /attendance/month`:

- `paidDays` = full days + half days × 0.5 + paid leave days
- `unpaidDays` = absent days + unpaid leave days + half days × 0.5
- `deductibleShortfallMinutes` = the month's deductible shortfall, in whole minutes (part minutes dropped)
- `workingDays` = days in the month minus weekly days off and holidays; `holidays` = holidays on working weekdays. Holidays are paid days off but not working days, so they are not added to `paidDays`; Phase 22 uses `workingDays` for the salary division.

No rupee amounts (Phase 22). Every read is audited (`attendance.month_sheet_read`).

Response `200` (JSON): `{ "month": "2027-06", "rows": [ { "staffCode": "CA-00007", "name": "Ravi", "role": "call_agent", "workingDays": 26, "holidays": 0, "fullDays": 2, "halfDays": 1, "paidLeaveDays": 1, "absentDays": 1, "unpaidLeaveDays": 0, "paidDays": 3.5, "unpaidDays": 1.5, "deductibleShortfallMinutes": 9 } ] }`

With `format=csv`: `text/csv`, file `attendance-month-sheet-2027-06.csv`, columns `Staff code,Name,Role,Working days,Holidays,Full days,Half days,Paid leave days,Absent days,Unpaid leave days,Paid days,Unpaid days,Deductible shortfall (minutes)`. No other personal data. A cell starting like a formula is written as text.

Errors: `400` bad month; `403`.

## Public holidays (owner decision, Master Guide Attendance)

The CEO keeps the holiday list per year. A holiday is a paid day off for everyone and behaves exactly like a weekly day off (one helper, `WorkingDaysService`, answers "is this a working day?" for both):

- nobody is marked absent on it;
- leave that spans it does not use a leave day for it;
- time worked on it is make-up (`dayType` `off`), never shortfall or a half day;
- it is left out of target pace (expected pace counts working days only) and of the month's working days (`workingDays` and `holidays` on the month summary and the month sheet).

Changing the list re-works the affected dates automatically, from the 1st of the current month (IST) onward, past days included. Earlier months are closed and left alone. A date that becomes a holiday loses its absent rows and leave days (the leave request's paid/unpaid split is worked out again, so the day goes back to the balance); worked days become `off`. A date that becomes a working day again gets back the leave days of approved requests that cover it, worked days become full/half again, and a past date with no login and no leave is marked absent.

Every change is audited (`attendance.holiday_added`, `attendance.holiday_changed`, `attendance.holiday_removed`, `attendance.holidays_set`).

### GET /attendance/holidays?year=2027

Who: any staff member. Response `200`: `{ "year": 2027, "holidays": [ { "id": "…", "date": "2027-01-26", "name": "Republic Day", "weekday": 2 } ] }`. `year` defaults to this year.

### PUT /attendance/holidays/:year

Who: the CEO only. Replaces that year's list. Request: `{ "holidays": [ { "date": "2027-01-26", "name": "Republic Day" } ] }`. Response `200`: the year's list.

Errors: `400` a date outside the year, a date listed twice, a missing name or a bad date; `403` anyone else.

### POST /attendance/holidays

Who: the CEO only. Request: `{ "date": "2027-08-18", "name": "Local festival" }`. Response `201`: the holiday.

Errors: `400` bad date or no name; `403`; `409` already a holiday.

### PATCH /attendance/holidays/:id

Who: the CEO only. Request: `{ "date"?: "2027-08-19", "name"?: "…" }`. Moving the date re-works both dates. Response `200`: the holiday. Errors: `400`, `403`, `404`, `409` the new date is already a holiday.

### DELETE /attendance/holidays/:id

Who: the CEO only. Response `200`: `{ "removed": true }`. Errors: `403`, `404`.

`GET /attendance/month` also returns `workingDays` (days in the month minus weekly days off and holidays) and `holidays` (`[{ date, name }]`).

## Task 6 — notification bells

Every staff role has a bell with only its own notifications. A notification
says where the work is done (`link`, a path inside the web app, without
`/app`) and **clears by itself** when that work is done, whoever did it and
from whichever screen; `clearedBy` and `clearedReason` record it. There is
never more than one open notification per person, kind and record.

Kinds (closed list) and who gets them:

| Kind | Who | Clears when |
| --- | --- | --- |
| `leave_request`, `correction_request` | The approver it is with now: the Team Lead; the Manager when it is over a limit, forwarded, a Team Lead's own, or unanswered by the Team Lead for 24 hours (it stays with the Team Lead too); the CEO for a Manager's or Finance's own, a request with no line, or unanswered by the Manager for 48 hours | It is decided (`request_approved` / `request_rejected`, by the decider), or it leaves that person (`forwarded`, by the Team Lead) |
| `request_decided` | The person who asked (informational) | They mark it seen (`seen`) |
| `break_overrun` | The person's Team Lead, when a short break passes 15 minutes or lunch 30 (Settings) | The break ends (`break_ended`, by the person) |
| `system_problem` | The person's Team Lead | It is approved (`approved`, by the approver) |
| `agent_idle` | The agent's Team Lead, after more than 30 minutes Idle | The agent is back (`idle_ended`) or the day closes |
| `review_flag` | For a flag about an agent: their Team Lead and Manager; about a Team Lead: their Manager; about a Manager or Finance: the CEO; about nobody in particular: the Managers. Money flags (payment overdue/mismatch, payout checks): the CEO and Finance. "Vacancy added to your business": the account agent | The flag is resolved or dismissed (`flag_resolved` / `flag_dismissed`, by the resolver) |
| `hit_reversed` | The CEO and the Manager of whoever reversed the hit (informational) | Seen, or the flag is resolved |
| `hit_reversal_needs_manager` | The Team Lead's Manager | The flag is resolved |
| `in_person_onboarding_review` | The account agent's Team Lead | The Team Lead verifies the business (flag resolved) |
| `no_reporting_line` | The CEO; also the Managers for agents and Team Leads | A line is set (`line_set`) or the account is deactivated |
| `refund_needs_ceo` | The CEO: refunds above Finance's limit, outside the rules, or sent by Finance | Approved or rejected (`payment_approved` / `payment_rejected`, by the approver) |
| `refund_ready_to_pay` | Finance: refunds within their limit waiting, and approved refunds to pay | Paid (`payment_succeeded`, by who paid) or turned down |
| `bank_credit_unmatched` | Finance | Matched or ignored (`credit_matched` / `credit_ignored`) |
| `payout_failed` | Finance | The payout succeeds (`payment_succeeded`) |
| `refund_priority` | Task 7: the agent working on someone in the close-to-refund window (who registered the job seeker, or the business's account agent), their Team Lead and their Manager. No rupees | He leaves the window (`offer_made`, by who booked the interview; `replacement_found`; `left_window`) |
| `first_interview_overdue` | N2: the registering agent's Team Lead, for a paid job seeker with no interview 10+ days after paying | An interview is booked, or he leaves the guarantee |
| `shortage_task` | N3: the Team Lead the shortage task is assigned to | The task closes (`supply_appeared` / `no_open_vacancies`) |

Money kinds carry rupee amounts and go only to the CEO and Finance — never to a
Manager. Bells about job seekers name them by code only.

**How they stay current.** The screens' actions (a request routed, forwarded,
decided or overturned; a status change; a flag raised or resolved) update the
bells at once. A background job (`notification-sweep`, every 5 minutes) and every
bell read (at most every 15 seconds per role) re-check what changes with the
clock alone: escalation after 24 and 48 hours, idle agents, breaks running
over, money waiting, people without a line. Each change made in the web
process is also pushed to the recipient's open screens on the live channel
(`GET /live/events`, event `notification`, data `{ kind, change: "opened" | "cleared" }`),
so the bell reloads at once; the web app also reads the bell every 30 seconds,
which brings the changes the background worker makes.

### GET /notifications/bell

Who: every staff role (CEO, Manager, Team Lead, Finance, call agent, field agent). Only the caller's own notifications.

Request: none.

Response `200`:

- `openCount` — open notifications;
- `unseenCount` — open and not yet seen;
- `latest` — the latest 20 open, newest first;
- `doneToday` — cleared since midnight IST, latest first, with who did it;
- `asOf`.

Each notification: `id`, `kind`, `title`, `body`, `link`, `subjectType`, `subjectId`, `status` (`open` / `cleared`), `seen`, `createdAt`, `seenAt`, `clearedAt`, `clearedReason`, `clearedBy` (`{ id, code, name, role }` or null).

Errors: `401` without a staff login.

Example:

```json
{
  "openCount": 3,
  "unseenCount": 1,
  "latest": [
    {
      "id": "6c1f…",
      "kind": "leave_request",
      "title": "Deepa Nair (CA-00042) asks for 1 day of casual leave",
      "body": "Sent to the Team Lead",
      "link": "/team-lead/requests?kind=leave&id=9b2e…",
      "subjectType": "leave_request",
      "subjectId": "9b2e…",
      "status": "open",
      "seen": false,
      "createdAt": "2026-11-20T04:12:00.000Z",
      "seenAt": null,
      "clearedAt": null,
      "clearedReason": null,
      "clearedBy": null
    }
  ],
  "doneToday": [
    {
      "id": "0a7d…",
      "kind": "break_overrun",
      "title": "Kiran Kumar (CA-00043): short break over 15 minutes",
      "status": "cleared",
      "clearedAt": "2026-11-20T06:02:00.000Z",
      "clearedReason": "break_ended",
      "clearedBy": { "id": "…", "code": "CA-00043", "name": "Kiran Kumar", "role": "call_agent" }
    }
  ],
  "asOf": "2026-11-20T06:30:00.000Z"
}
```

### GET /notifications?status=open|cleared|all&kind=…&limit=50&before=…

Who: every staff role; only the caller's own.

Request (query, all optional): `status` (default `all`), `kind` (one from the list above), `limit` (1–200, default 50), `before` (ISO time: only notifications created before it, for paging).

Response `200`: `{ "openCount": 3, "unseenCount": 1, "total": 41, "items": [ …notifications, newest first ], "asOf": "…" }`.

Errors: `400` unknown `status` or `kind`, bad `limit` or `before`; `401`.

Example: `GET /notifications?status=cleared&kind=leave_request&limit=2` →

```json
{ "openCount": 3, "unseenCount": 1, "total": 12, "items": [ { "id": "…", "kind": "leave_request", "status": "cleared", "clearedReason": "request_approved", "clearedBy": { "id": "…", "code": "TL-00003", "name": "Ravi Shankar", "role": "team_lead" } } ], "asOf": "…" }
```

### POST /notifications/seen

Who: every staff role.

Request: `{ "ids"?: ["…"] }` — the given notifications of the caller, or every open one when `ids` is left out. Ids that are not the caller's are ignored.

Seen is not cleared: the notification stays open until its work is done. The exception is the informational kinds (`request_decided`, `hit_reversed`): reading them is the work, so they clear (`seen`, by the reader).

Response `201`: `{ "seen": 2, "cleared": 1 }`.

Errors: `400` `ids` is not a list of strings; `401`.

### POST /notifications/:id/seen

Who: every staff role. Marks one of the caller's notifications as seen.

Response `201`: the notification.

Errors: `404` no such notification for the caller (someone else's id is "not found", never "forbidden"); `401`.

Example: `POST /notifications/6c1f…/seen` → `{ "id": "6c1f…", "status": "open", "seen": true, "seenAt": "2026-11-20T06:31:00.000Z", … }`

## Task 7 — close to a refund: the 15-day priority

Finding a job takes about a week, so the warning starts `refundPriorityWindowDays`
(Settings, default 15) days before a refund falls due. Everyone inside the window
is a **priority**:

- **Job seekers:** paid, the 30-day guarantee runs out within the window, no
  suitable offer yet (no interview booked since paying, cancelled ones aside), the
  refund not already ended (declined, no reply, no-show) or paid, not placed,
  deactivated or closed.
- **Businesses:** a dropped-out placement whose refund falls due within the window
  (counted from the dropout report, `replacementSearchDays`), claim not turned
  down, no accepted replacement, no refund yet.

Days left are whole days rounded up (4 days and 1 hour is 5). Buckets: `0-5`,
`6-10`, `11-15`. `MoneyAtRiskService` (`GET /targets/money-at-risk`) uses the same
window from the policy for both of its lists; the old 7- and 5-day constants are
gone.

**Listed first wherever work is planned:** the call agent's Call next and work
list (`GET /call-work/queue`, `GET /call-work/home`: `priority: true`, `daysLeft`), and matching
(`GET /vacancies/:id/shortlist`: each match carries `priority` and `daysLeft`; a
priority candidate is shown before others with an equal match and never pushed
past a better match or someone who passes the filters). The bells
(`refund_priority`, Task 6) open when someone enters the window and clear when
he leaves it; the notification sweep checks every 5 minutes.

### GET /close-to-refund?who=&bucket=&teamLeadId=&agentId=&format=

Who:

| Role | Sees | Rupees | CSV |
| --- | --- | --- | --- |
| CEO | everyone | yes | yes |
| Finance | everyone, names left out (personal data masked) | yes | yes |
| Manager | people worked by anyone in their tree | no | yes, without rupees |
| Team Lead | their team's people | no | no |
| Call / field agent | their own people | no | no |

Request (query, all optional): `who` (`job_seekers`, `businesses`, `all`), `bucket`
(`0-5`, `6-10`, `11-15`), `teamLeadId` (that Team Lead's team), `agentId`,
`format=csv` (a download instead of JSON).

Response `200`:

- `windowDays`, `asOf`;
- `buckets`: `[{ bucket, count, jobSeekers, businesses, atStakePaise? }]`;
- `totals`: `{ count, jobSeekers, businesses, atStakePaise? }`;
- `rows`, soonest first: `kind` (`job_seeker` / `business`), `id` (job seeker id, or the placement id), `code` (JS-… or the placement code), `name`, `trade`, `daysLeft`, `bucket`, `deadline`, `priority: true`, `agent` (`{ id, code, name }`), `businessId`, `businessName`, `atStakePaise` (CEO and Finance only: the ₹499 paid, or the placement fee).

`atStakePaise` is left out entirely for Managers, Team Leads and agents.

CSV columns: Kind, Code, Name (not for Finance), Trade, Days left, Bucket, Deadline, Agent code, Agent, At stake (Rs) (CEO and Finance only).

Errors: `400` unknown `who` or `bucket`; `403` a team or agent outside the caller's scope, or a CSV for anyone below Manager; `401`.

Example (Team Lead): `GET /close-to-refund?bucket=0-5` →

```json
{
  "asOf": "2026-11-20T06:30:00.000Z",
  "windowDays": 15,
  "buckets": [
    { "bucket": "0-5", "count": 1, "jobSeekers": 1, "businesses": 0 },
    { "bucket": "6-10", "count": 0, "jobSeekers": 0, "businesses": 0 },
    { "bucket": "11-15", "count": 0, "jobSeekers": 0, "businesses": 0 }
  ],
  "totals": { "count": 1, "jobSeekers": 1, "businesses": 0 },
  "rows": [
    {
      "kind": "job_seeker",
      "id": "4f0c…",
      "code": "JS-00198",
      "name": "Ramesh Gowda",
      "trade": "Electrician",
      "daysLeft": 3,
      "bucket": "0-5",
      "deadline": "2026-11-23T05:10:00.000Z",
      "priority": true,
      "agent": { "id": "…", "code": "CA-00042", "name": "Deepa Nair" },
      "businessId": null,
      "businessName": null
    }
  ]
}
```

## Call agent and field agent fixes, decided 21 Nov (Master Guide rev 202)

### Staying signed in

- **A login code once a day.** A call or field agent who had a login code accepted today (IST) on this approved device and app signs in again that day with the password only (`auth.login.succeeded` audit row carries `withoutCode: "code_accepted_earlier_today"`). A new code is needed on another device, the next day, after the device was approved again, and after every session was ended by a password change, reset, lock, deactivation or a senior ending a session (`Staff.sessionsRevokedAt`). Authenticator roles still type their authenticator code.
- **Day-long sessions** (`SessionDayService`): while the person's attendance day is open (logged in, not logged out or closed) and the session's device is still approved, the 1-hour idle and 2-hour limits do not end the session. The CEO (no attendance) gets the same for the IST day the session began. Safety cap: the end of the person's own shift + 2 hours (never before the old 2 hours from sign-in, never past midnight IST). Outside an open day the old rule applies, so Log out or a closed day ends a session older than 2 hours at the next request; both apps also sign out when the person presses Log out.
- **Refresh tokens for every session on a device.** Laboura Field keeps `POST /auth/field/refresh`. The office web app renews at `POST /auth/session/refresh` `{ sessionId, refreshToken, deviceId }` → `{ accessToken, refreshToken, sessionId }` (single use, office sessions only, 20 a minute per connection; `401` with `reason` `idle` / `max_length` / `revoked` when the session is over). Both apps renew on a `401` and repeat the request once before signing out.
- **Temporary passwords last 72 hours** (was 24).
- **Bells** `login_code_request` and `device_approval_request` for every login-code request and new-device request: an agent's Team Lead and the Manager above (an owner account under a CEO: the CEO); a Team Lead's device: the Manager, else the CEO; a Manager's or Finance's device: the CEO. They open on the Login codes screen and clear when the code is given, used, refused or runs out, or the device is approved or refused (also by the notification sweep). No phone numbers.

### Own shifts

`Staff.shiftStart` / `shiftEnd` ("HH:MM" IST, null = the company shift from Settings). Lateness, the late grace, a half day of leave's working half, the shift shown on CA14 / Laboura Field and the sign-in cap use it.

- `GET /attendance/shifts` (Team Lead: own team; Manager: own tree; CEO: everyone) → `{ companyShift: { start, end }, people: [ { staffId, code, name, role, shiftStart, shiftEnd, own } ] }`.
- `PUT /attendance/shifts/:staffId` `{ shiftStart, shiftEnd, reason? }` — both "HH:MM", end after start, 1–14 hours; or both `null` to go back to the company shift. Team Lead (own team), Manager (own tree), CEO; never one's own. Audited `staff.shift_changed` with before/after. `403` outside the actor's team, `400` bad times.
- For other modules: `AttendanceService.shiftOf(staffId)` and the helpers in `src/modules/attendance/staff-shift.ts` (`shiftFor`, `shiftStartOn`, `shiftEndOn`, `onShiftAt`).

### Closing and reopening a day

- `POST /attendance/resume` — "Resume my day": the person ended today with Log out and carries on the same day. The day opens again as Available from now; the time in between is not counted; audited `attendance.day_resumed`. `400 DAY_NOT_RESUMABLE` for a day closed any other way, `400 DAY_NOT_STARTED` before Log in. `POST /attendance/login` after a Log out today answers `400 DAY_ALREADY_ENDED` "… press Resume my day".
- `POST /attendance/days/:dayId/reopen` `{ reason }` — the person's Team Lead, a Manager over them or the CEO reopens **today's** closed day (an earlier day is put right with a correction). Audited `attendance.day_reopened` with the reason. `400` no reason / not today / still open / no login, `403` outside the team or one's own day.

### Saved work is activity

Any successful write (`POST`/`PUT`/`PATCH`/`DELETE`, not `/attendance/*`, `/auth/*`, `/live/*`) by someone who marks attendance counts as activity (`AttendanceActivityInterceptor`, at most once a minute per person): present, the "Still there?" clock starts again and Idle ends. So in Laboura Field interview attendance, registrations and selections are work, not idle. Laboura Field also sends presence heartbeats while it is open and activity heartbeats on taps.

### Back from lunch?

After the lunch or short-break allowance both apps ask "Back from lunch?" / "Back from your break?"; one tap sets Available. The Team Lead's over-the-break bell is unchanged.

### Calls during a visit; On call never sticks

When a call ends for someone who was On visit or Travelling when it started (a field agent at a shop or on the road), the status goes straight back to On visit / Travelling, not After-call notes and Available, so the shop time keeps counting. Everyone else gets the 2 minutes of After-call notes, then Available. On call with no answered, unended call record behind it (the end event was lost, or the mock telephony never sends one) ends by itself after 2 minutes, at the call's own end time when there is one; and On call never lasts longer than 2 hours.

### Hardening after the independent check (21 Nov)

- A wrong-password lock (5 tries) asks for a login code again at the next sign-in, like every other lock (`Staff.sessionsRevokedAt`).
- The "code accepted earlier today" shortcut also needs the same browser or app family and platform (`userAgentFamily`, versions ignored) as the sign-in that had the code; otherwise a code is asked for.
- A sign-in without a code that ends a session still in use, or comes from a network not seen today, rings the Team Lead and the Manager above (`signed_in_without_code`, informational; audit `auth.login.without_code_alert`). Their Login codes screen lists today's alerts: `GET /login-codes/without-code` (Team Lead, Manager, CEO; only bells addressed to the caller).
- `POST /attendance/resume` answers `400 DAY_CHANGED_BY_SENIOR` "Ask your Team Lead to reopen your day" once a senior changed how the day counts; `canResume` is then false. A Reopen (or Resume) clears `dayTypeChangedById/At/Reason`; the old values are kept in the audit row's `before`.
- Each Resume is counted (`AttendanceDay.resumeCount`, on today's view and the day rows of `GET /attendance/month` and the attendance report); the second one on a day rings the Team Lead (`day_resumed_again`).
- Background polls do not keep the idle clock alive: the office web app sends `X-Laboura-Background: 1` on GET requests made while nobody used the page for a minute (and on the live stream), and those never move `StaffSession.lastActivityAt`. Outside an open attendance day the 1-hour idle sign-out works again. (CEO and Finance unchanged for now.)
- One tab owns the phone (10 Dec 2026): the first console tab holds a browser lock (`laboura-browser-phone`, Web Locks API) for as long as it is open and is the only one that logs in to the calling system. A later tab of the same browser shows "The console is open in another tab. The phone works there." and takes the phone by itself when the first tab closes. A browser without Web Locks behaves as before (every tab logs in). Different browsers or computers are not covered.
- After-call work hold (10 Dec 2026): `POST /attendance/after-call-hold` (no body; same roles as the heartbeat). The console sends it every 30 seconds while "Call ended · Save outcome" is open. While the status is After-call work, After-call work then ends 90 seconds after the last sign instead of after 2 minutes, never more than 10 minutes after the call ended (`AttendanceDay.afterCallHoldAt`). Response `{ held: true | false }`; `false` when the status is anything else or the 10 minutes are used up. A sign from before this After-call work began is ignored. Saving the outcome still ends it at once.
- Two tabs of one session: while the access token works, the web app renews with the bearer `POST /auth/refresh` (the single-use refresh token is used only after it ran out), and a tab that renews shares the new tokens with the other tabs (BroadcastChannel `laboura-session`).
- Refresh-token reuse: the token renewed less than a minute ago, presented again, is refused without ending the session (a second tab); presented later, it ends the session (`auth.refresh_token_reused`) and the next sign-in needs a login code.

### Last fixes after the re-check (21 Nov)

- `POST /auth/refresh` (bearer renewal) is never activity: it does not move `lastActivityAt`, like the refresh-token routes, so a web tab renewing every 14 minutes still reaches the 1-hour idle sign-out outside an open day.
- A refresh token presented again from the same device id and the same browser or app family (most likely a renewal answer lost on a weak network) ends the session (`endedReason` `refresh_reused`, refusal reason `expired`) but keeps today's login code: the person signs in again with the password. From another device or family it is a full revoke (a code again).
- The "signed in again without a code" bell counts the old session as live only if it was used for real (not a background poll) in the last 5 minutes.
- One `day_resumed_again` bell per person per day, updated in place with the count. Resume waits 2 minutes after Log out (`400 RESUME_TOO_SOON`).
- The web app waits up to 2 seconds for another tab's renewed token before signing out on a refused renewal.

## Attendance start and console layout (Master Guide rev 206, decided 22 Nov)

### The day starts at sign-in

- For call agents, field agents, Team Leads and Managers, the first successful sign-in of the IST day (`POST /auth/login` or `POST /auth/login/verify-code`, web console or Laboura Field) opens the attendance day in the new status **`start_of_day`** (`AttendanceService.openAtSignIn`, through `StaffSignInHooks` → `AttendanceSignInHook`). Lateness, grace and the own shift are measured from that sign-in. A sign-in never fails because of attendance.
- A day already open is left alone. A day that ended — Log out (press Resume my day), or closed by a senior or the night clean-up — is never reopened by signing in.
- CEO, Finance and owner accounts are unchanged (Finance still starts the day with `POST /attendance/login`, as Available; an owner account's day still starts by itself as Available).
- Laboura Field may send `latitude` and `longitude` with the sign-in body; they are kept on the day (`loginLat`/`loginLng`). Without them the day still opens, `GET /attendance/today` answers `locationSaved: false` for a field agent, and Laboura Field saves the location with `POST /attendance/login { latitude, longitude }` (allowed on an open day with no location; otherwise it just returns today).
- `POST /attendance/login` stays for compatibility: for these roles it opens the day in `start_of_day` when it is not open yet, and otherwise returns today.
- `GET /attendance/today` also opens the day the same way when the caller's session (`sid`) was created today (IST) and the day has not opened (a sign-in from before this rule, or a failed start).
- `POST /attendance/resume` and a Team Lead's Reopen bring these roles back to `start_of_day` (the status picker), not Available.

### Start of day

- Not production and not a break: unproductive. `GET /attendance/today` adds `startOfDaySeconds` and `startsAtSignIn`; `AttendanceDay.startOfDaySeconds` (migration `20261207100000_attendance_start_of_day`) is kept per day and shown in `GET /attendance/month` (`startOfDaySeconds` on the month and each day), `GET /attendance/report` (each day and `totals`), `GET /attendance/team-summary` (each person), `GET /attendance/live` (each row, and `counts.startOfDay`), `GET /team-lead/attendance` rows and `GET /ceo/attendance` rows.
- Shown, never picked: `POST /attendance/status { "status": "start_of_day" }` is `400`. The picker shows Active (the name shown for `available`; the code value is unchanged), Team meeting, One-to-one, Training, System problem, Short break, Lunch.
- Nobody in Start of day receives calls or new work: incoming-call routing and `POST /calls` need `available`; the missed-call hand-out (`onShiftCallAgents`), WhatsApp and referral lead assignment (`loadLeadAgents`) and app sign-up calls skip anyone whose open status is `start_of_day` (`NOT_IN_START_OF_DAY`).
- More than 15 minutes in Start of day rings the person's Team Lead (the Manager for a Team Lead) — bell kind `start_of_day_long`, subject the attendance day, once per person per day, from the notification sweep and the Team Lead's / Manager's bell read; cleared (`start_of_day_ended`) as soon as they pick a status, or when the day closes. No rule was given for a Manager in Start of day: nobody is rung.
- `after_call_notes` is shown as **After-call work** everywhere; it still lasts 2 minutes, then Active.

### Another ID approved → payment link (removed 25 Nov, rev 211)

- **Replaced (Master Guide rev 211):** the order is now Consent → Selfie → Payment → ID check, so the automatic ₹499 link after an approved other ID is gone (`IdApprovedPaymentLinkService` removed). The approval itself is unchanged.
- When a Team Lead, Manager or the CEO approves a PAN, driving licence or voter ID (`POST /team-lead/registrations/:id/check`, `POST /identity/job-seekers/:id/other-id/decision`, `POST /identity/job-seekers/:id/registration-check` with `verdict: "ok"`) of a job seeker who **has paid** (`paid_waiting_id`), he becomes `active`, `guaranteeStartsAt` is set (the later of the payment and the approval), the status history gets `guarantee_started_id_passed`, audit `job_seeker.guarantee_started`, he gets `guarantee_started` (WhatsApp first, SMS backup) and the agent who holds him gets the informational bell `guarantee_started`.
- The answer carries `followUp: { status: "sent" | "none" | "skipped", reason }` (was `paymentLink`): `sent` + `guarantee_started`, or `none` + `not_paid_yet` / `already_started`.
- A rejected other ID ("Fake · flag it") of a paid job seeker sends `id_check_failed_refund` (what went wrong, "contact us for a full refund").
- Old history rows `payment_link_after_id_approval:*` and bells `payment_link_after_id` still display.
- The link page says "Usually checked within 2 hours during working hours." after the card photo.

## Aadhaar partly verified (4 Dec 2026)

Design: `docs/design/aadhaar-partly-verified-design-2026-12-04.md`. A genuine Aadhaar (UIDAI's signature, 18+) whose name does not match the registered name stays `pending` (`vendor = uidai_secure_qr`) for the Team Lead, as since 3 Dec. Now:

- **Staff wording.** `GET /job-seekers/:id/registration-status` (and the screens built on it: CA08c, Laboura Field FA10b/c/e, the stuck box) gives `steps.idCheck.reason = "Aadhaar partly verified · waiting for Team Lead"` and `steps.idCheck.partlyVerified { status, reason, hint, tellHim, nameKind, registeredName, nameOnAadhaar, anotherIdRequested }`; the call agent profile (`GET /call-work/people/:ref`) has the same object as `partlyVerified`, and the CEO / Manager / Team Lead job seeker page has it as `registration.idCheck.partlyVerified`. Each route keeps its own read scope; nothing new is shown to anyone who could not already see the person. `nameKind` (`src/modules/aadhaar-qr/partly-verified.ts`): `matched`, `spelling`, `initials`, `order_or_missing_words`, `different_surname`, `very_different`.
- **Job seeker.** `/registration/:token/status` and the customer app's job seeker home carry `idCheck.partlyVerified` and `idCheck.anotherIdRequested` (booleans only, never the Aadhaar name).
- **Side by side.** `GET /team-lead/registrations` rows waiting for this Team Lead's own decision carry `comparison { name, dateOfBirth, gender, area, mobile { last4, linkedToAadhaar }, summary, decisionClass A|B|C, needsCall, dateOfBirthChanges }`; `GET /identity/job-seekers/:id/aadhaar-check` carries it (and `anotherIdRequestedAt`) only for a viewer who may decide it now. Rows also carry `needsTeamLead`; `summary.toCheck` counts those and `summary.automatic` the rest (shown folded on T-Verify).
- **Decision** (`POST /team-lead/registrations/:id/check`, `POST /identity/job-seekers/:id/other-id/decision`, `.../registration-check`), body `verdict`:
  - `ok` on a partly verified Aadhaar needs `samePerson: true`; when the names are very different or another surname (class B) or the date of birth differs (class C), also `spokeToHim: true` and `note` (the reason). `400` otherwise, nothing changed. On approval the job seeker's `name` becomes the Aadhaar name, and `dateOfBirth` the Aadhaar's full date when it differs or was not typed, in the same transaction as the check (audit `job_seeker.details_from_aadhaar`, before/after written as `[changed]` like every job seeker edit, with the reason).
  - `not_same` (Aadhaar only) with `rejectKind: "mistake"` (ID not verified: failed check, no flag, check recorded as `not_verified`) or `"on_purpose"` (the existing fake path: `registration_suspect` flag for the Manager, check `fake`); `note` required. `fake` on an Aadhaar means `on_purpose`.
  - `another_id`: the Aadhaar keeps waiting; `IdentityVerification.anotherIdRequestedAt/ByStaffId` are set (once), audit `identity.another_id_requested`, the job seeker gets his registration link again (existing `consent_link` template, WhatsApp first, SMS backup) and the agent who holds him an `agent_reminder` bell. Not a registration check.

## Starting work on a day of approved leave (3 Dec 2026 test round)

Agastya: "take a corporate approach" — never attendance and paid leave for the same day.

- `GET /attendance/today` carries `onApprovedLeave: true` while the day is not started and today is a full day of approved leave (one full-day request, or two half days joined). On such a day the sign-in does **not** open the day by itself.
- `POST /attendance/login` on such a day answers `409 ON_APPROVED_LEAVE` ("You're on approved leave today. If you start work, today's leave is cancelled and the day goes back to your leave balance.") unless the body has `cancelTodaysLeave: true`. The web app and Laboura Field show that warning with "Start work and cancel today's leave" / "Stay on leave".
- With the confirmation, under the person's leave lock (`LeaveService.cancelDayForWork`): the day loses its leave; each request covering it loses that date — a one-day request becomes `status: 'cancelled'`, a request starting or ending on it is shortened, one running through it is split (the later days move to a new approved request with the same decision); paid and unpaid days are worked out again from the days, and approved leave of that month on that was unpaid is paid from the day given back (`payFromNewBalance`). Audited per request as `leave.day_cancelled_by_work`; whoever approved the leave gets a `leave_day_cancelled` bell (for your info). The day then starts as usual (Start of day, normal lateness).
- A half day of leave is kept: the other half is worked, and the day starts without the confirmation (as before).
- A cancelled request cannot be overturned (`400`).

## HR letters and policy sign-off (HR wave 3, 10 Dec 2026)

Code: `src/modules/hr-letters/`. Roles: `hr` and `ceo` unless a route says CEO only. Every route is audited (`HrAuditInterceptor`, reads too) and the writes add their own row with field names, the letter number and version, never a value from a letter. The drafted wording is the owner's "Laboura HR letters and policy sign-off: draft for lawyer review"; none of it is legal advice and none of it can be used until the CEO approves it.

**Templates are data.** `HrLetterTemplate` and `HrPolicy` hold one row per key and version (`draft` or `approved`). A row is never edited: new wording is a new version (`POST .../versions`, CEO only), and only the CEO can mark a version approved (`PUT .../approve` with `{ version }`, idempotent; approver and time are kept). The drafted letters and the ten policies are put in as DRAFT version 1 when the server starts (`HrLettersSeedService`, an upsert that changes nothing that exists). A draft can never be issued, previewed or signed: `409`.

| Route | Who | What |
|---|---|---|
| `GET /hr/letter-templates` | HR, CEO | Every template with its versions, the lawyer's open points (`reviewNotes`) and the placeholders that are typed when issuing. Bodies hold `{{placeholders}}`, never an amount. |
| `POST /hr/letter-templates/:key/versions` | CEO | New draft version (`title`, `body`, `reviewNotes`; a new key also needs `kind`, `refPrefix`, `needsMoney`). Unknown placeholder, unclosed block, or an amount or `pay_*` placeholder in a letter that is not `needsMoney`: `400`. |
| `PUT /hr/letter-templates/:key/approve` | CEO | `{ version }`. |
| `GET /hr/policies`, `POST /hr/policies/:key/versions`, `PUT /hr/policies/:key/approve` | HR+CEO read, CEO write | The same for policies (`title`, `summary`, `appliesTo`, `optionalFor` roles). |
| `GET /hr/policies/pending-count` | HR, CEO | `{ people, missing, approvedPolicies, byRole }`: how many people still owe a signature at the latest approved version. Counts only. |
| `GET /hr/people/:id/letters` | HR, CEO | The person's letters: number, template and version, hash, dates, `canDownload`, and `text`. For a letter that carries pay `text` is `null` and `canDownload` false unless the caller is the CEO. |
| `POST /hr/people/:id/letters/preview` | HR, CEO | The filled text, or `{ ok: false, missing: [...] }`. A pay template is `403` for HR. |
| `POST /hr/people/:id/letters` | HR, CEO | `{ templateKey, inputs? }` (`templateVersion` optional, must be approved). A pay template is `403` for HR. |
| `POST /hr/people/:id/money-letters` | CEO only | The same with `pay: { probation, confirmed }`, each `{ basicPaise, hraPaise?, otherPaise? }` as integers; gross is added up on the server. |
| `GET /hr/letters/:id/file` | HR, CEO | The private PDF (`staff-letters/<staffId>/<ref>.pdf` in the agreements bucket), `no-store`, audited. A pay letter is `403` for HR. |
| `POST /hr/letters/:id/acknowledge` | HR, CEO | The signed copy came back (`acknowledgedAt`). |

**Making a letter.** Values come from the server (name, code, designation, joining date, team lead, notice days, offer date, place and nature of work by role, the policies for the role, the date, who signs); typed values (`inputs`) are dates, whole numbers, short text, a fixed choice or a yes/no that switches a `{{#flag}}…{{/flag}}` paragraph, each checked by its kind. A name the records own cannot be typed. A letter is refused (`422` with `missing: [{ key, label, hint }]`) while any detail it needs is missing: nothing is left blank. The letter number (`APPT-2026-000001`, prefix per template, year in India) comes from `HrLetterCounter` in one `INSERT … ON CONFLICT … RETURNING` inside the transaction that writes the letter, so two letters never share a number (a failed letter uses none). `StaffLetter` keeps the template key and version, the exact rendered text, its SHA-256, the file key, who issued it and when. The PDF is made by the same hand-written PDF writer the CA pack uses for invoices (`finance/ca-pack/invoice-pdf.ts`, now with a multi-page layout in `hr-letters/letter-pdf.ts`): no library, no service. English letters only (the standard PDF fonts have no Kannada).

**HR never sees money.** The offer and appointment letters carry the pay annexure (`needsMoney`): only the CEO makes them, HR gets a row with no text and no file, and the templates and every answer to HR are free of amounts (a test checks the JSON, the PDFs HR can open and the audit rows). Pay is integer paise.

**Policy sign-off.** `StaffPolicyAcceptance`: one row per person, policy and version (unique). `GET /hr/people/:id/policy-acceptances` lists the policies for the person's role with `state` `signed`, `older_version` (signed before the latest approved version), `missing` or `optional`, plus `requiredCount` and `signedCount`. `POST /hr/people/:id/policy-acceptances` (JSON, or multipart with the signed scan in `file`) takes `{ policyKeys, method: "signed_paper" | "on_screen" }`, records each at its latest approved version, and answers `409` if any is already recorded for that version or has no approved version. `POST .../policy-acceptances/scan` adds the scan later (PDF or photo, 10 MB, magic bytes checked; stored under `staff-policy-scans/<staffId>/`); `GET .../policy-acceptances/:acceptanceId/scan` opens it (audited). No sign-in gate was added to the live consoles.

**Staff-facing gate (later).** `HrPoliciesService.pendingCount()` / `signOffSummary(staffIds)` are what a gate would read. A gate would add `GET /staff/me/policies` (the caller's own `forPerson`) and a screen shown after sign-in while `required > signed`, recording `method: "on_screen"` through a new staff-side route; this PR deliberately stops short of that. The onboarding checklist (#366) is not on `main`: its list can call `HrPoliciesService.signOffSummary` (exported by `HrLettersModule`) for a "policies signed n of m" item.

Migration `20261231000000_hr_letters_policies`: five new tables (`HrLetterTemplate`, `HrPolicy`, `HrLetterCounter`, `StaffLetter`, `StaffPolicyAcceptance`), additive, row level security on each.
## HR training and certification

HR and the CEO only (`@RequireRoles('hr','ceo')`, PII masking and HR audit interceptors on). No money, no personal details.

- `GET/POST /hr/training/courses`, `PUT /hr/training/courses/:id`: a course has a key, a title, a kind (orientation, compliance, skill), the roles it is for, an optional pass mark and an optional validity in months. A course is retired with `{active:false}`, not deleted.
- `POST /hr/training/assign`: to named people, or `{everyone:true}` for everyone active in the course's roles (the CEO is never assigned). A person who already has the course open is skipped. Due date defaults to 14 days.
- `GET /hr/training/records?staffId&courseId&status` and `PUT /hr/training/records/:id/complete`: status is worked out (to do, overdue, done, failed, expired). A course with a pass mark needs a score; a pass sets the certificate's expiry. A retake or a renewal is a new assignment; an expired certificate stops showing once a newer passed record exists.
- `GET /hr/training/summary`: counts for the board.
- Not built: self-service view of a person's own certificates, sending the training to the Field app, certificate PDFs, and a bell for overdue training.

Screen: HR `HR-Training`.
## HR waves 5 and 6: probation, reviews, improvement plans, scorecard

HR and the CEO only; audited; no money in any answer. The CEO's own record is never reachable (404).

- `GET /hr/performance/probation?withinDays=`: people still on probation, soonest end first, with `daysLeft`, `reminderDue` (14 days) and `overdue`.
- `GET/POST /hr/performance/people/:id/reviews`: kinds probation, yearly, adhoc; ratings 1 to 5 on five fixed question keys. A probation review needs a `decision`: `confirm` stamps `StaffProfile.confirmedOn`; `extend` needs `extendedTo` (after the current end, at most 3 months later) and moves `probationEndsOn`; `end` is recorded only (the exit itself is the CEO's step). `POST /hr/performance/reviews/:id/share` releases it to the person.
- `GET/POST /hr/performance/people/:id/pips`, `POST /hr/performance/pips/:id/check-ins`, `PUT /hr/performance/pips/:id/close`: plans run 30 to 60 days, 1 to 5 goals, one running plan per person; closing with `exit` is CEO only.
- `GET /hr/performance/scorecards?year&month` and `GET /hr/performance/people/:id/scorecard`: attendance days, late minutes, call-quality average and the month's targets as set. Nothing is recomputed; actual against target stays on the manager screens.
- Not built: Manager/Team Lead writing reviews, the person acknowledging in the Field app, confirmation/extension letters (need lawyer templates), the reminder bell for probation ending (the board shows it).

Screens: HR `HR-Probation`, `HR-Reviews`, `HR-Performance`.
## HR reports and HR data retention (HR plan PRs 27 and 28, 10 Dec 2026)

Plan: `docs/plans/hr-complete-console-plan-2026-12-09.md` (1.11, 4.2, 5.5, 5.6). Code: `src/modules/hr-reports/`, `src/modules/hr/hr-retention.ts`, `src/jobs/hr-retention.job.ts`. Screen: HR-Reports (`/hr/reports`, "HR numbers").

**Reports** (read-only; `hr` and `ceo` only, everyone else `403`; counts and percentages by role, never a name, code, phone, salary or other money, customer data or the CEO's own record; every call writes the usual `hr.viewed` row). `?month=yyyy-mm` (default this IST month; a future month, a month before 2020 or a malformed one is `400`).

- `GET /hr/reports/summary?month=` — everything below in one answer: `{ month, headcount, movement, absenteeism, leave, documents, tenure }`.
- `GET /hr/reports/headcount` — by role: `active`, `notSignedInYet`, `deactivated`, plus `total`.
- `GET /hr/reports/movement?month=` — 12 months ending at `month`: `joiners`, `leavers`, `headcountStart`, `headcountEnd`, `averageHeadcount`, `attritionPercent` (leavers ÷ average headcount × 100, one decimal; `null` with nobody on the books); `byRole` for the chosen month. A "leaver" is a deactivation (`StaffAwayPeriod`, else `Staff.deactivatedAt`); a person who comes back is not a joiner and one who leaves twice counts twice.
- `GET /hr/reports/absenteeism?month=` — by role: `people`, `workingDays` (full, half, absent and leave days; weekly off, holidays and today's open day are out), `absentDays`, `leaveDays`, `absenteeismPercent` (absent ÷ working × 100; approved leave is not absence). Owner accounts have no attendance and are left out.
- `GET /hr/reports/leave?month=` — approved leave requests that start in the month, by `kind` (`casual`, `emergency`): `requests`, `days` (approved days), `paidDays`, `unpaidDays`.
- `GET /hr/reports/documents` — required joining-file items still missing (rejected counts as missing; "not needed" as done), for people who have not left: `people`, `complete`, `incomplete`, `missingItems`, `byRole`, `byItem` (label and count).
- `GET /hr/reports/tenure?month=` — people on the books on the month's last day (today for the current month) by band: under 3 months, 3 to 6, 6 to 12, 1 to 2 years, 2 years or more (`total` and `byRole`).
- `GET /hr/reports/csv/:report?month=` — `report` is `headcount`, `movement`, `absenteeism`, `leave`, `documents`, `documents-items` or `tenure` (`404` otherwise). `text/csv` attachment `hr-<report>-<month>.csv`, `Cache-Control: no-store`, formula-safe cells. Audited by `hr.report_downloaded` (report name, month, row count, column names) and, as for every CSV, by the server's list-export row.

**Retention job** `daily-hr-retention` (02:30 IST, after the general clean-up; JOB_CATALOG key `hrRetention`; "Run now" works). Rule (`src/modules/hr/hr-retention.ts`, all periods marked **lawyer to confirm**): the ID, address and police-check papers (`id_proof`, `pan_card`, `driving_licence`, `address_proof`, `police_verification`) of a person whose `Staff.deactivatedAt` is 6 months or more ago lose their free-text `note` and `expiresOn`; the `StaffDocument` row, its `kind` and its `status` stay as history. Other kinds, people still working (or reactivated), payslips, payroll, invoices and every customer record are never touched.

- **Dry run is the default**: `HR_RETENTION_DRY_RUN` unless set to `0`. A dry run counts (`peopleDue`, `documentRowsDue`) and deletes nothing. Set it to `0` on the worker only after the lawyer confirms the periods.
- Each run writes a `JobRun` row and one audit row `hr.retention_run` (actor `system`, entity `HrRetention`) with counts only: `dryRun`, `filesWired`, `peopleDue`, `documentRowsDue`, `documentRowsCleared`, `filesRemoved`, `failed`; field names `note`, `expiresOn` when rows were cleared. One person at a time; one failing person does not stop the rest.
- **Not wired yet:** the stored files. `StaffDocument` has no file columns on main; they come with PR #365 (`feat/hr-document-files`). The job already deletes files through a small interface (`HR_DOCUMENT_FILE_REMOVER`, `HrDocumentFileRemover`); until a remover is provided (the private `AgreementDocumentStorage` store, after #365 merges) `filesWired` is `0` and `filesRemoved` is `0`.
## HR cases: discipline, grievances, POSH (HR plan PR 25-26, 28 Dec 2026)

Code: `src/modules/hr-cases/`. Migration `20261228143700_hr_cases_discipline_grievance_posh` (additive: `Staff.poshCommittee` default false, tables `StaffDisciplinaryCase`, `StaffGrievance`, `PoshCase`, row level security on). Every time limit lives in `hr-case-limits.ts` and is **provisional, lawyer to confirm** (Q-L5, Q-L8): reply 3 days, hearing notice 2 days, appeal 7 days, grievance 15 days, POSH inquiry 90 days. Free text is 3-300 characters, job only; Aadhaar-shaped numbers, phone numbers and email addresses are 400. Letters are not built: each step is only recorded. Audit rows name the case by id and the fields by name, never a value.

- **Discipline** (`hr`, `ceo`; audited like every `/hr` route): `GET /hr/discipline` (`?status=`, `?staffId=`; answer carries `categories`, `decisions`), `GET /hr/discipline/:id`, `POST /hr/discipline` (`staffId`, `category`, `summary`: opens the case and issues the show cause, reply due after the reply limit), `POST :id/reply` (`summary?`), `POST :id/hearing` (`hearingAt`, `hearingByStaffId`: only after the reply, or once the reply date has passed; at least the notice limit ahead; the officer is not the person concerned nor who raised it), `POST :id/decision` (`decision` of `no_action|warning|final_warning|suspension|termination`, `note?`; only after the hearing time has come; `termination` is the CEO's alone, 403 otherwise; `no_action` closes at once), `POST :id/appeal` (HR records it, inside the appeal window, not after `no_action`), `POST :id/appeal-decision` (CEO only: `upheld|reduced|set_aside`, closes the case), `POST :id/close` (a decided case once the window is over). A step out of order is `409`. A case about the HR person is the CEO's alone (404 for HR); nobody opens a case about themselves.
- **Grievances** (`hr`, `ceo`): `GET /hr/grievances` (`?status=`; `categories`, `outcomes`), `GET /hr/grievances/:id`, `POST /hr/grievances` (`raisedByStaffId`, `aboutStaffId?`, `category`, `summary`; the owner and due date are chosen by the server), `POST :id/start`, `POST :id/close` (`outcome`, `note?`; owner or CEO only). Routing: HR first (fewest open), else the CEO; never the person complained about nor anyone above or below them in the reporting line, nor the person who raised it; a complaint about HR goes to the CEO, about a CEO to the other CEO. The person complained about and their line get 404; if the recorder cannot read the complaint back the answer is `{ id, routed: true }`.
- **POSH** (own route group, behind `PoshCommitteeGuard`): `GET /posh/cases`, `GET /posh/cases/:id`, `POST /posh/cases` (`complainantStaffId`, `respondentStaffId`, `receivedAt?`; no text is stored), `POST :id/inquiry`, `POST :id/conclude` (`substantiated|not_substantiated|withdrawn`). Open only to the CEO and to an active `hr` or `manager` flagged `poshCommittee`; the flag is read from the database on every request, so an HR person who is not flagged gets 403 on every route. A party to a case, and anyone in the respondent's reporting line (the CEO excepted), get 404. Every view (list and case) writes `posh.list_viewed` / `posh.viewed` (case id only) before anything is returned; if the row cannot be written the request fails. `GET /posh/committee` and `PUT /posh/committee/:staffId` (`{ member: boolean }`) are the CEO's alone (audit `posh.committee_changed`, field name only).
- Web: `HR-Discipline` and `HR-Grievances` in the HR portal. No POSH screen yet.
## HR wave 4: hiring pipeline

HR and the CEO only (`@RequireRoles('hr','ceo')`, PII masking and HR audit interceptors on).

- `GET/POST /hr/hiring/openings`: HR asks to hire (role, headcount, needed-by, note). `POST /hr/hiring/openings/:id/approve` is **CEO only** and sets the monthly pay range in paise; HR only ever sees `salaryRangeSet`. `POST /hr/hiring/openings/:id/close` with `{filled}`.
- `GET/POST /hr/hiring/candidates`, `GET /hr/hiring/candidates/:id`: the phone is stored encrypted, shown as `phoneLast4`. Consent is recorded with its version.
- **Consent later and same-phone warning (13 Dec 2026):** `PUT /hr/hiring/candidates/:id/consent` `{consent: true}` (HR and CEO) records consent on a candidate added without it, with the same version as ticking it on the Add form; repeating it changes nothing and writes no second audit row (`hr.candidate_consent_recorded`, field names only); refused with 409 for a joined, rejected or withdrawn candidate. `POST /hr/hiring/candidates/phone-check` `{phone, openingId?}` answers `{matches: [{id, name, stage}]}` for candidates with the same mobile on the same opening (none for a different opening; no opening matches only candidates without one); it is a full-number lookup like any other (30 an hour per person, `429` above that; a lookup that finds someone writes a `search.full_number` audit row with the last 4 digits only, screen `hr_candidate_phone_check`). The warning never blocks adding. A mobile that itself starts with 91 is no longer cut: only a country code before all 10 digits is dropped.
- `PUT /hr/hiring/candidates/:id/stage`: moves follow the allowed table (applied, screening, interview, selected, offer sent, offer accepted, joined). Selected needs consent and a "go" round; rejected/withdrew need a reason category and set `deleteAfter` (6 months); joined needs the id of a staff record with the same role.
- `POST /hr/hiring/candidates/:id/rounds`, `PUT /hr/hiring/rounds/:id/result`: rounds are recorded by HR on the interviewer's behalf; scores 1 to 5 on five fixed questions; audit logs keep field names only.
- **Interview kits (11 Dec 2026):** `GET /hr/hiring/kits` (kits with every question, `good` = what a 5 looks like, `poor` = what a 1 looks like); `PUT /hr/hiring/candidates/:id/track` `{track: 'job_seeker'|'business'|null}` (call agent candidates only; refused once a kit round is scheduled); `track` is also accepted on `POST /hr/hiring/candidates`. `POST .../rounds` takes `roundNo` 1-4 (kind and `kitKey` come from the kit; 409 when that number is already scheduled or done unless it ended in hold); without `roundNo` the round is generic as before. A kit round's result needs scores for exactly its questions, `go` or `no_go`, a reason category for `no_go` and a note of 10 to 300 characters. `GET /hr/hiring/candidates/:id` adds `kit` (rounds with status and average %, `allGo`) and rounds carry `kitKey` and `roundNo`. Moving to `selected` with any kit round needs all four rounds `go` (409 `ROUNDS_NOT_DONE`). `StaffProfile.callTrack` (call agents) is copied from the candidate at create-login and editable with `PUT /hr/people/:id/profile`.
- **Interviewer list (13 Dec 2026):** `GET /hr/hiring/interviewers` (HR and the CEO) gives `{rows: [{id, code, name, role}]}` of everyone who can be chosen: not deactivated, role CEO, Manager, Team Lead, HR, call agent or field agent (`INTERVIEWER_ROLES`, the same list `POST .../rounds` checks). The CEO is on it for the "Manager or CEO" round. `POST .../rounds` answers 400 with a plain reason: unknown person, has left, or role cannot interview.
- Not built yet: the job that deletes candidates past `deleteAfter`.

Screens: HR `HR-Openings`, `HR-Candidates`, `HR-Candidate`; CEO `C-HrOpenings`.
## HR onboarding and exit checklists (10 Dec 2026)

Roles `hr` and `ceo` only. The two lists are in code (`src/modules/hr/staff-checklist.ts`); no salary is ever shown.

- `GET /hr/people/:id/checklist/:list` (`:list` = `onboarding` or `exit`): `{ list, started, lastWorkingOn, steps[], requiredCount, requiredDone, openCount, lateCount, complete }`. Each step: `key, label, help, kind (auto|manual), required, allowNotNeeded, needsDate, state (done|open|not_needed), note, onDate, dueOn, late, doneAt, detail`. The CEO's own record and a role without a joining file are 404.
- `PUT /hr/people/:id/checklist/:list/:key` body `{ status: 'done' | 'not_needed' | 'open', note?, onDate? }`. `open` takes an answer back. An `auto` step (login, first sign-in, device, calling phone, bank account, joining file, UAN, ESI number, account closed) is ticked by the system and refuses `done`; `not_needed` (PF, ESI, police check, assets) needs a short reason (2 to 200 characters, no Aadhaar-shaped number). `resignation_recorded` needs `onDate` (the last working day: not before the joining date, not more than a year ahead). Audited as `hr.checklist_marked` (list, step and answer only, never the note).
- `GET /hr/checklists?list=onboarding|exit`: everyone with a required step still open, late first. Onboarding: not yet closed and either not signed in yet or joined in the last 90 days. Exit: a recorded resignation, or an account closed in the last 60 days.
- Timers (red when late): ESI registration 10 days after joining; final pay 2 working days after the last working day (weekly days off and public holidays do not count); relieving and experience letters 10 days after it.
- `GET /hr/overview` now fills `due.esiTimers` (people with a late ESI step) and `due.exitsInProgress`.
## HR staff papers: the scan or photo itself (10 Dec 2026)

Roles `hr` and `ceo` only (finance, manager, team lead, agents get 403).

- `POST /hr/people/:id/documents/:kind/file` — multipart field `file`; PDF, JPEG, PNG, WebP or HEIC, up to 10 MB; the first bytes must match the type. Only for a paper the checklist asks for (not for the CEO's own record). Saves into the private document store at `staff-docs/<staffId>/<kind>/<uuid>.<ext>`, sets the paper to `received` (a replacement removes the old file and resets to `received`). Audited as `hr.document_file_uploaded` (names and kinds only). Answers with the person, as `GET /hr/people/:id`.
- `GET /hr/people/:id/documents/:kind/file` — the file, inline, `Cache-Control: private, no-store`. Every open is audited as `hr.document_file_viewed`.
- `DELETE /hr/people/:id/documents/:kind/file` — removes the file; the paper becomes `rejected` (unless it was `not_needed`), note "File removed". Audited as `hr.document_file_removed`.
- The checklist items carry `hasFile`, `fileName`, `fileUploadedAt` and never the storage path.

## HR onboards end to end (joiner requests; changed 12 Dec 2026, owner decision: no CEO approval)

HR and the CEO (`@RequireRoles('hr','ceo')`, PII masking and HR audit interceptors on). Its own module, `HrJoinersModule`, listed after `StaffModule` in `AppModule` on purpose: importing the staff module any earlier registers `/staff/:id` before `/staff/sessions`.

- `GET /hr/joiners` and `POST /hr/joiners`: HR saves a joiner: `name` (or the `candidateId` of a candidate whose offer was accepted), `role` (call agent, field agent, team lead, manager, finance, quality auditor; never `ceo` or `hr`), `reportsToId` (the boss; `teamLeadId` is still read for agents), `joinedOn`, optional `email`, and optional `probationPaise` and `confirmedPaise` (both, whole rupees; probation may not exceed confirmed). With the pay the request is `approved` at once ("ready: make the login"), without it `requested` ("pay not set yet"). A Quality Auditor has no pay (400 if given) and only one per Manager (409).
- `GET /hr/joiners/bosses?role=` lists who a joiner of that role can report to: Team Leads for agents, Managers for Team Leads and auditors, the CEO for Manager and Finance.
- `POST /hr/joiners/:id/approve` (HR or CEO) is now "set or change the pay": `probationPaise` and `confirmedPaise`, the last write wins while the request is open; it records `paySetByStaffId` and `paySetAt`. Both roles see the two figures on joiner answers; HR sees no other money.
- `POST /hr/joiners/:id/reject` (CEO only) and `POST /hr/joiners/:id/cancel` (HR or CEO) close a request that is not yet made into a login.
- `POST /hr/joiners/:id/create-login` makes the login once, through `StaffService.createStaff` on the caller's own authority (HR creates every role except CEO and HR accounts, interns and owner accounts; every other rule of the staff screen applies), sets the probation pay as the starting salary from the joining month (`PayrollService.setStartingSalary`, only when no salary exists), and moves the candidate (if any) to `joined`. A role on the salary sheet needs its pay first (409 "Pay not set yet"). The temporary password is in this one answer only. A failure creating the login puts the request back; a failure setting the pay (a closed month) leaves the login made with `paySet: false` for the CEO to fix on the pay screen. Two clicks make one login (the second is 409).
- Audit: `hr.joiner_requested`, `hr.joiner_pay_set`, `hr.joiner_login_created` (and `_cancelled`, `_rejected`) hold field names only; `staff.created` names HR.

Screens: HR `HR-Joiners`; CEO `C-HrJoiners`.

## HR exits and full and final settlement (10 Dec 2026)

Money rule: HR never sees money. HR and the CEO start and track an exit (dates, checklist, interview, rehire mark, timers). The settlement statement with amounts is Finance (prepares, pays) and the CEO (approves) only. HR sees only the status (`not_started`, `prepared`, `approved`, `paid`) and the 2-working-day due date. Relieving and service letters carry no amounts. Tables: `StaffExit`, `StaffSettlement`, `SettlementSetting` (migration `20261230000100_hr_exits_settlements`, additive, row level security on, one open exit per person by a partial unique index).

**HR and CEO (`@RequireRoles('hr', 'ceo')`, audited by `HrAuditInterceptor`, money keys stripped for HR):**
- `POST /hr/exits` body `{ staffId, reasonCategory (resignation | end_of_probation | termination | absconding | other), resignedOn?, noticeDays?, lastWorkingDay, noticeOutcome? (served | shortened | pay_in_lieu) }`. `resignedOn` is required for a resignation; `noticeDays` defaults to the HR profile's. One open exit per person (409). It also ticks the exit checklist's "Resignation recorded" with the last working day. The CEO's own record is 404.
- `GET /hr/exits?status=open|closed|all`, `GET /hr/exits/:id` (adds `interviewQuestions`): `{ id, staff, reasonCategory, resignedOn, noticeDays, lastWorkingDay, noticeOutcome, status (in_progress | settled | closed), interview, rehireMark, settledOn, closedOn, settlement: { status, dueOn, late }, lettersDueOn, checklist: { required, done, late }, checklistPath }`.
- `PUT /hr/exits/:id` any of `reasonCategory, resignedOn, noticeDays, lastWorkingDay, noticeOutcome, interview, rehireMark (eligible | not_eligible | review)`. The interview is `{ answers: { <fixed key>: 1 to 5 }, comment? }` (keys: `work_content, manager_support, training, workload, growth, would_recommend`; the comment is up to 300 characters, no phone or Aadhaar number). Dates and notice are fixed once the CEO approved the settlement. A closed exit is read-only. Audited as `hr.exit_started`, `hr.exit_updated` (field names only).
- `POST /hr/exits/:id/close`: needs a paid settlement, a rehire mark and the last working day reached; closes the account with the existing `StaffService.deactivateStaff` (work to teammates, sessions ended; its own rules apply, e.g. only the CEO closes a Manager or HR account) and sets the exit `closed`.

**Finance and CEO (`/finance/...`, HR, Managers, Team Leads and agents get 403):**
- `GET /finance/settlements`: every open exit (and those settled or closed in the last 90 days) with its settlement: `lines[] { key, label, kind (earning | deduction | recovery), paise, detail }`, `earningsPaise, deductionsPaise, netPaise` (below zero = the person owes the company), `dueOn`, `status (draft | approved | paid)`, who prepared, approved and paid, `paidOn`, `paidRef`.
- `POST /finance/exits/:id/settlement` (Finance or CEO) works it out from the last working day; again while still a draft. Body (all optional, integer paise): `incentivePaise, bonusPaise, expenseClaimsPaise, advanceRecoveryPaise, otherRecoveries [{ label, paise }]` (up to 5). The rest is computed: pay for the days on staff in the month of the last day (`PayrollService.leaverMonthPay`, the payroll rules; the month is left off the salary sheet while the settlement carries it, and a month already on a sheet is not paid again), unused leave only when the setting is on (default off), gratuity = basic x 15 / 26 x completed years from the qualifying years (setting, default 5), statutory lines only for the payroll switches that are on, notice pay not served = monthly gross / 30 x days only when the exit says `pay_in_lieu`. Final wages are due 2 working days after the last working day (`addWorkingDays`, Sundays and holidays skipped). The incentive, bonus, expense claims and advances have no record in the app: Finance enters them.
- `PUT /finance/settlements/:id/approve` (CEO only) body `{ netPaise }` must equal the net he saw (409 otherwise).
- `PUT /finance/settlements/:id/paid` (Finance only) body `{ paidRef, paidOn?, paidFrom? }`: a UTR is needed when the net is above zero (same shape check, uniqueness, closed bank day and month lock rules as salaries); a nil or owed net needs none. It sets the exit `settled` and ticks the checklist's "Final pay paid".
- `GET /finance/settlements/settings`, `PUT /finance/settlements/settings` (CEO) `{ gratuityQualifyingYears (1 to 30), leavePayEnabled }`.
- Audit rows (`settlement.prepared`, `.approved`, `.paid`, `.settings_set`) hold field names only, never an amount. Bells: `settlement_to_prepare` (Finance, from the last working day), `settlement_needs_ceo` (CEO), `settlement_to_pay` (Finance); none carries an amount.

## HR Today (12 Dec 2026, plan package P0-A)

`GET /hr/today` (`@RequireRoles('hr','ceo')`, PII masking and HR audit interceptors on; every other role 403, no token 401). One read-only call for the HR landing page. `GET /hr/overview` is unchanged and stays as the page's fallback. No migration.

Answer:
- `asOf`: the IST day, `yyyy-mm-dd`.
- `rows[]`: only rows with `count > 0`, ordered late, due, then info; inside a tone, the order of the keys below. Each is `{ key, tone, count, detail, people[] }`; `people` has at most 5 entries `{ id, code, name, role, dueOn, daysLeft }`, soonest first (`daysLeft` is negative when late, null without a date). A saved joiner with no login yet has `code: ''` and the joiner request's id.
- Keys: `joining_soon`, `not_signed_in`, `week1_test_due`, `week1_training`, `esi_due`, `papers_missing`, `paper_expiring`, `probation_ending`, `confirmed_pay_waiting`, `policies_unsigned`, `wording_drafts` (`count` = letter templates with no approved version, `detail` = policies with none), `final_pay_due`, `exit_letters_due`, `discipline_overdue`, `grievances_open` (`detail` = past due), `complaints_open`, `leave_waiting`, `training_overdue`, `insurance_renewal` (`detail` = days to the soonest renewal), `insurance_not_enrolled`. Grievances, complaints, leave waiting, wording drafts and training overdue are counts with `people: []`.
- `people`: `working`, `joiningSoon`, `notSignedInYet`, `onProbation`, `leftThisMonth`. `byRole[]`: role, working, not signed in yet. `attendance`: `{ signedIn, onLeave, notIn, off }` or null before anyone has signed in today (owner accounts and roles without attendance left out). `hiring`: `{ openings, openSeats, byStage }` (seven funnel stages, zero when empty). `month`: `{ month, joined, left, attritionPercent, absenteeismPercent }`.
- Never in the answer: any `*Paise` field, salary, phone, PAN, address, email, a leave kind, or the text of a case, grievance or complaint. Audit: one `hr.viewed` row naming the route.

## Registration status in the call agent console (owner, 18 Dec 2026)

"Like how the Registration status is shown in CEO, same in Agent console."

- `GET /call-work/people/:ref/registration-status` (call agents only; `:ref` = id or `JS-` / `BZ-` code). Same read scope as `GET /call-work/people/:ref`: every job seeker except for a matchmaker-lane agent (403), every business; a referral partner or an unknown ref is 404.
- **Job seeker:** `{ type: 'job_seeker', id, code, name, status, guarantee { days, paidAt, startsAt, paidWaitingForId, daysLeft }, consents[], registration { phoneVerified, consentsGranted, consentsAsked, consentAt, selfieAt, hasSelfie, idCheck, paymentAt } }` — the same steps as the CEO / Manager / Team Lead profile (`CeoJobSeekersService.registrationStatus`, which shares `registrationOf` and `guaranteeOf` with the profile). No amount, salary floor, payment, refund or history; a passed ID check has `last4: null` and no name match.
- **Business:** `{ type: 'business', id, code, name, status, check, suspension { since, until, permanent }, noDocuments, accountAgent, agreement { signedAt, signedName, signedRole, version, noBypassMonths }, callRecordingConsent, verification { household, runsFromHome, autoCheck, proofs, mapsPlaceName, otherLicences }, detailsLimited }` (`CeoBusinessesService.registrationStatus`). No fee, GST or penalty percent, no pause or suspension reason, no owner photos. For a business the agent does not hold (M2, `agentSeesFullBusiness`): `detailsLimited: true`, no signer name or role, no proofs, no check reasons, no Maps place.
- Web: `web/src/screens/shared/RegistrationStatus.tsx` — `SeekerRegistrationSteps`, `agreementRows`, `verificationRows` (also used by `C-JobSeeker` and `C-Business` for the CEO, Manager and Team Lead) and `AgentRegistrationStatusCard` ("Registration status") on CA04 (job seeker and business), CA08c and CA13b.
