# Money totals audit — 4 Dec 2026

This is a code-level audit to prepare Stage 2 (CEO alone) and Stage 3 (Finance alone) of the pre-launch test plan. Branch `audit/money-totals`, from `origin/main` at `97594784`.

Scope:
1. Every money total on the CEO and Finance screens equals the sum of its own rows, and the same fact shows the same number on both portals.
2. Each kind of money is counted once, in the right category: the ₹499 business first hire, the ₹499 job seeker fee, the guarantee upgrade, the 15% fee, the no-bypass charge and the ₹150 referral payout.
3. Refunds reduce the right totals exactly once.
4. The downloads carry the same totals as the screens.

Verdicts:
- **PASS**: the code does what it should.
- **BUG (fixed)**: wrong, and fixed in this branch with a test.
- **BUG (open)**: wrong, but not fixed because the fix needs a decision.
- **RISK**: not wrong in code, but the browser test may show numbers that look inconsistent, or a rule is unclear.
- **Q**: a question for Agastya.

Line numbers refer to this branch.

---

## 0. What each total is made from (server functions)

Money in is counted in two ways, and many "different numbers" trace back to this:
- **Cash basis.** These figures are built from `Payment` rows with status `succeeded`/`completed`, dated by `confirmedAt` (the booking date), else `paidAt`. They are: CEO money totals, C-Payments, Command Center, C-Reports, the P&L and FN-Home "Received".
- **Invoice basis.** These figures are built from `Placement` rows with an `invoiceCode`, dated by `paidAt` (the selection or payment date), plus paid no-bypass charges. They are: C-Payments-GST, FN-Invoices, FN-Tax and GSTR-1.

| Screen · figure | Server function | Basis |
| --- | --- | --- |
| Command Center money row (net, gross, GST, refunds, change %) | `CeoCommandCenterService.moneyRow` → `CeoMoneyService.totals` → `summariseReceived` (`ceo-command-center.service.ts:46`, `ceo-money.service.ts:173`, `:91`) | cash |
| Command Center "Payments received incl. GST" | `verticals` → `money.totals(range).receivedInclGstPaise` (`ceo-command-center.service.ts:160,195`) | cash |
| Command Center refund exposure | `RefundService.getRefundsDue` + `MoneyAtRiskService` (`ceo-command-center.service.ts:51-60`) | owed |
| Command Center revenue by week | `insights` → `summariseReceived` per week (`ceo-command-center.service.ts:241-249`) | cash |
| C-Payments tiles and "by type" table | `CeoMoneyService.moneyIn` (`ceo-money.service.ts:202`), `summary.receivedInclGstPaise` + `byType = totals(range)` | cash |
| C-Payments-Out tiles | `CeoMoneyService.moneyOut` (`ceo-money.service.ts:287`) | cash out |
| C-Payments-GST tiles | `CeoMoneyService.gst` (`ceo-money.service.ts:353`) | invoice |
| C-Refunds tiles | `CeoMoneyService.refundsWithCeo` (`ceo-money.service.ts:434`) | owed |
| C-Reports KPIs, monthly bars | `CeoCommandCenterService.reports` → `money.totals` (`ceo-command-center.service.ts:314-383`) | cash |
| C-Reports "by area" and "by source" revenue | `placement.placementFee` of paid placements (`ceo-command-center.service.ts:338-356`) | invoice |
| C-Reports profit and cost per placement | `GET /finance/reports` → `ExpenseService.profit` (`expense.service.ts:516`) | cash |
| C-Reports "could still go back" / "safely earned" | `MoneyUnderGuaranteeService.report` (`money-under-guarantee.service.ts:120`) | cash |
| FN-Home tiles and to-do | `FinanceHomeService.home` (`finance-home.service.ts:44-98`) | mixed (below) |
| FN-MoneyIn tiles | `FinanceBooksService.moneyIn` (`finance-books.service.ts:60-236`) | **bank credits** |
| FN-Invoices tiles | `FinanceBooksService.invoices` (`finance-books.service.ts:587-755`) | invoice |
| FN-Credit notes | placeholder screen, no figures (`web/src/screens/finance/FN-CreditNotes/index.tsx`) | — |
| FN-Refunds tiles | `FinanceRefundsService.list` (`finance-refunds.service.ts:219-328`) | owed + cash out |
| FN-Payouts tiles | `FinancePayoutsService.list` (`finance-payouts.service.ts:53-165`) | owed |
| FN-Tax | `FinanceTaxService.tax` (`finance-tax.service.ts:103-178`) | invoice |
| FN-Reports P&L and cash flow | `FinanceReportsService.summary` → `ExpenseService.profit` + `FinanceBooksService.bank` (`finance-reports.service.ts:19-42`) | cash / bank |
| Month end | `MonthEndService.review` (`month-end.service.ts:271-305`) | cash out |
| books.csv, gstr1.csv, tds.csv, tax.csv | `FinanceTaxService.booksCsv / gstr1Csv / tdsCsv / taxCsv` (`finance-tax.service.ts:185-320`) | cash / invoice |
| salary-sheet.csv | `PayrollService.sheetCsv` → `sheet()` (`payroll.service.ts:1279`, `:811`) | payroll |
| month-end-review.csv | `MonthEndService.reviewCsv` → `review()` (`month-end.service.ts:375`) | cash out |

