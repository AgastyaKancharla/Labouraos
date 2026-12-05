# Finance phase 2 (record-changing) test fixes — 5 Dec 2026

From `finance-results-phase2.md`. Branch `fix/finance-phase2-5dec` (from main after #283).

| ID | Result |
|---|---|
| P2-01 High — Bank "next day 29 Nov" vs Month-end "30 days not closed from 1 Nov" | **Fixed** with the owner's rule: bank days before the first money in our books (or before the opening balance's day, when set) need no closing. One helper (`books-start.ts`: `booksStartDay` / `firstMovementDay`, counting credits, payouts, bills and salaries paid from the bank) is used by Bank (days before it read "Before the books start" / "Before the opening balance"), the close guard (a day before it is refused), the next day to close and the Month-end checklist (November on the test site, books start 29 Nov: counts 29–30 Nov only). The opening balance form's date now defaults to that day, not today. |
| P2-02 — a corrected credit lost its reference match and flag | **Fixed.** After a correction the reference match runs again (`PaymentService.rematchCorrectedCredit`, the same matching as a new line): it confirms the payment when the note's reference and amount agree, or raises the right flag again. The correction's audit row records the result; the toast says "matched by its reference". |
| P2-03 — "Money moving today" said "· matched" for set-aside, returned and duplicate credits | **Fixed** ("set aside (not Laboura's)", "returned to the payer", "paid twice — refund owed"; Bank lines say "Paid twice · refund owed"). |
| P2-04 — voids and corrections not on the CEO's review | **Fixed.** The Month-end review lists "Statement credit voided" / "Statement credit corrected: amount ₹400 → ₹499, date …" with who, why and the amount (from the audit log); the CEO can mark them like other actions. They were already in the audit log. |
| P2-05 — Reject shown on an approved refund, always refused | **Fixed.** Finance no longer sees Reject on an approved (or failed) refund, or on a paid-twice refund; it gets "Ask the CEO to cancel" (`POST /finance/refunds/:ref/ask-ceo-cancel`, reason required, audited). The request is recorded on the refund (`ceoApprovalReason = cancel_requested`, who, when, the reason as its note) **without changing its status**: it leaves Finance's pay list (Payouts refuses to pay it) and shows on the CEO's Refund approvals with "Cancel the refund" (the usual cancel of an approved refund, which puts the job seeker or placement back) and "Keep the refund" (`POST /finance/refunds/:ref/keep`, CEO only: the request is cleared and the refund carries on unchanged). A refund not approved yet keeps Reject. |
| P2-06 — Expenses footnote "up to ₹10,000" | **Fixed** ("below ₹X: you approve · ₹X and above: the CEO", from the configured limit). |
| P2-07 — raw "duplicate_refund" | **Fixed** ("Paid twice · refund owed"). |
| P2-08 — hand match read "Matched by reference" | **Fixed**: only a credit matched the moment it was added says "by reference"; a later match reads "Matched by Finance". |
| P2-09 — Received count included the returned credit | **Fixed**: count and ₹ both leave out returned and set-aside money; the tile adds "₹… returned (n)". |
| P2-10 — paise in flag evidence and messages | **Fixed**: flag evidence in rupees and plain words ("received ₹600 · owed ₹499 · ₹101 more"); the set-aside and over-₹1-crore messages are plain words. |
| P2-11 — paid-twice refund showed the day-30 checks | **Fixed**: its own checks (first ₹499 paid, a second payment came in, raised by the system). |
| P2-12 — opening balance date defaulted to today | **Fixed** (see P2-01). |
| P2-13 — voided credit showed "VOID-…" | **Fixed**: Match shows "Voided (not on the statement)", the UTR as typed struck through, and the reason. |
| P2-14 — bill with no file rang "to approve and pay" and counted as due | **Fixed** for bills: the bell says "attach the bill file first"; Money today's "Bills waiting to be paid" and Expenses "Due now" leave it out ("n bills need the file first"). **Not done:** the refund bell still says "ready to pay" while the refund waits for bank details (Refunds and Money today already say it). |
| P2-15 — "link sent 00:14" with no date | **Fixed** (date and time when not today). |
| P2-16 — no-time credit stamped 23:59 on a past day | Info for the owner; unchanged. |

Codex on #285 (fixed): the cancel request no longer changes the refund's status (above); paid-twice refunds are accepted; credit corrections and voids are not counted as money out in the review's total. CI: a missing import of `PaymentService` in `bank-credit-fix.service.ts` fixed.

Tests: `src/modules/finance/finance-phase2-5dec.unit.spec.ts`, `web/src/screens/finance/_kit/phase2.test.tsx`.

## From the CEO phase-2 test (added to this PR)
- **C2-01 High:** the CEO can cancel an approved refund directly: Money out rows show the PAY- code, link the job seeker or business to their record, and offer "Cancel this refund" (with a reason; the same cancel as Finance's Refunds, which puts the job seeker or placement back). A refund Finance asked to cancel also offers "Keep the refund". Refund approvals offers the same two for cancel requests.
- **C2-02:** Money out uses Finance's words: "Approved · waiting for bank details" (or flagged / 48-hour wait / goes back to the person who paid) instead of "ready to pay".
- **C2-03:** a bill waiting for the CEO with no bill file says why approving is off: "Needs the bill file — ask Finance to attach it" (no bill, no payment stays the rule).

CI fixes: the Month-end e2e now follows the one first-day rule (bank days are "done" exactly when no day after the books start is missing); the CEO's Refund approvals reads pending refunds and cancel requests in two queries (the business ₹499 refund check is unchanged).
