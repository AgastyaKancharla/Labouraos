# Team Lead and Manager: must-have gaps and number fixes (5 Dec 2026)

From the Team Lead test plan (sections 7 and 8), the Manager test plan (sections 7 and 8), the Manager browser results of 5 Dec and the owner's 5 Dec decisions. Each item was first checked in the code, then built or fixed with tests. All within AGENTS.md §6 and §7: a Team Lead acts on his own team only, a Manager on his own tree; every write is audited.

## Team Lead: must before Monday

| # | Item | Result |
| --- | --- | --- |
| 1 | Reverse a wrong hit | **Built.** "Reverse a hit" is shown to the Team Lead on the job seeker page (the server already checked his own team; a third removal goes to the Manager). Call and field agents get **"Ask to remove a hit"** (office console profile and "at a glance", Laboura Field job seeker page): the request kind `hit_removal` already existed on the server, so no new kind was added. It lands in the Team Lead's Requests with the reason. |
| 2 | Visit proof by day | **Built.** Day picker (the server already took a date), "Back to today", buttons for every day of the last 30 that still has flagged visits to check. New server fields `summary.toCheckAllDays` and `toCheckDays`; the menu badge now counts unchecked flagged visits across the last 30 days. |
| 3 | "Follow-ups overdue" list | **Built.** The tile opens the list (oldest first, 100 at most): when it was due, who (link to the job seeker or business), which call, which agent, "Remind the agent". |
| 4 | Hand-over when approving leave from a list | **Fixed.** The quick Approve on Home and the Requests lists (Team Lead and Manager) opens a dialog that loads the request and offers the same choice as the one-request screen (share / a teammate / keep), and says how many days are unpaid. |
| 5 | Approve only some leave days (Team Lead) | **Built** on T-Req-Sneha, same as the Manager. The days are sent as shown (see M3 below). |
| 6 | Decided: any range, average answer time | **Built.** Decided has a date range (up to a year; the server gained `until`, and leave/corrections now reach back past 30 days when asked). "Your average answer time" on Decided uses the chosen range; the Requests tile says "this week" and opens Decided. |

## Team Lead: bugs

| # | Bug | Result |
| --- | --- | --- |
| 7 | Home vs Reports disagree | **Fixed.** One rule: agents plus the Team Lead's own work. Home has a "you" line and the same totals as Reports. |
| 8 | Interviews today double counting | **Fixed.** Each interview counts once: the agent who booked it, else the business's field agent. Rows add up to the tile. |
| 9 | Bells open the wrong place | **Fixed.** WhatsApp waiting → WhatsApp; partner lead waiting → WhatsApp › Partner leads (seniors now see that tab and can give a lead to an agent; the server already allowed it); in-person onboarding → Businesses to check. |
| 10 | Two "stuck" numbers on the Work list | **Fixed.** The tile counts the same list as the card (job seekers, businesses and partners) and scrolls to it. |
| 11 | Overturn bell to the Team Lead | **Built.** When a Manager or the CEO overturns any decision, the person who made it gets "Your decision was changed: … is now …", with who and why, linking to the request. |
| 12 | "People placed" two rules | **Fixed.** See M1. |

## Manager items