---

## 1. Totals equal their rows; the same fact matches on CEO and Finance

| # | Check | Verdict | Evidence |
| --- | --- | --- | --- |
| 1.1 | CEO money totals: activation + fees + no-bypass charge = gross; gross − refunds = net; gross + GST = received incl. GST | PASS | `summariseReceived` `ceo-money.service.ts:91-123`. Unit tests in `ceo-common.spec.ts:92-227`. |
| 1.2 | Command Center, C-Payments and C-Reports show the same money totals for the same period | PASS | All three call `CeoMoneyService.totals` (`ceo-command-center.service.ts:48,160,320`; `ceo-money.service.ts:226`). |
| 1.3 | The P&L revenue (FN-Reports, C-Expenses, the C-Reports profit tile) equals the CEO money totals | **BUG (fixed)**: drift risk | `ExpenseService.profit` kept its own copy of the money-in rule. Today it gave the same numbers, but any change to one copy would split them. It now calls `summariseReceived` (`expense.service.ts:533-537`). Test: `money-totals-audit.spec.ts` "the P&L uses the money totals rule". |
| 1.4 | FN-Home "Received in <month>" = C-Payments "Received incl. GST" for the same month | PASS | Both sum `payment.amount` of money-in types with `confirmedAt`, else `paidAt`, in the month (`finance-home.service.ts:48-55,73`; `summariseReceived` gives received incl. GST = Σ amount). The only possible difference is a paid no-bypass payment whose charge row is cancelled or missing: Home counts it, the CEO counts ₹0 (`ceo-money.service.ts:101`). That cannot happen through the normal flows, because a paid charge cannot be cancelled (`bypass-charge.service.ts:291`). |
| 1.5 | FN-Home "Received" vs FN-MoneyIn "Received" (the tile links there) | RISK | These are different facts. FN-MoneyIn counts **bank credits** received in the range, including unmatched, short, wrong-amount and duplicate-₹499 credits, and card payments (`finance-books.service.ts:227`). FN-Home counts **confirmed payments** by booking date. The two differ for: (a) credits not matched yet; (b) a fee paid short by TDS (the payment keeps its full `amount`, `payment.service.ts:1046-1080`; the credit is the net); (c) a duplicate ₹499 (credit counted, no income); (d) a credit matched after its month closed (bank date vs booking date). Tell the testers to expect this. Consider renaming the FN-MoneyIn tile to "In the bank". |
| 1.6 | GST to pay: C-Payments-GST vs FN-Tax vs FN-Home | **BUG (fixed)** | C-Payments-GST "To pay after N credit notes" took off the GST in proportion to each business refund paid, and left out the GST on paid no-bypass charges. That contradicts the owner decision of 11 Nov: "Business refund: the fee only; the GST on it stays owed in Tax, Money today and the GSTR-1 data" (`specs/phase-22.md:83`), which FN-Tax applies (`finance-tax.service.ts:160` `payablePaise = invoiceGst`) and FN-Home applies (`finance-home.service.ts:21-42`). FN-CreditNotes says the same in words. Now `toPayPaise` = the placement invoices' GST + the paid no-bypass charges' GST, and refunds are shown beside it, not taken off (`ceo-money.service.ts:353-425`). The tile reads "GST to pay", and the column header no longer says "GST 18%" (GST is 0% today) (`web/src/screens/ceo/C-Payments-GST/index.tsx`). Tests: `money-totals-audit.spec.ts` "C-Payments-GST says what FN-Tax says"; `PaymentsGst.test.tsx`. |
| 1.7 | C-Payments-GST "GST collected" = Σ rows' GST | PASS (now labelled "GST on these invoices") | `collectedPaise = Σ gstAmount` over the same `where` as the rows, without the search (`ceo-money.service.ts:370,402`). With a search typed, the tile still shows the whole period: this is existing behaviour. |
| 1.8 | Refunds paid: C-Payments "Refunds paid" vs C-Payments-Out "Refunds paid in the period" vs FN-Refunds "Paid this month" | RISK | C-Payments (net revenue) counts type `refund` only (`ceo-money.service.ts:180`). C-Payments-Out and FN-Refunds also count `duplicate_refund` (`ceo-money.service.ts:309`; `finance-refunds.service.ts:230`). This is right for revenue: a duplicate ₹499 credit is matched straight to its `duplicate_refund` and never booked as income (`payment.service.ts:833-860`). So the figures differ by the duplicate ₹499s paid back. Testers should expect this. |
| 1.9 | Refund paid date | PASS, small risk | CEO totals use `paidAt`, else `updatedAt` when `paidAt` is null (`ceo-money.service.ts:180`). The P&L, FN-Refunds and the books use `paidAt` only (`expense.service.ts:416`). Every path that marks a refund paid sets `paidAt` (`payment.service.ts:2335-2342`), so they agree in practice. |
| 1.10 | Refunds to pay: FN-Home "Refunds to pay" vs FN-Refunds "To pay" vs C-Refunds "Finance paying within its limits" | RISK | These are three definitions. FN-Home covers raised refund payments not with the CEO and not failed (`finance-home.service.ts:67`). FN-Refunds adds refunds **due by the rules but not raised yet** (`finance-refunds.service.ts:233-273,321`). C-Refunds covers raised refunds with no `ceoApprovalReason`, which can include a pending business refund over Finance's limit that FN-Refunds and FN-Payouts treat as "with the CEO" (`ceo-money.service.ts:527` vs `finance-refunds.service.ts:276-283`, `finance-payouts.service.ts:107-111`). The numbers match only when nothing is due-but-unraised and no over-limit refund was raised without a reason. |
| 1.11 | Referral payouts due: Command Center / C-Payments-Out vs FN-Payouts | PASS | Both use pending + approved + processing referral payouts (`ceo-money.service.ts:187-199`; `finance-payouts.service.ts:145-151`; `with_ceo` applies to refunds only). |
| 1.12 | FN-Invoices "Invoiced incl. GST" / "Unpaid" = Σ rows | PASS, with a note | `finance-books.service.ts:742-751`. A raised no-bypass charge already has its invoice number, so an **unpaid** charge counts in both "Invoiced" and "Unpaid". An unpaid placement fee has no number yet, so it counts only in "Unpaid". This is consistent with "has an invoice number", but it can surprise a tester. |
| 1.13 | FN-Tax: invoices = placement invoices + no-bypass invoices; GSTR-1 rows = the same sets | PASS | `tax()` and `gstr1Csv()` both use `invoicesIn` + `bypassInvoicesIn` (`finance-tax.service.ts:107-131,185-201`). |
| 1.14 | FN-Home "GST to pay for <last month>" = FN-Tax `payablePaise` for that month | PASS | `finance-home.service.ts:26-42` uses the same sets (placement invoices by `paidAt` + paid bypass charges). |
| 1.15 | FN-Home "Paid out in <month>" vs FN-Reports cash flow "Money out" | **FIXED (owner decision 5)**. Was: RISK | These are different facts. Home is refunds + payouts + **all** expenses paid, including cash, and **no salaries** (`finance-home.service.ts:57-58,74`). The cash flow is the bank's debits: refunds and payouts, expenses not paid in cash, salaries not paid in cash, and money returned (`finance-books.service.ts:356-429`). After salaries are paid, Home's "Paid out" was far below the cash flow. Q4. **Now** "Paid out" = salaries paid + refunds paid + referral payouts (and any joining reward still owed) + expenses paid (bank and cash). Anything only approved is left out. The parts are shown under the tile (`paidOutThisPeriod`, `finance-home.service.ts`). Cash-flow "Money out" still differs: it is the bank's view, without cash expenses and cash salaries, and with returned money. |
| 1.16 | Month end: the actions list and its money-out total | **BUG (fixed)** | `summary.moneyOutPaise` added up every action, including an expense only **approved** in the month (it is counted again in the month it is paid) and credits **set aside** (still in the bank). It now counts only refunds, payouts, expenses paid, salaries paid and money returned (`month-end.service.ts:40-48,299`). The figure is not shown on FN-Review today. Test: "month-end money out". |
| 1.17 | Payroll sheet vs salary-sheet.csv | PASS | The CSV is built from `sheet()`: same rows, and the TOTAL row uses `sheet.totals` (`payroll.service.ts:1279-1299`). |
| 1.18 | P&L salaries | PASS | Approved or paid runs whose month ends inside the period (`payroll.service.ts:1306-1321`). |

