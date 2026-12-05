# CEO export check 5 Dec — fixes

From `downloads-results.md` (CEO and Manager exports, test site, 5 Dec). Raw UTC times and raw codes in CSVs (D6/D7) are fixed by the shared helper in PR #280. Money totals, fees paid and invoices (D3/D4) are in PR #272. The Manager's agreed salary (D1) is in PR #279. None of those are touched here.

## Fixed

| Item | What was wrong | Fix | Test |
| --- | --- | --- | --- |
| D2 Government placement export | The screen sent `fromDate`/`toDate`, the server only read `from`/`to`, so the period was ignored ("Today" still gave PL-00002, not joined). Headers were field names (`placementCode`, `monthlySalaryINR`) and status was a code | The server reads both names and filters by **joining date** (a placement not joined yet is in no period); an invalid date is 400 instead of matching everything. The screen sends `from`/`to` and writes readable headers (Placement, Joined on, Trade, Monthly salary (₹)…) and status in words. With no rows the file has only the header. The server's own CSV says the status in words too (`placement.service.ts exportPeriodDate`, `export-placements.dto.ts`, `C-Reports`) | `export-audit.spec.ts`, `placement-export.spec.ts` (DB) |
| D5 List downloads not audit-logged | Only "Export record" wrote an audit row | **Every export is logged** (`list.exported`: who, which list or file, filters, row count). (1) The server logs every list read of 500 rows or more (the "Download (Excel)" of every paged list asks for 5,000), so job-seekers.csv with full numbers, payments, flags, consent records, audit log, introductions, GST ledger and the PDFs built from them are logged even when called straight from the API (`ListExportAuditInterceptor`, global). (2) Files the screen builds from other answers (salary sheet, P&L, leaderboard, month-end, attendance, Finance downloads, government export, report PDF) are reported by the screen: `POST /audit-logs/exports`, CEO / Manager / Finance only (`downloadTextFile` and `printDocument` call it). Search text is never kept (only "(typed text)"), and digit runs are cut to the last 4, so no personal data goes into the audit log | `export-audit.spec.ts`, `csv.test.ts` |
| D8 Audit log 4,977 rows back to 14 Nov | — | **Answer: it is the export cap, not deletion.** Audit rows are never deleted: no code deletes `AuditLog` rows, and retention only deletes sessions, login-code requests, OTP sessions, expired links, old job runs and money records past 8 years. 14 Nov is simply the first row on the test site. The download takes at most 5,000 rows (`MAX_PAGE_SIZE`), newest first. **Fix:** when there are more, the download now says "Downloaded the first 5,000 of N rows. Narrow the dates to download the rest." (the Audit log already has a date filter). Polling rows stopped in #277 (list reads write no audit row) | `C-Audit.test.tsx` |
| D10 Money-out CSV | Blank header where the UTR was, no date, raw status | "Paid on" and "UTR" columns, status in words | — |
| D11 Month-end CSV | Checklist rows squeezed into the money columns (Record = Done, Proof = description) | Checklist is its own block after a blank line: Checklist, Status, Detail | `export-audit.spec.ts` |
| D12 Leaderboard CSV | Mixed units in one column ("8" activated and "1" placement; "0" vacancies and "2700" ₹), blank progress | Cells say what the screen says: "8 activated", "1 placement", "0 vacancies", "₹2,700 fees", "No target" | — |
| D13 Units | "25", "8", "4" | Refund guarantee "25 days left", vacancies "8 days", placements "Day 4 of 60" (CEO files; the Manager agents/staff files are PR #279's) | — |
| D14 Toasts | "Downloaded 1 rows", "1 invoices ready", no toast on table downloads | "1 row" / "1 invoice"; every table download says "Downloaded N rows" | `csv.test.ts` |
| D15 "Download month for salaries" | Only a link | Renamed "Open salaries for the month →" | — |
| Referrals fraud card | RF-00002's pill said "Name mismatch" (ID name ≠ registered name) but the card counted only open payout-name flags (0) | The card counts the partners the pill marks (payout name or ID name) and is labelled "Name ≠ registered name (payout or ID)" (`ceo-money.service.ts referrals`, outside #272's lines) | `export-audit.spec.ts` |
| Team & access footer 8 vs 9 | Footer counted active accounts; the table also lists deactivated ones | "8 staff accounts · 1 deactivated (also listed)" | — |

## Needs owner decision / left to other PRs

- **Leaderboard "8 activated" vs Manager "Main target done 1".** Different definitions today. PR #279 moves every target, Home and the Manager's Agents onto one rule, "Paid and ID checked" (`work-credit.ts`), for the agent each job seeker belongs to. The CEO's month leaderboard reads the same targets, so it lines up when #279 merges. The CEO's Today / Week / Custom leaderboard (`leaderboardRange`) already counts the 30-day start (`guaranteeStartsAt`), but by the agent who registered him. Switch it to `work-credit.ts` after #279 merges (that file is not on main yet, so not done here).
- **Sanketh missing from today's attendance.** By design: he is an owner account, and owner accounts mark no attendance (AGENTS.md §6 Attendance; `OWNER_ACCOUNT_NO_ATTENDANCE`). The attendance tiles leave owner accounts out too. Shifts still lists him; if the owner wants it, label him there as "owner account · no attendance".
- Other "numbers that disagree" in the file (placements footnote 15% vs PL-00001 50%, salaries loss-of-pay tile, below-minimum-wage check, Manager plan 157 in 100) are not in this task. Placements and salaries are PR #272's / #279's areas.
- D6/D7 (UTC times and raw codes in CSVs): PR #280's helper. D9 (Manager field-ops flags): Manager area.

## Notes

- The server-side export log covers paged lists asked for with 500+ rows. A screen that reads 500+ rows for its own use (not a download) would be logged as an export too; none of the CEO screens does this except the evidence pack and the invoices PDF, which are exports.
- Local web tests of the public Aadhaar screens fail here only because of the symlinked `node_modules` (vite refuses the zxing wasm path); CI runs them normally.
