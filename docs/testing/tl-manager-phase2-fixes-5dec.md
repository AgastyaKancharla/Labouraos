# Team Lead + Manager phase 2 fixes (5 Dec 2026)

From `tl-manager-results-phase2.md`.

| # | What | Where | Status |
|---|---|---|---|
| 1 | Screens did not refresh after an action. The client already invalidated every query; the cause was the browser's HTTP cache answering the re-read (fixed in the web client by #287, merged after this test run). Now also: the server marks the app's own JSON answers `Cache-Control: no-store`; the action box stays busy until the screens have read the new state, ignores a second click, and a refused action (409) also reads the screen again; TL Targets keeps the typed numbers until the saved ones arrive. | `src/common/http/security-headers.ts`, `web/src/screens/ceo/_kit/actions.tsx`, `manager/_kit/RunButton.tsx`, `team-lead/T-Targets` | Fixed, tests |
| 2 | Job seeker name correction in History | Already built by #287 (C2-19): who, when, reason, for CEO, Manager and Team Lead pages; the audit row `job_seeker.update` has the reason. The old and new names are NOT stored: the audit log turns changed personal fields into `[changed]` by design (AGENTS.md §2.4 / "personal data never in the audit log"). | Question for owner |
| 3 | Flag wording | `src/modules/requests/flag-words.ts`, `flag-escalation.service.ts`; Manager and Team Lead Flags screens | Fixed, tests |
| 4 | Overturn again | `requests.service.ts` (day change, target change, warning), `attendance-requests.service.ts` (leave). The 48-hour rule and who may decide are untouched. Replacement claims are not changed. | Fixed, tests |
| 5 | Small items | Visit picker, Move-business placeholders, left-staff reason, `/ceo/staff` | Fixed, tests |

Questions left as they are: "Reverse a hit" button for a Team Lead (exists now, the plan says it should not); Manager "Change target" opens the generic Targets screen.