## 2. Each fee counted once, in the right category

| # | Check | Verdict | Evidence |
| --- | --- | --- | --- |
| 2.1 | Job seeker ₹499 (`activation`): in "Activation fees", no GST | PASS | `summariseReceived` `:92,98`; `receivedGstPaise` returns 0 (`ceo-money.service.ts:76-83`); books "Registration fee", GST 0 (`finance-tax.service.ts:292`); FN-Tax receipts count (`:111`); FN-Invoices receipts (`finance-books.service.ts:612-622`). |
| 2.2 | Business ₹499 (`first_hire_fee`): business money, not activation, counted once | PASS | `isFirstHireMoney` (`ceo-money.service.ts:64`). It is in "Placement fees" ₹, with no GST. It is never in "Activation fees" (activation types only, `:92`). |
| 2.3 | ₹499 plan selection (₹0 `placement_fee`, placement fee = ₹499): the ₹499 is not counted a second time | PASS | Cash basis: the ₹0 payment adds ₹0 (`placement.service.ts:565-591`; `summariseReceived` fee = amount − GST = 0). Invoice basis: the placement's own invoice shows ₹499 (`placement.service.ts:455-460`, invoice made at `payment.service.ts:454-478`), and the `first_hire_fee` payment has no invoice row of its own. So each basis has it once. **Since 4 Dec (decision 3)** the ₹499 is invoiced on its own payment and the ₹499-plan placement gets no invoice, so the invoice basis still has it once, now in the month paid. |
| 2.4 | 15% with the guarantee at selection: ₹499 + (fee + GST − ₹499) = fee + GST | PASS | `first-hire.rules.ts:44-52`; `summariseReceived` takes the placement's whole GST off the balance (`receivedGstPaise`). Tested in `ceo-common.spec.ts:200-227` and in the new spec. |
| 2.5 | Guarantee added later (`guarantee_upgrade`): the ₹499 is not counted again | PASS | The upgrade request is fee + GST − ₹499 (`first-hire.service.ts:337-358`). Total fee = ₹499 + (fee − ₹499). Tested. |
| 2.6 | The guarantee upgrade's GST in the books download | **BUG (fixed)** | `booksCsv` printed GST = `placement.gstAmount` on every `placement_fee` row and 0 on the `guarantee_upgrade` row. `markUpgraded` rewrites the placement's fee and GST to the full 15% (`first-hire.service.ts:405-408`). So after an upgrade, the ₹0 starter row showed the whole GST (in the selection month, against a ₹0 amount), and the upgrade row that carried the GST showed none. The CEO totals and the P&L put it on the upgrade. All three now use one rule, `receivedGstPaise` (`ceo-money.service.ts:76`; `finance-tax.service.ts:289-292`; the query now selects `firstHirePlan`). This is latent while GST is 0%. Test: "the books download". |
| 2.7 | 15% fee (`placement_fee`), salary difference (`replacement_upgrade`) | PASS | Fee without GST in "Placement fees", GST in GST (`summariseReceived`). Books: "Placement fee" / "Replacement salary difference". |
| 2.8 | No-bypass charge (`bypass_charge`): fee + penalty as revenue, GST from the charge, a cancelled charge counts nothing | PASS | `withBypassCharges` + `summariseReceived` (`ceo-money.service.ts:101-106,111-126`). FN-Tax, GSTR-1 and books use `bypassInvoicesIn` (`finance-tax.service.ts:61-92`). It was missing from the C-Payments-GST "to pay" (fixed, 1.6). |
| 2.9 | ₹150 referral payout: an expense (payouts), never revenue, once per placement | PASS (Q1 answered) | P&L "payouts and rewards" by `paidAt` (`expense.service.ts:405-411,555`). FN-Home paid out; books "Referral payout"; TDS register. One per placement: `payment.service.ts:1469-1510` plus the unique index `Payment_one_referral_payout_per_placement` (migration `20261119200000_one_refund_and_payout_per_subject`). Owner, 4 Dec: ₹150 per person who joins a job, and this behaviour stays. **Note:** the payout is keyed to the placement, so the same referred person placed twice (a second job, or a replacement placement for another business) earns the partner ₹150 twice. Left as it is, per the owner. |
| 2.10 | "Placement fees (n)": what the count counts | RISK (Q2) | The ₹ includes first-hire ₹499s and guarantee upgrades. The count does not include them: it counts fee payments plus first-hire `placement_fee` rows, including the ₹0 ones (`ceo-money.service.ts:116`). It also counts each `replacement_upgrade` as a placement (a tested choice, `ceo-common.spec.ts:114-124`). This affects the C-Reports "Average fee per placement" and the P&L "Cost per placement" and "Break-even placements". |
| 2.11 | Money still under guarantee (C-Reports, Finance): the guarantee upgrade | **BUG (fixed)** | `placementFeeItems` read only `placement_fee` and `replacement_upgrade`. So a paid `guarantee_upgrade`, which a 100% refund of that first placement returns (its fee is the full 15% after the upgrade), was in neither "could still go back" nor "safely earned". It is now in, classified with its placement's chain (`money-under-guarantee.service.ts:265-267`). Test: "money still under guarantee". |
| 2.12 | Money still under guarantee: the business ₹499 itself | **FIXED (owner decision 3)**. Was: RISK (Q3) | `first_hire_fee` is not classified at all (`money-under-guarantee.service.ts:155,267`). It can still go back: refunded if no one is selected in 15 days, and part of a 100% refund on the guarantee plan. So this report's "received" was below the CEO received figure by every business ₹499. **Now** a paid `first_hire_fee` is "could still go back" while its first-hire window (`firstHireRefundDays`) is open and no one is selected. After that it is refund due (no selection, turn-downs below the limit), refunded (a live `first_hire_unfilled` refund) or safely earned (someone selected, or recorded as paid outside, which has no refund rule) (`firstHireItems`, `money-under-guarantee.service.ts`). |
| 2.13 | ₹499 paid outside the software (`firstHirePaidOutside`) | **FIXED (owner decision 4)**. Was: RISK (Q5) | No payment row is created (`first-hire.service.ts:250-282`). The ₹499 was in no cash total, books line or bank line. **Now** "Record ₹499 paid outside" (Finance or the CEO, FirstHireCard) asks how it was paid (cash, UPI to the company account, bank transfer, other). It creates a succeeded `first_hire_fee` payment with that `method`, `confirmedBy = recorded_outside`, and its own invoice. So it reaches the CEO totals, the P&L, books.csv ("Paid by: Cash" and so on), FN-Invoices and FN-Tax exactly like an in-app ₹499. **Counted once:** the business is marked paid only if it was not already (conditional update inside the transaction). A second record, or a record after an in-app payment, is refused with 409. Any ₹499 request still open is closed in the same transaction, so money arriving on it later is flagged (C1), never counted. Unchanged rules: a ₹499 recorded outside gets no automatic refund (as before; `queueFirstHireRefunds` skips it), and it is not a bank line. If it went into the bank (direct UPI or transfer), the statement credit still has to be set aside or returned on FN-MoneyIn, because it cannot be matched to the recorded payment (RISK R1). Older records marked paid outside before this change have no payment row (R2). |
| 2.14 | FN-Invoices and FN-Tax receipts: business ₹499 and guarantee upgrade | **FIXED (owner decisions 2 and 3)**. Was: RISK (Q6) | Receipts list and count `activation`/`reactivation` only (`finance-books.service.ts:612-622`; `finance-tax.service.ts:111`). A business ₹499 is on no invoice or receipt until someone is selected (then as the placement's invoice). If it is refunded first, it never shows on Invoices or Tax. A guarantee upgrade had no invoice line of its own (books showed it "against INV-…"). **Now** both are invoices issued on the payment (`Payment.invoiceCode/invoiceFeePaise/invoiceGstPaise`, same INV series), dated in the month paid. They are listed on FN-Invoices (download = the payment's receipt), on FN-Tax ("First hire" line, in the invoice count and GST to pay), in GSTR-1, on C-Payments-GST ("GST to pay") and in FN-Home's GST. The ₹499's placement no longer gets a second invoice for the same ₹499. A 15% first hire's placement invoice is net of the ₹499 (`placement-invoice.ts`). |

