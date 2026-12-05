# CEO and Finance — screen-by-screen test, 4 Dec 2026

Branch `test/roles-ceo-fin-4dec`, from `origin/main` at `50eb3a1` (#267). Scope: every screen in `web/src/screens/ceo/*` and `web/src/screens/finance/*`, plus the shared screens these portals open (CA16 Search, CA14 My attendance, CA18 WhatsApp for the CEO, FirstHireCard).

The money audit of the same day (`docs/audits/money-totals-2026-12-04.md`) was not redone. This test checks what is still wrong after it.

## How it was tested

1. **Every button → its API → the server route and roles, checked by machine.**
   - Every route the server registers (805) was dumped with its effective roles: the `@RequireRoles` list combined with `@RequirePermission` and the `RBAC_MATRIX`. The walk is the same one `route-guard-coverage.spec.ts` does.
   - Every API call in the CEO and Finance screens (248 calls, plus the shared components) was matched against that list: path, HTTP method and roles.
   - Result: **every call has a server route with the right method.**
   - **Every CEO-screen call allows `ceo`.** The exceptions are by design: `/manager/staff`, used only on the Manager's copy of C-Att-Person, and `/legal/company`, which is public.
   - **Every Finance-screen call allows `finance`**, except 8 CEO-only writes. Each of those 8 buttons is hidden unless the viewer is the CEO, and was checked in the code:
     - FN-Limits Save: `isCeo`.
     - FN-Review marks, close and reopen: `isCeo`.
     - MonthlyPay edit: `canEdit` is false on FN-Salaries.
     - PayrollCorrections add: `canAdd={false}`.
     - UndoSetAside: shown only on C-Payments and on the CEO's FN-Review.
2. **Finance is money-only.** The only non-money writes Finance can call outside `/finance` and `/payments` are its own sessions, OTP and its call-routing phone. The money writes it can call are refunds, payout links and the ₹499 recorded outside.
3. **CEO-only pricing and policy.** These routes are CEO-only: `POST /pricing`, `PUT /pricing/approval-limits`, `PUT /pricing/go-live`, `PUT /pricing/legal-minimum-wages`, `PUT /pricing/company-details`, `/attendance/holidays` writes, `/finance/expense-budgets`, `/finance/staff-salaries/:id` and `/payroll/corrections`. Trades and areas allow `ceo, manager`; they are reference lists, not pricing.
4. **Expenses above Finance's limit need the CEO.**
   - Server: `expenseNeedsCeo` is `amount > financeExpenseLimitPaise` (default ₹10,000). Approving, or rejecting a `waiting_ceo` expense, as Finance gives 403 `needs_ceo`.
   - Screen: Finance sees "Over ₹10,000 · the CEO approves" instead of the buttons.
   - Exactly ₹10,000 is Finance's (spec: "expenses up to ₹10,000"). See decision D3.
5. **Response shapes.**
   - All 2,751 field names that the CEO and Finance screens read from API answers exist in the server code. This is a weak check; no field name was invented.
   - The money screens were read side by side with their services: C-Payments, C-Payments-Out, C-Refunds, C-Pricing, C-Expenses, FN-Home, FN-Invoices, FN-Payouts, FN-Refunds, FN-MoneyIn, FN-Salaries, FN-Review, FN-Limits, C-Pricing-Data and C-TestMessages.
6. **Formats.**
   - Dates: no screen uses the browser time zone. One display took the UTC day from an ISO string; it is fixed (B4).
   - Amounts: every amount on screen goes through `formatINR` or `formatINRCompact`. CSV amounts are in rupees.
7. **Empty, error and loading states.** Every screen with a query renders loading, empty and error states through `PagedTable`, `DataTable` or `ErrorState`, except C-Pricing-Data (fixed, B6).
8. **Tests run.**
   - Web: `vitest run src/screens/ceo src/screens/finance src/screens/shared/FirstHireCard.test.tsx` gives 21 files and 194 tests, all passing. Two tests hit the default 5-second timeout on this busy shared machine and pass with `--testTimeout=30000`.
   - Web: `tsc -b` is clean, and ESLint is clean on the changed files.
   - Server unit specs behind these screens (local run, stale Prisma client): ceo-portal, finance (including `money-totals-audit`), first-hire, bypass-charge, pricing, refund, refund-priority, payout-account and `common/rbac` (including `route-guard-coverage`). 30 suites passed: 24 suites with 221 tests, plus 6 suites in an earlier run.
   - DB specs (`placement.spec`, `referral.spec`, `bank-feed.spec`, `manager-access.spec` and others that boot the app on a real database) run only in CI.

## Bugs fixed in this branch (each with a test)

| # | Where | What was wrong | Fix |
| --- | --- | --- | --- |
| B1 | C-Payments, "How" and "Match" columns (`web/src/screens/ceo/C-Payments/index.tsx`) | A ₹499 recorded as paid outside the app showed **"UPI"** and **"Matched"**, even when it was cash or a bank transfer. The column only knew `gateway_card`, else UPI. | It now uses the same "Paid by" words as books.csv (`paidByLabel`: Card, Cash, Bank transfer, Outside the app, else UPI). `recorded_outside` reads "Paid outside the app · recorded". Test in `ceo/_kit/screens.test.tsx`. |
| B2 | Finance had **no screen** to record a ₹499 paid outside the app | AGENTS.md §6 says Finance or the CEO records it, and the API allows Finance. But the only button was on the CEO's C-Business (FirstHireCard), and Finance has no business page. | FN-Money in → **"Record ₹499 paid outside"**. You type the business code, choose how it was paid (required) and add a note. It calls `POST /businesses/:code/first-hire/paid-outside`, and the server still refuses a second record (409). Test in `finance/_kit/oldAdmin.test.tsx`. |
| B3 | FN-Payouts "For" column | Every job seeker refund read **"₹499 refund · 30-day guarantee"**, also a refund before the ID check ("ID not verified"). A business ₹499 first-hire refund read as a plain "Business refund". | The payouts answer now carries `why`, the same `refundWhy` text FN-Refunds shows, and the row says it. Server test `finance/finance-payouts.unit.spec.ts`, web test in `finance/_kit/screens.test.tsx`. |
| B4 | FN-Salaries status tile ("Paid 1 Dec · CEO approved …", "Sent …") and the FN-Review CSV date | It took the **UTC** day from an ISO time (`.slice(0, 10)`), so anything done between 00:00 and 05:30 IST showed the day before. | `istDateKey(...)`. |
| B5 | C-Payments tile "Unmatched bank credits" | It counted only the latest 50 credits loaded for the list, so it never went above 50. | Separate count (`ceo-money.service.ts`). Server test `ceo-portal/ceo-money-in.unit.spec.ts`. |
| B6 | C-Pricing-Data (Keeping data) | A failed load showed tiles of **0** and "The clean-up has not run yet." | It shows the error with Retry and "Could not load the last run." Test in `ceo/_kit/screens2.test.tsx`. |
| B7 | Old numbers in the screen text | FN-Invoices: the column read "Fee + GST 18%" and the note "GST 18% on placement fees" (GST is 0 until registration). C-Payments-Out note: "business refunds up to ₹15,000" (the limit is a Setting). FN-Limits: "Most are ₹8,000–₹10,000" (a 50%-fee figure). | They now read "Fee + GST", "GST on fees at the rate in Settings (none until Laboura is GST-registered)", "up to its limit in Settings" and "A 100% refund is the fee paid: the placement fee % of one month's salary". |

### Added 5 Dec (takeover): Codex finding and the live CEO Command Center check

| # | Where | What was wrong | Fix |
| --- | --- | --- | --- |
| B8 | FN-Match / FN-MoneyIn (Codex P2) | A ₹499 recorded "paid outside" is already a succeeded payment, so its later bank-statement credit could not be matched. Matching only offers pending payments, and confirm refuses others. The day could not be closed, and the screen said to set the credit aside, which is only for money that is not Laboura's. | FN-Match lists same-amount paid-outside ₹499s that have no bank credit yet → **Link to this** (`POST /finance/bank-credits/:id/link-paid-outside`). The credit becomes matched to the existing payment, and no payment is created. It is audited and needs an open month. The set-aside advice is removed. Tests: `finance-link-paid-outside.unit.spec.ts`, `oldAdmin.test.tsx`. |
| B9 | Command Center "Money still under guarantee" | It showed ₹2,700 / ₹998. A ₹499 first hire that took the guarantee is part of the guaranteed fee (the placement fee, which is the 100% refund basis, includes the ₹499), but it was counted as safe. The parts also did not add up when a refund was approved (that part was hidden). | The ₹499 follows its placement chain once the guarantee is added. A job seeker who is selected or working is earned (D10). The ₹0 covered row is no money. The card shows "refunded or refund approved" when there is any. Expected Dec: ₹3,199 could go back, ₹499 safely earned. Note: the test brief guessed JS-00013 was the misplaced ₹499. In the code, JS-00014 is "placed", so the business ₹499 was the one. Tests: `money-under-guarantee-first-hire.unit.spec.ts`. |
| B10 | Command Center Payments "settled" | It counted every received payment in the period, including the ₹0 covered row and refunds. | It counts money-in types with an amount above 0. Placement counts elsewhere are unchanged (Q2). |
| B11 | Audit actor | Hits from the job seeker's own link, bank or gateway confirmations, and daily jobs were credited to the first CEO account (`staff.findFirst({ role: 'ceo' })` in 9 places). | `SYSTEM_ACTOR_ID` (`common/audit/system-actor.ts`); screens show "System". The no-pickup job's audit row also no longer holds the phone number. |
| B12 | Live activity | Flooded by the Login codes and Password reset polls ("pending listed"); rows read as codes. | Reads, lists, views and searches are left out (`LIVE_ACTIVITY_WHERE`). The rest have readable words. The polls still write audit rows (NB-01); that is a separate fix. |
| B13 | Time to fill | CEO "1 days" (floor, last 90 days) vs Manager 2 (median, rounded). | One calculation (`ceo-portal/days-to-fill.ts`): from the vacancy's first move to open (a re-confirmation does not restart it) to the fee-paid fill, averaged to one decimal. Used for the CEO, C-Vacancies, C-Reports and Manager. "1 day" is singular. |
| B14 | Pipeline | It mixed groups: registered in Dec, paid or offered in Dec whenever they registered. | Every job-seeker step counts the people who registered in the period, and the labels say so ("of those registered in December", "of those who paid"…). |
| B15 | "Active in pool", supply vs demand | It counted people who were already selected or working. | `IN_POOL` leaves out anyone with a live placement. |
| B16 | "Top area" | It used the area with the most verified businesses (BTM). | It now uses the area with the most signed businesses, labelled "most signed businesses (n)". |
| B17 | "Pricing & policy in force" | The business ₹499 first hire and the no-bypass charge were missing. | Both are added, from Settings. |
| B18 | Refund owed (NB-16, NB-03) | An approved but unpaid refund was not "owed now", and the job seeker already read "Refunded". | Owed now includes raised or approved unpaid refunds ("incl. ₹X approved, waiting for Finance to pay"). Until Finance pays, the list and page read "Refund approved · being paid". |
| B19 | Fees paid (NB-02) | It counted placement fees only, so Sri Sai showed ₹0. | It counts every business fee: ₹499 first hire, guarantee added, placement, salary difference and no-bypass. |
| B20 | ₹499 paid outside before 4 Dec (NB-15) | V Stylish had no payment row, so it was in no money in or revenue figure. | The daily joining-reward job, and the worker at start, give each such business one `first_hire_fee` payment (recorded_outside, dated when it was recorded, with its own invoice, audited as System). It is never made twice. |
| B21 | GST ledger and placement (NB-17) | First-hire and guarantee invoices were missing from the ledger rows and from PL-00002. | The ledger lists the invoices on payments beside the placement invoices. The placement page lists every invoice behind it. |
| B22 | "Approve refund early" (NB-07) | It was enabled for a placed job seeker with no 30-day clock. | It is disabled when the person is placed, closed, deactivated or refunded, or has no clock. The server still checks. |
| B24 | C-Placements footnote | One footnote, "15% + 0% GST", covered every placement, but PL-00001 is on the earlier agreement (50% + 18%). | Each row shows its own frozen terms (`feePercentAtCreation` / `gstPercentAtCreation`). The note gives today's terms as being for new agreements only. A Manager's rows carry no percentages. |
| B25 | First hire card (BZ-00009 Reddy mess) | It said "Not paid yet" on a business that is on an earlier agreement and is never asked for the ₹499, next to its paid ₹14,750 fee. | The card says "Not asked · earlier agreement". Fees paid now counts every fee (B19). |
| B23 | Refund approvals note | It fell back to ₹15,000 while loading. | It names Finance's limit in Settings and shows the amount once it has loaded. |

## Needs a decision (not built)

| # | What | Evidence |
| --- | --- | --- |
| D1 | **GST stays at the rate signed with the agreement.** When Laboura registers for GST and the CEO sets 18%, every business that signed while GST was 0% keeps **0% forever** on its placements, ₹499 and guarantee. Only businesses that sign later pay GST. This matches AGENTS.md ("at the signed agreement's rate"), but GST is a tax, not a price. The CA and the owner should decide whether GST follows Settings, or whether old agreements are re-signed. | `placement.service.ts` around lines 468–499 (`agreement.gstPercent` → `gstPercentAtCreation`); `first-hire.service.ts:237,277`. |
| D2 | **The ₹150 referral payout is not frozen per partner.** The payout is created at joining with today's Settings amount (`getReferralPayoutPaise` → `policy.referralPayoutPaise`). The amount the partner agreed to in their terms (`terms.referralPayoutPaise` in the link) is not used. A Settings change therefore also changes what existing partners get. Businesses are frozen (agreement fee %, ₹499 amount) and pass the "affects only new agreements" check. | `payment.service.ts:155-158,1524`; `referral-registration.controller.ts:103-106`. |
| D3 | **Expense of exactly ₹10,000.** Today Finance approves it, and only above ₹10,000 goes to the CEO (phase-22 spec: "up to ₹10,000"). The test brief said "≥ ₹10,000 needs the CEO". Please confirm which is right. | `finance-rules.ts:35` (`amount > limit`). |
| D4 | Known open, confirmed: **a paid no-bypass charge has no refund path.** Cancel refuses with "This charge is paid: refund it instead of cancelling", but no refund route exists for a charge (refunds cover placements and job seekers only). | `bypass-charge.service.ts:291`; nothing in `refund/`, `finance-refunds.service.ts` or `payment.service.ts`. |
| D5 | Known open, confirmed: **the ₹499 first-hire and guarantee-added invoices download as the payment receipt.** A tax-invoice page with the GST split is needed before GST is switched on. | `finance-books.service.ts`, payment invoice rows `downloadPath: receiptPath(p.id)`. |
| D6 | **A no-bypass invoice cannot be downloaded.** FN-Invoices rows for a charge have `downloadPath: null`, and C-Business shows only the invoice number. `GET /bypass-charges/:id/invoice` exists (CEO and Finance), but it returns JSON behind sign-in, and there is no printable page or signed link. This is a small build, not done here. | `finance-books.service.ts` (chargeRows); `bypass-charge.controller.ts:41`. |
| D7 | R1 is fixed (B8 below). Still open from the audit: Q2, what "Placement fees (n)" counts. It counts the ₹0 "covered by the ₹499" selection as a placement. The Command Center "settled" count no longer counts it (B10). | Audit doc. |
| D9 | **The no-bypass penalty in Settings is 50%, but AGENTS.md (owner, 2 Dec, agreement 1.4) says 0.** So Pricing and the Command Center show 22.5% (15% × 1.5), and Sri Sai's agreement 1.3 shows "+ 50%" (frozen when it was signed). The Pricing text no longer claims "penalty 0 = the fee itself"; it shows what Settings holds. **Decided by the owner on 5 Dec 2026 (20:39): the penalty stays 50% on top of the fee (22.5% in total). Do not set it to 0.** AGENTS.md §6 now says so. Data was not changed here. Signed businesses keep what they signed. | C-Pricing; `PricingPolicy.noBypassPenaltyPercent`. |
| D10 | "Money still under guarantee" treats a job seeker who is selected or working through Laboura (a live placement) as safely earned, even if his status was not moved to "placed". The refund rules themselves are unchanged. The owner should confirm this matches "an offer within 30 days or a refund". | `money-under-guarantee.service.ts`. |
| D8 | Minor: CSV time columns on the CEO lists export the raw UTC ISO time (for example C-Payments `When` → `2026-11-10T08:32:00Z`), not IST. Should Excel files say IST? | `csv: (r) => r.at` in several CEO screens. |

## What still differs between CEO, Finance and reports (from the audit, unchanged and expected)

- **FN-Money in "Received" is the bank's view.** It counts every credit, including unmatched and duplicate ones. FN-Home "Received", C-Payments "Received incl. GST" and the Command Center count confirmed payments, so the bank figure can differ from them (audit 1.5).
- **C-Payments "Refunds paid" leaves out duplicate ₹499s paid back.** C-Payments-Out and FN-Refunds include them (audit 1.8).
- **"Refunds to pay" has three definitions:** FN-Home, FN-Refunds (adds refunds that are due but not raised yet) and C-Refunds (audit 1.10).
- **"Matched to a record" on C-Payments follows the search and type filters.** "Received incl. GST" always shows the whole period.

Money rules checked, all Pass:
- The first-hire ₹499 is counted once.
- A guarantee added later is its own invoice in the month paid.
- A 15% first hire's balance and invoice are net of the ₹499.
- A ₹499 paid outside the app becomes a payment with its method.
- Refunds come off net revenue once.
- The referral ₹150 is an expense, one per placement.
- Salaries come from attendance (`payroll.service`; specs pass).
- GST at 0% shows ₹0 and has no hard-coded rate.
- A pricing change (fee %, ₹499) affects new agreements only.

## Per screen

Legend:
- **Pass:** the routes exist and are guarded for the right roles, the fields match, the states are handled and the tests pass.
- **Bug (fixed):** see the table above.
- **Needs decision:** see D-items.
- "Read" means the screen was read line by line next to its service. The other screens were checked by the route, role and field matching above and by their existing tests.

### CEO portal (`/ceo/...`)

| Screen | Verdict | Notes |
| --- | --- | --- |
| Main (Command Center) | Pass | Money row = `CeoMoneyService.totals`, the same as C-Payments and C-Reports (audit 1.2). |
| JobSeekers (list) | Pass | Two timeouts on the busy machine only; passes with a longer timeout. |
| C-NearRefund | Pass | `POST /ceo/near-refund/remind` is CEO-only. |
| C-JobSeeker | Pass | Both refund buttons (₹499 refund, ID-not-verified refund) are `POST /job-seekers/:id/refund` for `ceo, finance`. |
| C-Businesses | Pass | |
| C-Business | Pass, D1 and D6 | The FirstHireCard ₹499-outside button is CEO-only on this screen. Suspension and lifting a ban are CEO-only. |
| C-Biz-Pending | Pass | |
| C-Vacancies / C-Vacancy | Pass | Close is `POST /vacancies/:id/close` with a reason. |
| C-Interviews / C-Introductions | Pass | |
| C-Placements / C-Placement | Pass | Refund approve, reject and "Cancel now" have the right roles (`reject-refund` is CEO-only). |
| C-Claims / C-Checkins | Pass | |
| C-Referrals / C-Partner | Pass, D2 | Pause and unpause are CEO-only. |
| C-Payments (read) | **Bug B1 and B5 fixed** | |
| C-Payments-GST | Pass | Fixed by the audit; the test passes. |
| C-Payments-Out (read) | **B7 fixed** | Approve shows on pending rows; Reject only when the row is with the CEO. |
| C-Refunds (read) | Pass | |
| C-Expenses | Pass | The CEO approves `waiting_ceo` expenses. Budgets are `PUT /finance/expense-budgets`, CEO-only. |
| C-Pricing (read) | Pass, D1 and D2 | Changes take effect today or on a later date (the date picker cannot go into the past). "Approval limits" saves through `PUT /pricing/approval-limits`. Holidays add and remove. |
| C-Pricing-Areas / Trades / MinWage | Pass | Minimum wages are CEO-only. Areas and trades also allow the Manager (reference lists). |
| C-Pricing-Data (read) | **Bug B6 fixed** | |
| C-Team / C-Teams / C-Team-Devices / C-Team-Leave | Pass | |
| C-Team-Salaries | Pass | Approve sends `netPaise` and `preparedAt`, so a sheet that changed since it was shown is refused. Send back needs a reason. |
| C-Team-Targets / C-Leaderboard | Pass | |
| C-Team-Attendance / C-Att-Live / C-Att-Person | Pass | |
| C-LoginCodes | Pass | |
| C-CallCenter / C-FieldOps / C-AppSignups | Pass | |
| CA18 WhatsApp (CEO) | Pass | Seniors get no "Call", no "Take" and no partner-leads tab (those routes are for call agents only). Reassign is allowed for seniors. |
| C-Audit / C-Audit-Flags | Pass | |
| C-Notifications | Pass | |
| C-Privacy | Pass | Breaches, data requests and company details are CEO-only. |
| C-System | Pass | "Repair schedules" is CEO-only. |
| C-TestMessages (#268, read) | Pass | 404 → "This screen works only on the test site". Small note: the record-code box asks the server on every keystroke (not debounced). |
| C-Reports | Pass | KPIs and Excel or PDF come from the same answer (audit 4.8). |
| FN-Review as the CEO's "Month-end review" | Pass | Marks, close and reopen are CEO-only and shown only to the CEO. |
| CA16 Search | Pass | |

### Finance portal (`/finance/...`)

| Screen | Verdict | Notes |
| --- | --- | --- |
| FN-Home (read) | Pass | Each to-do row links with a filter the target screen reads (`?status=needs`, `?who=refunds`, `?status=ready`, `?status=failed`, `?status=overdue`, `?status=to_pay`). |
| FN-MoneyIn (read) | **B2 fixed** | |
| FN-Match | Pass | |
| FN-Bank | Pass | |
| FN-Invoices (read) | **B7 fixed**, D5 and D6 | The type filter offers only "Placement fee" and "Registration fee". First-hire, guarantee-added and no-bypass invoices appear under "All" (and the first two under "Placement fee"); minor. |
| FN-CreditNotes | Pass | A placeholder text by design (no credit notes until the CA answers). |
| FN-Payouts (read) | **B3 fixed** | "Pay all ready" sends only the rows with a UTR typed. |
| FN-Refunds (read) / FN-Refund | Pass | "Refund requested (ID not verified)" takes a JS- code; the server looks it up by id or code. |
| FN-Expenses | Pass, D3 | |
| FN-Salaries (read) | **B4 fixed** | Finance cannot edit salaries or add corrections; the buttons are hidden and the server is CEO-only. |
| FN-Limits (read) | **B7 fixed** | Read-only for Finance; Save only for the CEO. |
| FN-Tax | Pass | Has the "First hire (₹499 and guarantees added)" line. GST 0 shows ₹0. |
| FN-Reports + CSV downloads | Pass | books, gstr1, tax, tds, salary-sheet and month-end CSVs (audit section 4). |
| FN-Review (read) | **B4 fixed** (CSV date) | "Only the CEO closes the month" is shown to Finance. |
| FN-Notifications | Pass | |
| My attendance (CA14 screens) / Payslip | Pass | All routes allow `finance`. |
| CA16 Search | Pass | |

## Click-through checklist for the browser (25 most important, in order)

Use the test site. Sign in as the CEO first, then as Finance in a second browser. "Expect" is what should appear.

1. **CEO → Command Center.** Expect: the money row loads, and "Payments received" equals step 2's "Received incl. GST" for this month.
2. **CEO → Payments (money in), this month.** Expect: the tiles load, and "By type" shows Activation fees, Placement fees, GST ₹0, Refunds paid and Net revenue. Download gives a CSV.
3. **CEO → Payments → "What" = "₹499 first hire (business)".** Expect: only first-hire rows. A ₹499-plan selection may also show a ₹0 "Placement fee" row (the request "covered by the ₹499"); that is expected.
4. **CEO → a business on agreement 1.3 (C-Business) → First hire card → "Record ₹499 paid outside"**, Paid by = Cash, with a note. Expect: "paid" on the card. Back on Payments, a new ₹499 row with How = **Cash** and Match = **"Paid outside the app · recorded"** (B1). Clicking it again → "already recorded".
5. **Finance → Money in → "Record ₹499 paid outside"** (B2), for another 1.3 business: type its BZ- code, choose Paid by and add a note. Expect: the confirm button stays disabled until "Paid by" is chosen, then the toast "₹499 recorded as paid outside the app". The same code again → error "already recorded".
6. **Finance → Invoices, this month.** Expect: the ₹499 from steps 4 and 5 each appear as "First hire ₹499 (business)" with an INV number. The column reads "Fee + GST" (not 18%). Download opens the payment receipt (known D5).
7. **Finance → Tax, this month.** Expect: the "First hire (₹499 and guarantees added)" line counts them. GST to pay is ₹0. It matches **CEO → Payments → GST tab "GST to pay"** and **FN-Home "GST to pay for <last month>"** for the same month.
8. **Finance → Money today (FN-Home).** Expect: "Received in <month>" equals CEO Payments "Received incl. GST". "Paid out" shows its breakdown (Salaries · Refunds · Payouts · Expenses). Each "Open" in To do opens the right filtered list.
9. **Finance → Money in, Status = "Need you".** Pick an unmatched credit → **Match** (FN-Match) → confirm against a pending payment. Expect: it moves to Matched, and the CEO's "Unmatched bank credits" tile drops by 1.
10. **CEO → Payments → "Set aside"** on an unmatched credit, with a reason. Expect: it moves to "Set aside, not ours". **Undo** with a reason brings it back. Finance has no Undo there.
11. **Finance → Refunds.** Pick a job seeker ₹499 refund within the limit → "Approve and pay": type the name and UTR. Expect: "Refund paid and recorded", and the "Paid this month" tile goes up.
12. **Finance → Refunds → "Refund requested (ID not verified)"** with the JS- code of a paid job seeker whose ID did not pass. Expect: "Refund approved…". Then **Finance → Payouts → Who = Refunds only**: the row reads **"₹499 refund · refund requested by the job seeker (id not verified)"** (B3), not "30-day guarantee".
13. **Finance → Payouts.** A referral payout of **₹150** for a referred person who joined. "Pay and record" with a UTR → "PAY-… paid and recorded". **CEO → Payments → Money out**: it shows as paid in the period.
14. **Finance → Refunds:** a business refund above Finance's limit, or outside the rules → "With the CEO". **CEO → Refund approvals**: it is listed with the evidence. Approve → it leaves the list. A second one → **Reject** with a reason → it leaves the list.
15. **Finance → Expenses → Add a bill** of ₹12,000 with a bill attached. Expect: "sent to the CEO (over the limit)", and Finance sees "Over ₹10,000 · the CEO approves" with no Approve button. **CEO → Expenses**: Approve → back on Finance, "Pay and record" works.
16. **Finance → Expenses → Add a bill** of ₹10,000 exactly. Expect today: "To approve · within your limit" (decision D3).
17. **Finance → Salaries** (last month) → **Prepare / send to the CEO.** **CEO → Team → Salaries**: Approve (or Send back with a reason). Finance → pay one line with a UTR. Expect: the status tile dates read in IST (B4). Finance has no "Monthly pay" edit and no "Add a pay correction".
18. **Finance → Limits.** Expect: read-only for Finance. The business refund row says "A 100% refund is the fee paid: …" (B7). **CEO → Pricing & policy → Approval limits → Change**: saves.
19. **CEO → Pricing & policy → Placement fee → Change** to 20% starting tomorrow. Expect: "changes on <date>" under Recent changes. Then check that a business **already on agreement 1.3** still gets 15% on its next selection (the fee % is frozen with the agreement). Cancel the change afterwards by scheduling 15% back.
20. **CEO → Pricing & policy → Keeping data → "Dry run".** Expect: the counts card fills and "nothing was changed".
21. **CEO → Month-end review (FN-Review)** for last month. Expect: the checklist and actions load, and "Close month" works with a note. **Finance → Review**: "Only the CEO closes the month", and no Close or Reopen buttons.
22. **Finance → Reports → each CSV download** (books, GSTR-1, tax, TDS, salary sheet, month-end). Expect: each downloads. In books.csv, the ₹499 recorded in step 4 shows "Paid by: Cash".
23. **CEO → Placements → open a paid placement (C-Placement).** Expect: the invoice amounts are as issued. For a ₹499 first hire still in the job, "add guarantee" shows fee + GST − ₹499.
24. **CEO → Test messages.** Expect: the messages sent during steps 4–15 are listed with "Open link". On a server not in test mode → "This screen works only on the test site".
25. **Sign in as a Manager** and open the same business or placement as in step 23. Expect: no rupee figure anywhere. Opening `/ceo/payments` or `/finance` directly → refused or not found.

## Files changed

- Server:
  - `src/modules/ceo-portal/ceo-money.service.ts` (B5)
  - `src/modules/finance/finance-payouts.service.ts` (B3)
  - New tests: `ceo-portal/ceo-money-in.unit.spec.ts`, `finance/finance-payouts.unit.spec.ts`
- Web:
  - CEO: `ceo/C-Payments`, `ceo/_kit/labels.tsx` (B1); `ceo/C-Pricing-Data` (B6); `ceo/C-Payments-Out` (B7)
  - Finance: `finance/FN-MoneyIn` (B2); `finance/FN-Payouts` (B3); `finance/FN-Salaries`, `finance/FN-Review` (B4); `finance/FN-Invoices`, `finance/FN-Limits` (B7)
  - Tests: `ceo/_kit/screens.test.tsx`, `ceo/_kit/screens2.test.tsx`, `finance/_kit/screens.test.tsx`, `finance/_kit/oldAdmin.test.tsx`
