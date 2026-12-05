# Finance must-haves and money fixes — 5 Dec 2026

Branch `feat/finance-must-5dec`. Source: `finance-test-plan.md` sections 7 (suspects S1–S20) and 8.1 (M-1–M-8), each checked in the code first. Finance and the CEO only on every money route; every write is in the audit log.

Kept clear of the other open work: PR #272 (`test/roles-ceo-fin-4dec`: ₹499 paid outside, linking it to a bank credit, IST dates on Salaries/Review screens, dashboard counts) and `fix/stage1-result-4dec` (event time of a no-time credit, ₹0 covered row). The new routes are in a new controller (`finance-c.controller.ts`); edits to shared files avoid the lines those branches change.

## Must before Monday

| # | Item | Result |
|---|---|---|
| 1 | Correct or void a statement credit typed wrongly (S2 / M-1) | **Bug confirmed, built.** `POST /finance/bank-credits/:id/correct` (unmatched only: amount, date, UTR, payer name, narration; reason required; its open payment flags close) and `POST /finance/bank-credits/:id/void` (unmatched: Finance or CEO; matched: CEO only — there is no undo of a match — and the payment is flagged `matched_credit_voided`). A voided credit leaves Money in, Bank and books; its UTR is freed (`bankUtr` = `VOID-<id>`, typed UTR in `voidedUtr`). A credit matched to a duplicate ₹499 refund is not voided (sort the refund first). Screens: Money in, Bank, Match (Finance); C-Payments "Void its bank credit" (CEO, `POST /finance/payments/:id/void-bank-credit`). Audit rows never copy payer names or narration. |
| 2 | No-time credit matching window (S1 / M-7) | **Bug confirmed, fixed.** New `BankCredit.receivedDateOnly`; Match offers requests made any time that IST day (`matchWindowEnd`). Older credits are recognised by the 12:00 IST (main) or 23:59:59.999 IST (stage1) stamp. Event time untouched (stage1's). |
| 3 | Reopen a closed bank day; closed-day block; earlier days (S3, S16 / M-6) | **Built.** `POST /finance/bank/reopen-day` (CEO; Finance with a reason; audited with the close as it was; newest first). Closing again records today's books, so "Changed after closing" clears. Payouts, refunds, bills (non-cash) and money returned are now refused on a closed bank day like salaries (`assertBankDayOpen`, says how to reopen). Closing a newer day while earlier days are open answers 409 `earlier_days_open` listing them unless `confirmEarlierOpen`; the Bank form shows them and asks. |
| 4 | Staff salary accounts (M-2) | **Built.** `StaffSalaryAccount` (UPI or bank + IFSC, AES-GCM with `PAYOUT_ACCOUNT_KEY`, masked in clear). `GET/PUT /finance/staff-salary-accounts`, `POST …/:staffId/reveal` (audited); `GET /payroll/my-salary-account` (own, masked; shown on Payslips). Finance cannot set its own (the CEO does). Salaries screen: "Salary accounts" card, and the pay form shows where to send with "Show full details". Not in Laboura Field yet. |
| 5 | "Paid on" on pay forms (M-4) | **Built.** Salary, payout (and Pay all), refund (list and page), bill (approve-and-pay and pay). Default today IST; an earlier day is booked at the end of that day (`parsePaidOn`); used for the month lock, the closed-day check and the books. |
| 6 | Opening bank balance (M-5) | **Built.** `GET/PUT /finance/bank/opening-balance`: once by Finance or the CEO, a change later is the CEO's with a reason; audited. Bank and "In the bank (our books)" start from it; days before it read "Before the opening balance" and are not closed. |

## Bugs

| # | Item | Result |
|---|---|---|
| 7 | books.csv In lines; first-hire refund label (S4, S5) | **Confirmed, fixed.** "In" lines for a returned credit and a duplicate ₹499; the business ₹499 first-hire refund is "Business first-hire refund" with the business as Party; a duplicate refund is "Paid twice · extra refunded". |
| 8 | Table downloads wrote negatives as text (S6) | **Confirmed, fixed** in `web/src/lib/csv.ts`: numbers and plain numeric text are written as numbers; formulas (`=`, `+`, `-5+A1`, `@`) are still neutralised. |
| 9 | Expense of exactly ₹10,000 (S8 / K12) | **Fixed** to the owner's 4 Dec rule (≥ limit needs the CEO). Recorded in AGENTS.md §6 Money (the rule was not written there). Screen copy now says "Below ₹10,000" / "₹10,000 or more". |
| 10 | Money in Type filter (S7) | **Confirmed, fixed** on the server (`first_hire_fee`, `guarantee_upgrade`). |
| 11 | UTR shape (S9 / M-8) | **Confirmed, fixed.** One validator (`assertUtrShape`: 6–30 letters and numbers, spaces ignored — the salary rule) on statement credits, payouts, refunds, money returned, bills paid from the bank, salaries. Forms show a "not 12 digits — check it" note. For statement credits and `/payments/:id/record-payout` the check is at the route (service unit tests call the service directly). |
| 12 | Refunds badge (S10) | **Confirmed, fixed.** Finance's Refunds badge counts refunds owed and not raised plus approved-and-unpaid (and failed), not those with the CEO; hover / screen reader text says so. The CEO's badge is unchanged. |
| 13 | "Wrong amount" actions (S11) | **Confirmed, fixed in part.** Now: Match, Correct, Return, Set aside, Void; "Ask the job seeker / the business to pay again" only when short; an overpayment says return it. **Needs owner decision:** "Match with the difference recorded" — keeping a short payment as paid (or an overpayment's extra as a refund owed) is a money rule not written anywhere, so it is not built. |
| 14 | UTC days (S12) | **Fixed** on the server: salary-sheet.csv "Paid on", review.csv date, the 48-hour wait message (IST time). The Salaries tile and FN-Review screen CSV are fixed on PR #272 (not repeated here). |

Also fixed while there: closing a day with a difference says rupees, not paise (S15, close only); "Pay all ready" sends only rows with both UTR and name (S17); the refund page cannot press pay with no payout details (S18).

## Codex review on #276
- **P1 (fixed):** after the CEO voids a matched credit, its real line typed in again went to the duplicate-₹499 path (an approved refund for money that was the same payment). Now the reference match first links a line to a payment whose matched credit was voided and which has no live credit (same amount): credit matched, payment carries the real UTR, the "matched credit voided" flag closes, no payment created (`voided-credit-relink.ts`, used in `matchNewCredit`). A line without a reference is linked by hand on Match ("Waiting for its real bank line" → "Link the real line", `GET /finance/bank-credits/:id/voided-payments`, `POST …/relink-voided`).
- **P2 (fixed):** Pay with a Paid on date in a closed month approved the payout first and then failed in `recordPayout`. The month lock is now checked before the approval.
- CI: the two new tables get row-level security like every table (migration).

## Still open / needs owner decision
- S13, S14, S19, S20 and the rest of S15 (flag evidence in paise) — not in this task.
- "Match with the difference recorded" for a wrong-amount credit (above).
- A voided matched credit keeps the payment's UTR on the payment, so that UTR is not reusable; the CEO's flag asks which line really paid it.
- Month-end review does not list voided credits yet (the audit log has them).

## Tests
- Server: `src/modules/finance/finance-must-5dec.unit.spec.ts` (41 cases); `finance-rules.unit.spec.ts` updated for the ₹10,000 rule; e2e updates in `finance.e2e.spec.ts` (close-day earlier days) and UTRs without dashes in the phase 16/18 gate specs. Route guard coverage and the Prisma write check pass.
- Web: `web/src/screens/finance/_kit/must5dec.test.tsx` (9), `csv.test.ts`, updated Finance screen tests; `npx tsc -b` clean.