## 3. Refunds and credit notes

| # | Check | Verdict | Evidence |
| --- | --- | --- | --- |
| 3.1 | A refunded ₹499 (job seeker, ID not verified, or business first hire) reduces net revenue once | PASS | Type `refund` paid in the period → `refundsPaidPaise` → `netPaise` (`ceo-money.service.ts:107-118`). The same refund is in the P&L (`expense.service.ts:414-420`) and the books "Out" (`finance-tax.service.ts:298-302`). The first-hire refund is a `refund` with no placement (`placement.service.ts:996-1009`). Cash basis: income is counted in the month received, the refund in the month paid. |
| 3.2 | A duplicate ₹499 is neither income nor a revenue refund | PASS | `payment.service.ts:833-860` (see 1.8). |
| 3.3 | A business refund returns the fee only. GST is not reduced anywhere and there are no credit notes in the GST data | PASS after fix 1.6 | FN-Tax `creditNotes.gstPaise: 0` (`finance-tax.service.ts:158`); GSTR-1 lists no refunds (`:182-201`); FN-Home (`finance-home.service.ts:21-25`); C-Payments-GST now the same. |
| 3.4 | A refund's fee part is measured against its saved parts (first fee + salary differences) | PASS | `refundBasis` (`chain-refund.ts`); FN-Tax `refundedFee` (`finance-tax.service.ts:19-23`); C-Payments-GST `refundedFeePaise`. |
| 3.5 | FN-Refunds reason for a ₹499 first-hire refund | **BUG (fixed)** (wording) | The row said "no replacement in 15 days". It now says "first hire: no one selected within 15 days" (`refundWhy`, `finance-refunds.service.ts:23-39,292`). Test: "why a refund is owed". |
| 3.6 | C-Refunds and Command Center: a business ₹499 refund sent to the CEO | **FIXED (4 Dec)**. Was: RISK | Refunds without a placement are counted as **job seeker** refunds (`ceo-command-center.service.ts:175,201-202`; `ceo-money.service.ts:459,505-525`). A ₹499 first-hire refund reaches the CEO only if Finance sends it or the limit is below ₹499. |
| 3.7 | Refunding a paid no-bypass charge | **FIXED (10 Dec 2026)**. Was: RISK | Cancelling a paid charge says "refund it instead" (`bypass-charge.service.ts:291`), but no refund path existed for a charge. **Now** `POST /bypass-charges/:id/refund` (CEO, with a reason) raises a normal business refund payment that names the charge's payment (`refundsPaymentId`, one live refund per payment), for the fee and penalty only (the GST stays owed, as for every business refund) and approves it as the CEO's own action; Finance pays it from FN-Refunds (`refundKind = 'bypass_charge'`, reason "no-bypass charge refunded by the CEO"). The charge stays paid revenue; the refund counts as money out when Finance pays it. The invoice opens from a signed link (`/bypass-charges/:id/invoice/copy`), also on FN-Invoices. |
| 3.8 | A guarantee upgrade **rewrites a past invoice** | **FIXED (owner decision 2)**. Was: BUG (open) (Q7) | `markUpgraded` overwrites the first placement's `placementFee`/`gstAmount` (₹499/₹0 → full 15% + GST). It keeps the old `paidAt` and `invoiceCode` and does not check the month lock (`first-hire.service.ts:404-408`). So FN-Tax, GSTR-1, FN-Invoices and C-Payments-GST for the **selection month** change after the fact, even after that month is closed or GSTR-1 is filed. Meanwhile the cash totals count the upgrade in the month it was paid. **Now** the upgrade is its own invoice on the `guarantee_upgrade` payment, in the month paid. A ₹499 first hire has no placement invoice to rewrite. Every placement invoice's amounts are frozen when issued (`Placement.invoiceFeePaise/invoiceGstPaise`), and every invoice reader uses them: FN-Tax, GSTR-1, FN-Invoices, C-Payments-GST, FN-Home GST, the TDS register and the invoice document. `placementFee/gstAmount` stay the guarantee and refund basis. Migration `20261217000000_invoice_per_payment` freezes invoices already issued at what they printed (a starter upgraded before this change: the ₹499, GST 0). |

