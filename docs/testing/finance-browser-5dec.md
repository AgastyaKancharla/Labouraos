# Finance browser test fixes — 5 Dec 2026

From `finance-results.md` (NEW BUGS). Branch `fix/finance-browser-bugs-5dec` (from main after #276).
Left to others as agreed: UTC times and raw labels in downloads/search (#280's export layer), V Stylish / first-hire invoices / ₹0 row (#272).

| ID | Result |
|---|---|
| NB-01 High — "Pay the refund" bell opened "Unknown refund" | **Fixed.** The bell now links to `/finance/refunds/pay-<id>`; the refund route also accepts a bare payment id (older bells), and an unknown reference is a 404 "Refund … not found". |
| NB-02 High — every open bank day had a Close button; closing a later day first locked earlier days | **Fixed.** The server closes days strictly oldest first (409 `earlier_days_open` "Close <day> first", no override — replaces #276's confirm option). Bank shows the Close button only on the next day to close, "Close <day> first" on the others, and "Next day to close: <day> — show it" when that day is outside the period. |
| NB-03 — approved ₹499 refund with no payout details counted as ready | **Fixed.** Refund rows carry the receiver and whether their payout details are ready (none / flagged / 48-hour wait). Such refunds read "Waiting for bank details — send the payout details link" with the link on Refunds and the refund page, show days left of the 7, and are not counted in "Within your limit"/"To pay" or Money today's "Refunds within your limit" (own row "Refunds waiting for bank details"). The ID-not-verified "pay whoever paid" case (S14) still needs a payout account of the job seeker. |
| NB-04 — close dialog pre-filled our books' balance | **Fixed.** Empty; Finance types the statement balance (a difference still needs a note). |
| NB-05 — 96-day period showed the oldest 62 days | **Fixed.** The newest 62 days are shown, with "showing the newest 62, from <day>". |
| NB-07 / NB-08 — INV-00002 on Money in, PL-00002 on Invoices found nothing | **Fixed** (payment invoice numbers, placement and business codes searched). |
| NB-10 — generic "not found" pages | **Fixed** on the refund page and Match ("Refund not found" / "Bank credit not found" with a back link). |
| NB-11 / NB-14 — no live validation | **Fixed.** Pay/reject forms check the reason length (500 refund, 300 bill and bank forms); Add a bill checks supplier ≤120, description ≤300, GST < amount and no future date, with the button disabled until they pass. |
| NB-12 — Payouts "Job seekers" hid a job seeker refund | **Fixed** (a refund whose subject is a job seeker counts as the job seeker's; "Businesses" excludes it). |
| NB-13 — empty bills table said "change a filter" | **Fixed** ("No bills in this period yet" when no filter is set). |
| NB-17 — TOTAL row "draft" | **Fixed** ("Draft", "With the CEO", …). |
| NB-21 — "Send the total to the CEO" enabled for an empty sheet | **Fixed** on screen (the server already refused). |
| NB-15 — TL-00001 joining date | **Not fixed** (needs a look at the staff record; reported). |
| NB-19 — "Search people and records" on My payslip / My attendance | **Not fixed here**: it is the shared search box label, which #280 is changing. |
| NB-22 — bell count not cleared on Notifications | **Checked, by design:** opening the page marks everything seen (FN-Notifications calls `/notifications/seen`); the number left is open to-dos, which clear when the work is done. |
| NB-06, NB-09, NB-16, NB-18, NB-20, NB-23, NB-24 | Owner decision (GST) or the shared export/label/date-picker layer — not in this PR. |

Codex on #283 (fixed): a refund before a passed ID check that another person paid by a payment-only link is not offered the job seeker's payout details link (it goes back to whoever paid; it reads "Goes back to the person who paid" and is not counted as payable). The oldest-day-to-close guard now finds the first movement among credits, payouts, bills paid from the bank and salaries paid from the bank.

Receipt links (checked): each token is an HMAC over one payment id and an expiry, valid 90 days (`RECEIPT_LINK_VALID_DAYS`, `src/modules/payment/receipt-link.ts`); it opens only that payment's receipt, and staff screens make a fresh one each time. They appear only on signed-in Finance/CEO pages. No change made; shortening the 90 days would be an owner decision.

Tests: `src/modules/finance/finance-browser-5dec.unit.spec.ts`, updated `finance-must-5dec.unit.spec.ts` (strict close order, newest 62 days), e2e close-day test (opening balance so the order is deterministic), `web/src/screens/finance/_kit/must5dec.test.tsx` (bank, refunds waiting for details, not found).
