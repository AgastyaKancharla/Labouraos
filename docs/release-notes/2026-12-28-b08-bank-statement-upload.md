# B08: Bank statement upload with no hand work (money build 2)

Finance and the CEO can now upload the AU Bank PDF exactly as it is downloaded. No retyping, no saving as Excel first.

## What changed for the person using it
- **PDF as downloaded** (a locked PDF asks for its password once; the password is used for that one read and never kept). CSV and text files keep working.
- **Excel (.xlsx) is not read.** No spreadsheet library exists in the project, so the upload says in words: "In Excel choose File, Save As, CSV". Nothing is guessed.
- **The same bank line is never entered twice.** The 12-digit UTR is the key. Uploading the same file twice adds zero new lines.
- **LABOURA is no longer saved as the payer's name.** That is our own company name on the bank line. The paying app (Paid via PhonePe, GPay ...) goes into its own field `paidViaApp`. The Money in list shows "Payer not on the bank line · paid via PhonePe".
- **Money out (debit) lines are kept** in their own table, `BankDebit`, instead of being skipped.
- **Balance check:** opening + money in - money out must equal closing. If not, a clear warning is shown and the lines are only added after a tick on "I have read the warning above and still want to add these lines."
- **Missing days:** the Bank page and the upload say in words which days no statement covers, e.g. "19 and 20 Dec are missing".
- **After each upload the existing matching runs** (UTR + exact amount against payment proofs from #623, and the existing auto-match) and the answer says, e.g. "40 lines: 17 new, 9 linked by themselves, 14 still waiting".
- **Money in** has a new tile "Lines in the statement". Its number is the list: tap it and only those lines are shown.
- **Bank page** has a card "Bank statements uploaded" (period, opening, closing, adds up or not, line counts).

## Database change (additive only)
Migration `prisma/migrations/20270124000100_bank_statement_upload/migration.sql`:
- `ALTER TABLE "BankCredit" ADD COLUMN "paidViaApp" TEXT` (nullable).
- `CREATE TABLE "BankDebit"` (money-out lines; unique `lineKey`; indexes on paidAt, bankUtr, uploadId) with row level security enabled.
- `CREATE TABLE "BankStatementUpload"` (one row per import: period, opening/closing, totals, balance-check result, missing days, line counts, who uploaded) with row level security enabled. It never stores the file or its name.

Nothing is dropped, renamed or rewritten. Existing rows are untouched.

## New dependency
`pdfjs-dist` 6.4.299 (already used by the web app) is now also a root dependency. It reads the PDF text on our own server in a short-lived child process (30 s limit, 20 MB output limit, 5 MB file limit, 40 pages). No outside service is called.

## One-time data fix (NOT run by this release)
`docs/release-notes/b08-blank-laboura-payer-names.sql` blanks the payer name where it is the wrong "LABOURA" (the analysis found 17 lines). It is run once by hand by a person with database access, inside a transaction, after looking at the count. It is not part of the migration and is never run on startup. Old lines do not get their `paidViaApp` filled in (not shipped).

## Rollback
Revert the PR. The new columns/tables stay (harmless); lines already added stay in the books.

## Not covered
- Only the AU Bank PDF layout is read. Another bank's PDF is refused with a plain message.
- Lines that stay unmatched from earlier uploads are re-tried by UTR when the same statement is uploaded again (not by reference).