## 4. Downloads carry the screen totals

| # | Download | Verdict | Evidence |
| --- | --- | --- | --- |
| 4.1 | books.csv | PASS after fix 2.6 | Income lines = the cash-basis payments + paid bypass charges. GST column now follows the money totals rule; the GST column total = the CEO `gstPaise` for the month (test). |
| 4.2 | gstr1.csv | PASS | Same invoice sets as FN-Tax (1.13). Note 3.8. |
| 4.3 | tax.csv | PASS | Built from `tax()` (`finance-tax.service.ts:238-251`). |
| 4.4 | tds.csv | PASS (different scope) | A register for the financial year to date (`:205-235`). FN-Tax lists TDS recorded in the month plus certificates still due. |
| 4.5 | salary-sheet.csv | PASS | 1.17. |
| 4.6 | month-end-review.csv | PASS | Built from `review()`. Per-row amounts; no total row. |
| 4.7 | CEO table downloads (C-Payments, C-Payments-GST, C-Payments-Out …) | PASS | Client-side from the same rows (`PagedTable download`, page size 5,000). The C-Payments-GST download lists placement invoices only; paid no-bypass charges are in its "GST to pay" tile and on FN-Tax/GSTR-1. |
| 4.8 | C-Reports "Download Excel" / PDF | PASS | Built from the same `/ceo/reports` answer as the tiles (`web/src/screens/ceo/C-Reports/index.tsx:77-121`). |