| # | Item | Result |
| --- | --- | --- |
| M1 | One "paid" and "placed" | **Fixed** (`src/modules/target/work-credit.ts`). "Paid and ID checked" (the 30 days started) everywhere: agent targets, Team Lead Home / Reports / week cards / targets, Manager Home, Plan, Teams, Agents, Call center, weekly reports, pipeline funnel. "People placed" = joined and the fee request paid (a ₹499-covered first hire's ₹0 request counts), on the later date, once, for the agent who closed it; call agents' placements count. Labels say "Paid and ID checked". |
| M2 | Assigned records | **Decided and built:** a job seeker counts for the agent he is assigned to, else the agent who registered him. An app sign-up (no registering agent) still counts only by the assisted rule (14 Nov: a self-finished app sign-up credits nobody), so the "Assign" of an app sign-up alone gives no credit. No record counts for two agents. |
| M3 | Part approval sends an empty date | **Fixed** on both sides: the screens send the days as shown; the server treats an empty From/To as the first/last asked day. |
| M4 | Manager quick Approve skips the hand-over; no "unpaid" | **Fixed** (same dialog as item 4; "Unpaid if approved" on MG-Req). |
| M5 | Deactivate | **Fixed.** A Manager must give a reason (kept in the audit row); "Show people who left" lists deactivated people with Reactivate. |
| M6 | Missed calls for the Manager | **Built.** Call center › "Give to an agent" opens the missed-call list for his tree (server already scoped). |
| M7 | "At work" | **Fixed:** signed in today (also if logged out since), on Home, Teams and Attendance, labelled "At work today (signed in)". |
| M8 | Leave left | **Fixed:** planned + emergency on the scorecard too, labelled. |
| M9 | Weekly target rounds to 0 | **Fixed:** at least 1 when the month has a target; a week with no target reads "No target". |
| M10 | Requests waiting (Teams card) | **Fixed:** every kind with the Team Lead (leave, corrections, hit removals, day changes, devices, claims). |
| M11 | Manager writes in his tree only | **Fixed:** `/calls/:id` (read, notes, outcome, recording) and follow-up completion answer 404 for another tree. |

## Manager browser results (5 Dec)

| # | Item | Result |
| --- | --- | --- |
| B1 | Forwarded correction never "went to the CEO" | The 48-hour rule was already worked out live (`placementOf`): the request was with the CEO too, and by the rule the Manager may still decide it. **Fixed the display:** the tile counts it, the request timeline says "with the CEO too · you can still decide". |
| B2 | Live weekly rows rolling 7 days | **Fixed:** Monday–Sunday weeks, this week so far on top; "last week" is the previous Monday–Sunday. |
| N3 | Vacancy "Shown" 5 vs 2 | **Fixed:** the list counts each job seeker once, like the page. |
| S4 | Leave left | Fixed (M8). |
| S12 | Recordings promise | **Built:** the agent page lists the agent's calls for a day with "Listen" when a recording is kept (`GET /manager/agents/:id/calls`). |
| S14 | Wrong links | **Fixed:** "Full report" opens that person's report; App sign-ups back link goes to Command Center. |
| S15 | "· today" titles | **Fixed:** titles and "Codes given" follow the picked period. |
| S17 | Typed targets lost | **Fixed:** a warning before the month changes with unsaved numbers. |
| S19 | Bypass flags count | **Fixed:** the tile shows for the CEO only. |
| S20 | Reverse-hit wording | **Fixed:** "The CEO and the Manager are told". |
| S21 | Scorecard rows by keyboard | **Fixed:** the name is a link. |
| — | Interviews today counted a declined one | **Fixed** (left out). |
| N2, B7, B9, S16 | Home filled-per-10 vs fill rate; app sign-up owner on the profile; partner "Registered 0"; plan across two months | **Not done in this PR** (need more time to make one rule each without risk). |

## Owner decisions (5 Dec, 09:30)

1. Manager keeps "Change time" / "Cancel interview": no code change; AGENTS.md §6 already allows the Manager (own tree).
2. Agreed salary hidden from the Manager: `agreedSalary`, `agreedSalaryPaise` and `selectedSalaryPaise` are no longer job-salary keys, so `stripMoney` removes them from every Manager answer (lists, pages, exports, audit rows). The vacancy's offered range stays. The placement list hides the Salary column when the answer has none.

## Needs owner decision

- Item 12 / M1 change "Paid the ₹499 fee today" on the Team Lead's Home to "Paid and ID checked today". The 4 Dec report kept the two counts apart on purpose (rev 211); this PR follows the coordinator's 5 Dec instruction to use one rule. Say if Home should still show payments of the day as a second tile.
- M2: re-assigning a job seeker moves his past "registered" and "paid" credit to the new agent.
