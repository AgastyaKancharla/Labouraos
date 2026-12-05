# CEO browser test 5 Dec — fixes

Bugs from the live CEO browser test (read-only phase, 5 Dec 2026). The money and Command Center numbers are in PR #272; the calling hours row is removed by PR #274; the test-site safety list is PR #275. This branch does not touch those.

Format per item: **Fixed** (what, where), **Needs owner decision**, or **Left to another PR**.

## Fixed

| Bug | What was wrong | Fix | Test |
| --- | --- | --- | --- |
| NB-04 Job Seekers "Paid" filter | `?dateField=paid` changed the label, but the CEO route never passed it on, so rows were by registration date (JS-00009, unpaid, appeared) | `GET /ceo/job-seekers` passes `dateField=paid` (only that value) to the list, which filters on `paymentReceivedAt`; unpaid people drop out (`ceo-portal.controller.ts`) | `ceo-browser-fixes-5dec.spec.ts` |
| NB-24 Vacancies this week | Field ops counted every vacancy created in 7 days (11); the Command Center Field Ops card and team card count those captured by field agents (4) | One definition, `fieldVacanciesThisWeekWhere` (field agents, last 7 days), used by Field ops (`ceo-common.ts`, `ceo-ops.service.ts`). The Command Center queries already used this rule and were not touched (PR #272's area) | spec |
| NB-27 System health "Production" on the test site | The Mode tile showed `NODE_ENV`, which is `production` on the test site too | The status answer's `environment` follows `LABOURA_SETUP` (test → "Test site", live → "Live"), else `NODE_ENV` as before (`system-status.controller.ts`, `C-System`) | spec + `screens2.test.tsx` |
| NB-28 Nightly jobs "Last run 17 Nov 13:05" | The table read the newest 200 job-run rows of every job; the every-minute jobs write ~1,400 a day, so no nightly run was ever in the window and it fell back to a hand start | Reads the newest run per nightly job only (`where jobName in …`, `distinct`) (`ceo-admin.service.ts`) | spec |
| NB-05 Introductions register stale | The outcome only knew placed / not selected / no-show / "interview booked", so a declined offer stayed "Interview booked" | `introductionOutcome` follows the latest interview: Declined the offer, No reply to the offer, Interview cancelled, Waiting for the result (`ceo-businesses.service.ts`, `C-Introductions`) | spec |
| NB-31 Stale SMS catch-up | A WhatsApp sent in the evening gets its SMS backup next morning; it was sent even when the step was done (JS-00013: registration and payment links after he paid) | Before an SMS backup goes, his state is read again; it is skipped when the same message already went by SMS since, a pay / registration link after he paid or finished, a payment link whose payment no longer waits, or an ID-step message after his 30 days started (`sms-backup-relevance.ts`, `messaging.service.ts runSmsBackup`) | spec + DB test in `whatsapp-first.spec.ts` |
| NB-31 "ID check failed – refund" 4 times | It was sent once per failed check, so a second failed try sent it again (and each got an SMS backup) | Once per ₹499 paid (`job-seeker-flow.service.ts afterIdFailed`); the backups dedupe as above | `job-seeker-flow-25nov.e2e.spec.ts` |
| NB-01 Login-codes badge writes audit rows | The sidebar badge (every screen, every minute) and the screen called the pending lists, and each call wrote an audit row (49 of 50 rows in 3 min) | The pending-list reads of login codes, password resets and devices write no audit row (revealing a code still does). Badges refresh every 90 s (was 60) (`login-code.service.ts`, `password-reset.service.ts`, `staff-device.service.ts`, `badges.ts`) | spec |
| NB-18 Pricing "setByStaff null → [object Object]" | The included "who set it" relation was compared as a rule | Skipped with `updatedAt` (`policyChanges`) | spec |
| NB-20 Raw codes | Trade level filter `semi_skilled`, Flags kind filter and evidence `odd_hours` | Labels in words (`C-Pricing-Trades`, `C-Audit-Flags`, `facetOptions` label option) | `screens2.test.tsx` |
| NB-25 Leave "Waiting · with_manager" | Code shown | "Waiting · with the Manager / Team Lead / you" (`C-Team-Leave`) | `screens2.test.tsx` |
| NB-06 Sort order | "Soonest first" sorted by payment date, so refunded / placed people with no clock came first | Running clocks first by `guaranteeStartsAt` (rev 211), then everyone with no clock (placed, deactivated, closed, refunded, banned), newest first; the "days left" column shows "—" for refunded and banned too (`job-seeker-clock.ts`, `ceo-job-seekers.service.ts`) | spec |
| NB-08 "0.0 lakh" chart | Lakh with one decimal | Rupees (₹3,698, ₹1.2L) (`C-Reports`) | — |
| NB-09 "₹1,232.67" per agent | Paise on one tile | Whole rupees on the tile and in the PDF (display only) | — |
| NB-10 Plurals | "1 placements", "1 candidates in the trade", "open 1 days" | Singular forms on Reports best areas, the business header and the vacancy page. The Command Center "Avg time to fill: 1 days" is fixed by PR #272 (`formatDays`), so it is left alone here | — |
| NB-12 / NB-13 Back links | Register a job seeker had none; Businesses → To check showed "← Command Center" and no tabs | "← Job Seekers" on the register screen (portals with a Job Seekers list); the CEO's To check tab has "← Businesses" and the Businesses tabs (`CA08-Register`, `T-Checks`) | — |
| NB-21 Placements "Joined" filter | Showed a placement not joined yet | The filter is deliberately "joined, or selected if not joined yet"; the label now says so | — |

## Needs owner decision

- **"Joining confirmed" at fee payment (NB-31, JS-00014).** Not changed. AGENTS.md §6: "The joining date is confirmed only after payment", and the message text is "your joining at … is confirmed for 7 Dec". So sending it when the fee is paid follows the rule: it confirms the date, not that he has joined. If the owner wants it only on or after the joining day, that is a rule change (and a second "you joined" message would be needed).
- **Reddy mess in "Team Lead check" with a working placement (item 8).** No data-path bug found. The automatic check failed (proofs / visit / verification call), so the business waits in `pending_tl_check`. Per §6 (`business-candidate-access.ts`) a business onboarded or verified at the shop may be shown candidates while it waits for the Team Lead's same-day review, so the placement was allowed. Moving it to verified because a placement exists would skip the Team Lead's proof check (and the no-documents verification call), which is a business rule. Two things for the owner: (a) someone (Team Lead, or the CEO on Businesses → To check, "Approve") has to finish that review; (b) the review flag goes to the account agent's Team Lead; Sanketh FA-00002 is an owner account with no reporting line (bell "Sanketh has no reporting line"), so nobody below the CEO is told. Decide who reviews owner-account businesses. Whether the Command Center "active clients" should count such a business is PR #272's number.
- **Hair stylist missing from Trades (NB-33 / numbers table).** By design: an agent typed it, and it waits in "Typed by agents · waiting for you" until the CEO adds it or maps it to a trade. One click for the owner; no code change.
- **WhatsApp "Waiting 1031 min" (NB-23).** The wait counts working minutes from the first unanswered message in the chat (`waitingSince` is kept across later messages until someone answers), not from the last message. Both chats probably started waiting at the same time the day before. Could not check without the database. If the owner wants "since the last message", that is a wording or rule choice.
- **Leave "1 unpaid" with "Balance 2 days" (NB-25, second half).** Not changed: the unpaid days are worked out when the leave is approved. Needs a look at that request's dates against the balance at the time.

## Left to other PRs

- Test-site banner on CEO screens (NB-27 second half): the Team Lead branch (TEST SITE banner on staff screens) is not pushed yet. If it goes in `AppShell`, the CEO screens get it too. This branch only fixes the Mode tile.
- Calling hours 9 AM–9 PM row on Pricing (item 10): removed by PR #274 (`C-Pricing` RULES), so not touched here.
- Command Center money and pipeline numbers, live activity flood (A1), time to fill, funnel, pool, top area, pricing card: PR #272. NB-01 here removes the audit rows that flooded live activity.
- Slow 10–15 s loads (NB-32): skipped. No obvious N+1 seen on the screens touched.