---

## Fixed in this branch

1. **C-Payments-GST GST to pay** (1.6, 3.3): it no longer takes off credit-note GST, it now includes paid no-bypass charges, and it is labelled "GST to pay". It now matches FN-Tax and FN-Home.
2. **One GST rule for received money** (`receivedGstPaise`) is used by the CEO totals, the P&L and books.csv (2.6).
3. **P&L revenue** now uses `summariseReceived`, the same function as the CEO money totals (1.3).
4. **Money under guarantee** now includes paid guarantee upgrades (2.11).
5. **Month-end money out** no longer counts approved-only expenses or set-aside credits (1.16).
6. **FN-Refunds wording** for the ₹499 first-hire refund (3.5).

Tests:
- `src/modules/finance/money-totals-audit.spec.ts` (server)
- `web/src/screens/ceo/C-Payments-GST/PaymentsGst.test.tsx` (web)

## Owner decisions (Agastya, 4 Dec 2026) and what changed

1. **₹150 referral payout:** paid per person who joins a job. No change. Note: the same referred person placed twice pays twice (2.9).
2. **Guarantee upgrade invoicing:** its own new invoice, dated in the month it is paid. The first placement's invoice is never rewritten. GST follows the existing GST setting (0% until registration, no hard-coded rate) (3.8, 2.14).
3. **Business ₹499:**
   - It gets an invoice row on FN-Invoices and FN-Tax, like other fees.
   - It follows the same GST setting: the forced 0% is gone. The request is ₹499 plus GST at the signed agreement's `gstPercent`, the ₹499 plan's placement carries the agreement's GST, and a 15% balance or a guarantee invoices the rest net of the ₹499's fee and GST (`firstHireRequestAmount`, `firstHireBalanceInvoice`).
   - It counts in "money still under guarantee" while the 15-day first-hire window is open (2.12).
