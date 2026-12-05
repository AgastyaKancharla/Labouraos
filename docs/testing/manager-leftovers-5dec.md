# Manager leftovers (5 Dec 2026)

The four items left out of PR #279 (Manager browser test, 5 Dec). Each was checked in the code, then fixed with tests.

| # | What the tester saw | Cause in the code | Fix |
| --- | --- | --- | --- |
| N2 | Home "Out of every 10 job openings we closed, how many we filled: —" while Vacancies said "Fill rate (this month) 100%" | Home counted vacancies whose own status became `filled` (it rarely does); Vacancies counted openings whose placement fee was paid | Bug, fixed. One rule (`manager-tree.service.ts` `counts`), same as Vacancies: an opening is filled when its placement fee is paid in the period (owner rule, 1 Dec); closed = filled + vacancies cancelled in the period. |
| B7 | JS-00013 listed under "My teams" but its profile said "Account owner: No owner yet" | An app sign-up has no registering agent; the lists count it for the agent its sign-up tracker was given to, but the profile's owner line and the Assign line only read `assignedStaffId` | Bug, fixed. The profile (`profile-stuck.service.ts`) and the assignment line (`record-sections.service.ts`) name that agent. No change to who gets credit. |
| B9 | RF-00002 "Referred 1 · Registered 0" while the referred person is "Registered, not paid" | The list's "Registered" counted referred people who had paid | Bug, fixed. "Registered" = registration made (mobile verified); a new "Paid" column counts those who paid the ₹499 (`ceo-money.service.ts`, `C-Referrals`). |
| S16 | Home with 25 Nov – 5 Dec showed only December's plan while the rates used the whole range | The plan cards are month-based (the end month) | Fixed. When the picked dates cross months, Home adds "Plan for the picked dates": each month's plan for its days in the range, added up, next to the work done in those dates (`manager-plan.service.ts` `periodPlan`). The month cards stay the end month's, and the card says so. |

Not changed (held for the owner): re-assigning a job seeker moves his past credit to the new agent.

Tests: `manager-plan-period.spec.ts` (unit), `profile-stuck.e2e.spec.ts` (B7), `manager-records.e2e.spec.ts` (B9), Manager Command Center web test (S16).
