# Calls at any time: the 9 AM – 9 PM calling window removed (owner decision, 5 Dec 2026)

Owner (Agastya, 5 Dec): staff may call whenever they want. The 9 AM – 9 PM calling-hours lock is gone from the server, the office web, Laboura Field and the customer app.

## What changed (Pass = done and tested)

| Area | Before | Now | Result |
|---|---|---|---|
| Server: placing a call (`POST /calls`) | Refused outside 09:00–21:00 IST and outside the job seeker's best time | Placed at any time | Pass (e2e: 23:30 and 06:00 IST, and outside his best time) |
| Server: "Call me back" time on a call | Had to be inside 09:00–21:00 | Any future time | Pass |
| Server: Call next / work list | Locked rows "outside_calling_hours" / "outside_his_window"; Call next refused at night | No time locks; Call next works at any hour (still needs Available) | Pass (e2e at 23:30 and 06:00 IST) |
| Server: WhatsApp / referral lead call | Refused outside 09:00–21:00 | Any time | Pass |
| Server: win-back list | `callableNow` false at night | Always callable; new `withinBestTimeNow` (information only) | Pass (e2e at 22:30 and 06:00 IST) |
| Server: missed-call hand-out | Only inside 09:00–21:00 | Handed out whenever a call agent is on shift; Team Lead/Manager bells only during the call centre's working day (earliest to latest agent shift) so nobody is rung at night | Pass |
| Server: retry after no answer | Moved to "tomorrow 9 AM" / start of his window | 3 hours later (`RETRY_AFTER_MINUTES`); a morning miss is never retried before noon, so the day still has a morning + evening try | Pass (unit) |
| Server: follow-up retry (next day) | Next day at the start of his window inside 9–9 | Next day at the office day start (`shiftStart`, 09:30) | Pass (unit) |
| Server: job seeker best time "Any time" (`09-21`) | 09:00–21:00 | 00:00–23:59 (the key stays `09-21` so installed apps keep working); custom windows may be any time of day | Pass |
| Server: customer app "Call me back" later time | Had to be 09:00–21:00 | Any HH:MM | Pass (e2e) |
| Server: sign-up tracker | Call tasks due inside shift ∩ 9–9 | Due inside the shift (an agent may still call any time) | Pass (unit) |
| Office web: header | "calling hours 9 AM – 9 PM" | Removed | Pass |
| Office web: Call buttons / Home / Profile / On-call | Locked with "calls only 9 AM – 9 PM", "his time …"; callback picker 9–21 | No time locks; best time shown as a guide; callback any time | Pass (vitest) |
| Office web: CEO Settings | "Calling hours" row | Removed (DB columns kept, no migration) | Pass |
| Office web: CEO App sign-ups | "Calls only 09:00–21:00 …" | "Calls due on working days while agents are on shift … An agent may still call at any time." | Pass |
| Laboura Field | Registration "Any time 9 AM – 9 PM"; phone interview hours read from calling hours | "Any time"; phone interview hours from their own `phoneInterviewStart/End` (old names still sent for installed builds) | Pass (jest) |
| Customer app (6 languages) | "Agent calls 9 AM – 9 PM", "(9 AM to 9 PM)", "Any time (9 AM to 9 PM)"; Call me back times 9–21 | Texts without hours in en, hi, kn, te, ta, ml; Call me back times 00:00–23:30 | Pass (jest). Non-English texts are machine-written: a native speaker should check them |
| AGENTS.md §6 | "Calls only between 09:00 and 21:00 and inside the preferred window" | Updated with the owner's decision | Done |

## Kept on purpose
- Automatic WhatsApp / SMS / app reminder send windows (quiet hours 9 PM – 9 AM) — these are messages, not calls.
- Walk-in interview window (`walkInStart`–`walkInEnd`).
- Booked phone interviews stay 09:00–21:00 via their own constant `PHONE_INTERVIEW_START/END` (they used to read the calling-hours setting).
- The no-pickup hit rule is unchanged: missed morning call + missed evening call + WhatsApp/SMS notice on the same day = 1 hit; morning/evening by the IST time of the call (before/after noon). A 23:30 call is an evening call, a 06:00 call is a morning call.
- `PricingPolicy.callingHoursStart/End` columns stay in the database (unused) so no migration is needed.

## Needs owner decision
1. **Job seeker terms clause 12.3** (clause 11.3 since terms 1.4, 15 Dec 2026) still says "Laboura calls between 9 AM and 9 PM, and within the best time to call that you gave us." This is signed legal text (versioned, hashed), so it was NOT changed here. Calling at night now contradicts the terms people accepted. Decide with the lawyer: a terms update (new version) or keep calls inside 9–9 in practice until then.
2. **OTP SMS started by an agent during a call** are still refused between 9 PM and 9 AM (`real-otp.provider.ts`, written as a TRAI rule). Codes a person asks for themselves are allowed at any hour. So at 23:30 an agent can call, but an OTP the agent sends during that call (for example a registration code) is refused unless it is one of the person-requested kinds. Confirm whether this SMS window should stay.