4. **₹499 paid outside the app:** recorded as a payment with its method and counted once in revenue, the P&L, books.csv and the CEO totals (2.13).
5. **FN-Home "Paid out":** all money that actually left in the period (salaries, refunds, referral payouts, expenses paid in bank and cash), with the breakdown under the tile. Approved-but-unpaid is excluded (1.15).
6. **Also fixed:** a business ₹499 refund that reaches the CEO is counted as a business refund on C-Refunds and the Command Center, with a first-hire check, instead of a job seeker refund (3.6).
7. **Also fixed:** what a business still owes on a 15% first hire waiting for payment now leaves out the ₹499 already paid, on FN-Invoices, FN-Home "fees overdue" and C-Payments "unpaid fees" (`owedOnPlacement`). Before, it showed the whole fee.

Tests:
- `src/modules/first-hire/first-hire-invoices.spec.ts`
- `src/modules/finance/money-totals-audit.spec.ts` ("owner decisions 4 Dec" blocks)
- `first-hire.e2e.spec.ts` (updated; runs in CI)
- web: `FirstHireCard.test.tsx`, `finance/_kit/screens.test.tsx`, `C-Payments-GST/PaymentsGst.test.tsx`

Still open:
- **R1.** A ₹499 recorded outside the app and also paid into the bank has no link to its statement credit, which stays unmatched until set aside or returned.
- **R2.** Closed. Businesses marked "paid outside" before this change have no payment row, but no back-fill is needed: production starts on a new server with no data (Agastya, 4 Dec).
- AGENTS.md §6 (₹499 GST rule, invoices) and `specs/data-design.md` (the new invoice columns) were updated with Agastya's approval (4 Dec).
- Codex review: refunded invoice rows on C-Payments-GST read "Refunded · GST still owed" (status `refunded`), not "credit note", because no credit note is issued until the CA answers.
- **R3. FIXED (10 Dec 2026).** The payment invoices (₹499, guarantee) now open as a full invoice with the CGST/SGST split (`GET /payments/:id/invoice?token=`); it becomes a "Tax invoice" by itself once the company GSTIN is in Settings.
- **Q2** (placement counts and categories) and **Q8** stay as written below. Q8 is answered by decision 3.

## Questions for Agastya (as asked on 4 Dec, kept for the record)


- **Q1.** Is the ₹150 referral payout once per referred candidate, or once per placement? Today a referred person who is placed twice (a second job, or a replacement placement for another business) earns the partner ₹150 each time (one per placement).
- **Q2.** "Placement fees (n)" and "Average fee per placement": should a replacement's salary-difference payment count as a placement? Should the business ₹499s and guarantee upgrades sit in their own "First hire" line instead of inside "Placement fees"?
- **Q3.** "Money still under guarantee": how should a paid business ₹499 be classified? For example, "could go back" until someone is selected or 15 days pass, then "safely earned" on the ₹499 plan or "under guarantee" on the 15% plan.
- **Q4.** FN-Home "Paid out in <month>": should it include salaries and money returned, like the cash flow? And should it include cash expenses?
- **Q5.** A ₹499 paid outside the software: should Finance record it as a payment, so it appears in revenue and the books?
- **Q6.** Should the business ₹499 get a receipt row on FN-Invoices and be counted on FN-Tax, like the job seeker ₹499? Should the guarantee upgrade get its own invoice?
- **Q7.** A guarantee upgrade on a ₹499 first hire: should it be a **new invoice** (or a supplementary invoice) in the month paid, instead of rewriting the first invoice in the selection month? The CA needs to confirm this before GST is switched on.
- **Q8.** On the ₹499 plan, `gstPercentAtCreation` is forced to 0 (`placement.service.ts:486`). Should the business ₹499 carry GST once Laboura is GST-registered?

## Notes for the browser test (Stages 2 and 3)

- C-Payments "Received incl. GST", the Command Center "Payments received" and FN-Home "Received" should agree for the same month.
- FN-MoneyIn "Received" is the bank's view and differs from those (1.5).
- C-Payments-GST "GST to pay", FN-Tax "GST to pay" and FN-Home "GST to pay for <last month>" should now agree for the same month.
- "Refunds paid" differs between C-Payments and C-Payments-Out or FN-Refunds by exactly the duplicate ₹499s paid back (1.8).
- "Refunds to pay" uses three definitions (1.10).
