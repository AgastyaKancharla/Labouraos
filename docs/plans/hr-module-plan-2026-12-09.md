# LABOURA — HR module plan (research and design only)

Date: Wed 9 Dec 2026. Code read: `main` at `74fc987`. Nothing was changed, pushed or deployed.
Written for the owner (read on a phone). Not legal or tax advice: every rule below is for the CA or lawyer to confirm.

---

## 1. Summary

1. **Logins, attendance, leave, salary sheets and payslips are already built.** About half of HR exists. It sits with the CEO, Managers, Team Leads and Finance. There is no HR role.
2. **Missing:** an HR role, staff documents, offer and appointment letters, probation, onboarding and exit checklists, policy sign-off, PF/ESI/PT deductions (they are fixed at ₹0) and statutory reports for the CA.
3. **Do not build HR code before Monday.** The freeze is Thursday 23:00. Run HR on paper and a locked Drive folder for the first 3 weeks. The CEO keeps creating accounts.
4. **The first real deadline is 1 Jan 2027.** That is when December pay is prepared. If ESI and professional tax apply (likely), payroll must deduct them by then. Build that first.
5. **Laws that likely apply now, at about 11–15 staff:** Shops & Establishments registration, professional tax registration, ESI (10+ staff), Karnataka Labour Welfare Fund (10+ staff), a POSH Internal Committee (10+ staff), appointment letters, minimum wage and payslips.
6. **PF becomes compulsory at 20 staff.** You may reach that in month one. Since 17 Sep 2026 the PF wage ceiling is ₹25,000, not ₹15,000.
7. **Big risk to check this week: salaries vs Karnataka minimum wage.** The 22 May 2026 notice lists ₹25,714/month for unskilled work in Bengaluru (Zone 1), for the jobs it covers. Whether it covers your staff, and whether it is legally valid, is not settled. Ask the CA or lawyer before you make offers.
8. **The HR module design:** a new `hr` role that sees staff only. It never sees job seekers, businesses, customer money or revenue. Onboarding hands off to the existing account set-up (temporary password, device approval, login code, Team Lead).
9. **Size:** the first-month build is about 8 pieces of work (mostly M). See section 5.

---

## 2. How corporate HR works, and what applies to LABOURA now

Plain-English walk through a person's whole time at a company.

### 2.1 Recruitment and interviews
- A job opening is approved (role, team, salary range).
- Candidates come in from referrals, job sites and walk-ins.
- HR screens them by phone. The Team Lead or Manager interviews. HR keeps notes and the decision.
- **LABOURA now:** yes. HR is your "first point of contact".

### 2.2 Offer and appointment letters
- **Offer letter:** role, salary, joining date, probation. The candidate signs to accept.
- **Appointment letter:** given on joining. It sets out the job, pay, hours, leave, notice and rules.
- **Law:** the new OSH Code rules make appointment letters **compulsory for every worker** ([Mondaq, May 2026](https://www.mondaq.com/india/employee-benefits-compensation/1785848/the-four-labour-codes-and-their-rules-a-complete-guide-for-karnatakas-manufacturing-sector); [Business Today](https://www.businesstoday.in/latest/economy/story/bt-explainer-the-centre-has-notified-the-rules-under-the-four-labour-codes-heres-what-it-means-530658-2026-05-09)).
- **LABOURA now:** yes, from day one.

### 2.3 Documents collected at joining
Typical list:
- Photo. The system already takes a live selfie.
- ID proof. **Aadhaar:** never store the number or a copy (AGENTS §2.3). Use PAN, a driving licence or a voter ID copy. The lawyer must confirm how this works for PF/ESI sign-up.
- PAN. Needed for TDS on salary and tax forms.
- Bank account. The system already has this (`StaffSalaryAccount`).
- Address proof and an emergency contact.
- Education certificate (if the job needs it).
- Previous employer's relieving letter and UAN (PF number), if any.
- Signed offer, appointment letter, staff agreement and policy sign-off.
- **Police verification:** not required by law for office staff. It is a choice, and it needs the person's written consent. Worth considering for field agents, who visit shops (owner decision, Q9).

### 2.4 Onboarding checklist
Documents in → accounts made → bank account set → salary set → PF/ESI enrolment on the government portals → policies signed → first-day training → Team Lead assigned.

### 2.5 Employee master record
One record per person: legal name, code, role, team, joining date, probation end, salary, bank, PAN, UAN, ESI number, emergency contact, documents, letters, status.

### 2.6 Probation and confirmation
- Usually 3–6 months.
- At the end, the manager reviews and HR issues a confirmation letter, or extends probation.
- The length is your decision. No fixed law for a company your size (lawyer to confirm).

### 2.7 Attendance, leave and holidays
- **Hours (Karnataka shops law):** 9 hours a day and 48 a week, a rest after 5 hours, a 12-hour spread, overtime at double pay ([India Briefing, Jun 2026](https://www.india-briefing.com/news/karnataka-shops-commercial-establishments-act-compliance-45479.html/)). The new codes also set 48 hours a week and double-rate overtime ([Mondaq](https://www.mondaq.com/india/employee-benefits-compensation/1785848/the-four-labour-codes-and-their-rules-a-complete-guide-for-karnatakas-manufacturing-sector)).
  - **Check this:** your setting is 09:30–18:30 (9 hours), 6 days a week, Sunday off. That is a 54-hour spread a week, with 8 working hours a day (48 a week). The lawyer must confirm that it fits.
- **Leave (Karnataka shops law):** earned leave of 1 day per 20 days worked, plus up to 12 days of sick/casual leave a year (same India Briefing source).
  - The software gives 1 casual + 1 emergency day a month (24 a year), with **no earned leave and no carry-forward or encashment**.
- **Festival and national holidays:** sources disagree.
  - One says at least 5 paid holidays ([L&S](https://employmentlaw.lkslaw.com/holidays/karnataka)).
  - Another says 10: 26 Jan, 1 May, 15 Aug, 2 Oct, 1 Nov, plus 5 festivals ([Simpliance](https://www.simpliance.in/nfh_detail/karnataka)).
  - **The lawyer must confirm.** The CEO enters holidays on the existing Holidays screen.

### 2.8 Payroll
- **Salary structure:** basic + HRA (house rent allowance) + other allowances.
  - **New wage rule:** basic (+DA) must be at least 50% of total pay. Allowances above 50% count as "wages" for PF, gratuity and similar ([PIB Code on Wages factsheet](https://pib.gov.in/FactsheetDetails.aspx?Id=150481)).
  - Our payslip already shows basic 50%, HRA 20%, special 30% (`payroll-rules.ts` `earningsSplit`). The CA must confirm.
- **Pay date:** within 7 days of the next month ([PIB](https://pib.gov.in/FactsheetDetails.aspx?Id=150481)).
- **Payslip:** must be given on or before payment, on paper or electronically (same PIB source).
- **PF (provident fund, a retirement savings scheme):**
  - Employee pays 12%. Employer pays 12% (3.67% to PF + 8.33% to pension), plus 0.5% insurance (EDLI) and 0.5% admin charges.
  - Compulsory for wages up to **₹25,000/month from 17 Sep 2026** ([BDO](https://www.bdo.in/en-gb/insights/alerts-updates/alert-new-epf-ceiling-hiked); [SCC Online](https://www.scconline.com/blog/post/2026/09/19/labour-ministry-notifies-25000-wage-ceiling-under-social-security-code/); [Staffnews FAQ](https://www.staffnews.in/2026/10/revision-of-epfo-statutory-wage-ceiling.html)).
  - Monthly return and payment within 15 days of month end ([Zoho](https://www.zoho.com/in/payroll/academy/taxes-and-compliance/epf-scheme-2026-guide.html)).
- **ESI (state medical insurance):**
  - Employee pays 0.75%, employer 3.25%.
  - Covers people earning up to **₹21,000/month** (re-notified from 21 Nov 2026).
  - No employee share when average daily wage is ₹176 or less ([Legal Service India](https://www.legalserviceindia.com/Legal-Articles/esi-wage-ceiling-social-security-code-2026/); [SCC Online](https://www.scconline.com/blog/?p=402264)).
- **Professional tax (Karnataka):**
  - ₹200/month for salary of ₹25,000 and above. Nothing below that ([Zoho](https://www.zoho.com/in/payroll/academy/payroll-laws/karnataka/professional-tax.html)).
  - **February is ₹300** from 2026 ([TeamLease, Jan 2026](https://teamleaseregtech.com/updates/article/51970/karnataka-govt-issued-advisory-for-payment-of-profession-tax-for-the-m/)).
  - Pay by the 20th of the next month. The company also pays its own PT; the yearly figure is listed as ₹2,500 (Zoho). The CA must confirm the exact ₹25,000 edge.
- **TDS on salary (income tax taken from pay):**
  - From 1 Apr 2026 the new Income-tax Act 2025 applies. The old section 192 is now **section 392**. The yearly certificate (old Form 16) is now **Form 130**. The quarterly return (old 24Q) is now **Form 138**.
  - Deposit by the 7th of the next month ([Zoho](https://www.zoho.com/in/payroll/academy/taxes-and-compliance/new-income-tax-act-2025.html)).
  - At agent salaries it is probably ₹0. The CA must confirm, and whether a TAN (tax deduction number) is needed now.
- **Bonus:** at least 8.33% and at most 20% of wages, for people under a wage limit set by the government ([PIB](https://pib.gov.in/FactsheetDetails.aspx?Id=150481)). Which company size it applies from is not verified (commonly 20+). Ask the CA.
- **Gratuity (lump sum when someone leaves):** after 5 years. For fixed-term staff, **after 1 year** ([PIB SS Code factsheet](https://www.pib.gov.in/FactsheetDetails.aspx?id=150473)). Which company size it applies from is not verified. Ask the lawyer.
- **Karnataka Labour Welfare Fund:**
  - Now applies to **10+ employees** from 7 Jan 2026 ([KSK](https://ksandk.com/newsletter/karnataka-labour-welfare-fund-coverage/)).
  - Employee ₹50, employer ₹100 ([KSK](https://ksandk.com/newsletter/karnataka-labour-welfare-fund-amendment-act-2025/)). How often (yearly?) and the due date are not verified.

### 2.9 Statutory registrations and filings
- **Shops & Establishments (Karnataka):** register on e-Karmika within 30 days of opening and display the certificate ([India Briefing](https://www.india-briefing.com/news/karnataka-shops-commercial-establishments-act-compliance-45479.html/)). A 2026 amendment reportedly made registration lifetime. Not verified.
- **Labour Codes status:**
  - All four codes took effect on **21 Nov 2025**. Central rules were notified on **8 May 2026** ([Business Today](https://www.businesstoday.in/latest/economy/story/bt-explainer-the-centre-has-notified-the-rules-under-the-four-labour-codes-heres-what-it-means-530658-2026-05-09)).
  - **Karnataka is mixed:**
    - Draft Code on Wages rules dated 23 Jan 2026 ([Lexplosion](https://lexplosion.in/government-of-karnataka-invites-comments-on-draft-code-on-wages-karnataka-rules-2026-by-08-03-2026/)).
    - Draft Social Security rules dated 29 Jan 2026 ([TeamLease](https://teamleaseregtech.com/updates/article/52250/draft-code-on-social-security-karnataka-rules-2026/)).
    - OSH rules in draft. One firm lists the Wages and IR rules as final ([Mondaq](https://www.mondaq.com/india/employee-benefits-compensation/1785848/the-four-labour-codes-and-their-rules-a-complete-guide-for-karnatakas-manufacturing-sector)).
    - As of Nov 2026, Karnataka is **not** on the list of states with final rules for all four codes ([Business Today, 20 Nov 2026](https://www.businesstoday.in/jobs/story/one-year-of-labour-codes-implementation-some-progress-made-but-still-a-long-way-to-go-568765-2026-11-20)).
  - **The lawyer must confirm which Karnataka rules are final.**
- **Registers:** wages, deductions and employee registers can be kept electronically. Keep them **5 years** ([Lexplosion](https://lexplosion.in/government-of-karnataka-invites-comments-on-draft-code-on-wages-karnataka-rules-2026-by-08-03-2026/); [PIB](https://www.pib.gov.in/FactsheetDetails.aspx?id=150473)).

### 2.10 Performance review and training
- Monthly targets exist (Phase 6.7). So do coaching notes and written warnings (`StaffCoachingNote`).
- A formal review at probation end and then yearly is normal practice. It is not a legal duty.
- Training records: who was trained, on what, and when.

### 2.11 Grievance and POSH
- **POSH (sexual harassment law):** any workplace with **10 or more employees** must set up an **Internal Committee** ([SS Rana](https://ssrana.in/posh-law/articles/mwcd-notification-on-she-box-portal/)).
  - Karnataka has asked employers to register the committee on the central SHe-Box portal. Breaking the rules can mean a penalty under section 26 (same source).
  - Committee make-up (normally a senior woman as presiding officer plus an outside member) and the yearly report: **the lawyer must confirm**.
- **Staff grievance:** a route to raise a complaint that is not about pay. It should not go to your own boss if the complaint is about them.

### 2.12 Exit
- Resignation → notice period → handover → return of company items (phone, SIM, ID card) → access removed → full-and-final settlement → experience and relieving letters.
- **Law:** on resignation or termination, wages are due **within 2 working days** ([PIB](https://pib.gov.in/FactsheetDetails.aspx?Id=150481)).
- Karnataka shops law: one month's notice or pay in lieu, "subject to conditions" ([India Briefing](https://www.india-briefing.com/news/karnataka-shops-commercial-establishments-act-compliance-45479.html/)). The lawyer must confirm.

### 2.13 HR reports and record keeping
- Headcount, joiners and leavers, attendance, leave balances, the payroll register, PF/ESI/PT challans (payment slips), and the registers.
- Our existing rule keeps money records for 8 years (AGENTS §6). Labour registers are 5 years. The CA must confirm the income-tax period.

### 2.14 Employee data privacy (DPDP)
- The DPDP Rules were notified 13 Nov 2025. Most duties apply from **13 May 2027**: security, notices, erasure, and 72-hour breach reporting. Requests must be answered within 90 days ([Bar & Bench](https://www.barandbench.com/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025)).
- A government order of Oct 2026 points to some sections starting **13 Mar 2027** ([India Briefing](https://www.india-briefing.com/news/dpdp-removal-of-difficulties-order-2026-consent-data-audit-47274.html/)). The lawyer must confirm dates.
- **Practical meaning:**
  - Collect only what HR needs.
  - Lock it down and log every view.
  - Delete rejected candidates' data and ex-staff documents on a schedule.

### 2.15 What applies to LABOURA — now (about 11–15 staff) vs later (20–25)

| Item | When | Why (threshold) |
|---|---|---|
| Shops & Establishments registration | Now | Within 30 days of opening |
| Appointment letter for everyone | Now | OSH Code rules |
| Minimum wage check | Now | Applies to every employee |
| Payslip on or before pay, pay by 7th | Now | Code on Wages |
| Final pay within 2 working days of exit | Now | Code on Wages |
| Professional tax registration and deduction | Now | Any employee; ₹200 only for ₹25,000+ salaries |
| ESI registration | Now (10+) | Covers staff earning ≤ ₹21,000 |
| Karnataka Labour Welfare Fund | Now (10+) | From 7 Jan 2026 |
| POSH Internal Committee | Now (10+) | POSH Act |
| Holidays and leave per Karnataka law | Now | Lawyer to confirm the numbers |
| TDS on salary | Now, if anyone is taxable | Probably ₹0 at agent pay; CA to check |
| PF registration | At 20 employees | Wage ceiling ₹25,000; can join voluntarily earlier |
| Bonus | Probably 20+ (CA to confirm) | Wage limit set by government |
| Gratuity | Builds up with service; size threshold to confirm | 5 years, or 1 year for fixed-term |
| Crèche (childcare) | 50+ | Not soon ([PIB](https://www.pib.gov.in/FactsheetDetails.aspx?id=150473)) |
| DPDP duties | From 2027 | Build the habits now |

> **ESI + minimum wage clash:** if the minimum wage for your staff really is above ₹21,000, most staff would earn above the ESI ceiling and ESI would cover few people. The CA must work this out from the real salaries.

---

## 3. What we already have vs missing

Covered = works today. Partly = some of it. Missing = nothing in code.

| HR process | Status | Where (file paths) |
|---|---|---|
| Candidate list and interview notes | Missing | — |
| Offer / appointment letters | Missing | (legal docs exist only for customers: `src/modules/legal/`) |
| Staff account creation | Covered | `src/modules/staff/staff.service.ts` `createStaff`, route `POST /staff` (CEO, Manager) in `staff.controller.ts:40-47` |
| Temporary password, first-login selfie, password, authenticator | Covered | `staff-setup.service.ts`, `staff-photo.service.ts`, AGENTS §7 Login |
| Device approval | Covered | `staff-device.service.ts`, `staff-device.controller.ts` |
| Daily login code | Covered | `src/modules/login-code/` |
| Reporting line (agent → Team Lead) | Covered | `staff.controller.ts` `POST /staff/:id/reporting-line`; `reporting-scope.service.ts` |
| Joining date | Covered | `Staff.joinedOn`, `PUT /staff/:id/joined-on` (CEO only) |
| TeleCMI agent set-up for call agents | Missing (server secret) | `src/modules/telephony/telecmi.ts` (audit B3) |
| Employee master record (legal name, PAN, UAN, ESI no., emergency contact, address, designation) | Missing | `Staff` model has only name, code, role, email, joinedOn (`prisma/schema.prisma:1082+`) |
| Staff documents (upload, verify, keep, delete) | Missing | Private storage pattern exists: `src/modules/finance/expense-bill.storage.ts`, `staff-photo.service.ts` |
| Probation and confirmation | Missing | — |
| Onboarding checklist | Missing | — |
| Policy acknowledgement | Missing | (customer version: `LegalAcceptance`; nothing for staff) |
| Attendance (sign-in starts the day, statuses, corrections) | Covered | `src/modules/attendance/` (`attendance.service.ts`, `attendance-requests.*`) |
| Leave (casual and emergency, half day, routing) | Partly | `leave.service.ts`, `LeaveAccrual`, `LeaveRequest`; no earned leave, no carry-forward or encashment |
| Holidays | Covered | `holiday.controller.ts` (CEO writes) |
| Shifts and weekly off | Covered | `PricingPolicy.shiftStart/End`, `weeklyOffDays`; `Staff.shiftStart/End` |
| Salary per person (history kept) | Covered | `StaffSalary`; `PUT /finance/staff-salaries/:staffId` (CEO only), `finance-b.controller.ts:110` |
| Salary bank or UPI account | Covered | `StaffSalaryAccount`; `finance-c.controller.ts:104-120` (CEO, Finance) |
| Salary sheet from attendance, CEO approves, Finance pays | Covered | `payroll.service.ts`, `PayrollRun`, `PayrollLine`, `payroll-rules.ts` |
| Basic / HRA / special split | Partly | Fixed 50/20/30 for display only (`payroll-rules.ts` `earningsSplit`) |
| PF / ESI / professional tax deductions | Missing (always ₹0) | `payroll-rules.ts` `STATUTORY_DEDUCTIONS`, "Added after company registration" |
| Labour Welfare Fund | Missing | — |
| TDS on salary | Missing | Only customer TDS exists (`TdsReceivable`) |
| Payslips (bell, view, download) | Covered | `payroll-self.controller.ts` (`my-payslips`), `resendPayslips` in `payroll.service.ts:1155` |
| Payroll corrections, month lock | Covered | `PayrollCorrection`, `MonthClose`, `src/modules/month-lock/` |
| Salary sheet CSV, books CSV | Covered (CEO, Finance) | `finance-b.controller.ts:155` `salary-sheet.csv` |
| PF / ESI / PT / LWF return files for the CA | Missing | — |
| Bonus, gratuity | Missing | — |
| Performance review | Partly | Targets (Phase 6.7), `StaffCoachingNote` (note, written_warning) |
| Training records | Missing | — |
| Staff grievance and POSH | Missing | `StaffRequest` covers only hits, targets, days and warnings (`src/modules/requests/`) |
| Exit: deactivate, sessions ended, work handed over | Covered | `staff.service.ts:644-747` `deactivateStaff` (+ split hooks) |
| Exit: notice, asset return, final settlement, letters | Missing | — |
| Days not on staff not paid | Covered | `StaffAwayPeriod`, `payroll-rules.ts` `onStaffOn` |
| HR role | Missing | Roles are fixed (`rbac.types.ts`; `schema.prisma:1089` is a text column, not a database enum) |
| Retention rule for ex-staff data | Missing | `retention.service.ts` covers sessions and customers only |
| WhatsApp to staff | Missing | Staff have no WhatsApp number on file; only the encrypted `callRoutingPhone`. Temporary password "Share on WhatsApp" is a manual share link |

---

## 4. Proposed HR module design

### 4.1 The HR role (`hr`)

**Who:** one HR person, reporting to the CEO. Signs in with an authenticator app (like Finance). Their device is approved by the CEO.

**HR can:**
- See and edit all staff records **except the CEO's**.
- Manage candidates, documents, letters, onboarding and exit checklists, policies and holidays.
- Create **call agent and field agent** accounts, with a Team Lead. Team Lead accounts only if you allow it (Q4). Manager, Finance, HR and CEO accounts stay CEO-only.
- See attendance and leave for everyone except the CEO. Can decide leave only as a backup when the person's line has not decided in 48 hours (owner to confirm; today the Team Lead decides).
- See salary structures, payslips and the salary sheet (read only). **Propose** a salary. The CEO approves it (today `PUT /finance/staff-salaries` is CEO only, and stays so).
- Download staff lists and statutory CSVs. This is allowed because they contain only staff, never customers.

**HR can never:**
- See job seekers, referral partners, businesses, vacancies, interviews or placements.
- See payments, invoices, refunds, payouts, expenses, GST, revenue, pricing or bank balances.
- Prepare, approve or pay payroll. Finance prepares and pays; the CEO approves.
- Reveal login codes, approve devices or reset passwords. That stays with the Team Lead, Manager and CEO (AGENTS §7). HR can only ask for a reset, which the CEO sees as a bell.
- See any full phone number. Staff and candidate numbers are stored encrypted. HR sees the last 4 digits. WhatsApp messages are sent by the system or via a share button. Only the CEO sees full numbers (AGENTS §7).
- See the general audit log. HR sees only rows about HR actions.

**How to enforce it on the server (no UI-only hiding):**
- Add `'hr'` to `Role` and `RBAC_MATRIX` in `src/common/rbac/rbac.types.ts`. Set every customer resource and `payment`, `pricing` and `target` to `none`, and `staff` to `all`.
- All 683 existing `@RequireRoles(...)` guards list roles one by one. A new role is therefore **refused everywhere by default**. Good and safe. Add `hr` only to the new `/hr/...` routes, plus `my-payslips`, `my-salary-account`, holidays read and own attendance and leave.
- `src/common/rbac/money-visibility.ts`: HR stays a "no money" role for every answer, with one narrow allowlist. Salary fields (`monthlyPaise`, payslip lines) are allowed only on `/hr/...` salary routes.
- `pii-masking.interceptor.ts`: add `hr` to the masked-phone roles.
- `src/common/auth/sign-in-roles.ts`: add `hr` to `AUTHENTICATOR_ROLES`. Device approval by the CEO only.
- `Staff.role` is a text column, so **no database enum migration** is needed.
- New tests (AGENTS §9 requires "role is denied" tests). HR is refused with 403 on:
  - `/job-seekers`, `/businesses`, `/payments`, `/finance/*` (except the allowlist), `/manager/*` and `/audit-logs`.
  - Login-code reveal and device approve.
  - `PUT /finance/staff-salaries`.
  - Creating CEO, Manager or Finance accounts.

**The Manager no-money rule stays.** Managers never see salaries. Team Leads see their team's attendance and leave only.

### 4.2 Screens (office web app, new "HR" portal at `/hr`)

1. **HR-Home:** today's joiners, missing documents, probation ending in 14 days, exits in progress, the next statutory dates (PT 20th, PF/ESI 15th, salary by 7th). Counts only.
2. **HR-Candidates:** list with stages: new → screened → interview booked → interviewed → selected → offer sent → accepted → joined / rejected / no-show. Shows interview notes, who interviewed and the decision reason.
3. **HR-Candidate:** details (phone shown as last 4), the interview record, and the "Make offer" button. The offer needs the CEO's salary approval.
4. **HR-Onboarding:** one card per new joiner with the checklist (4.5). A red item blocks "Ready to start".
5. **HR-People:** the staff directory. Filter by role, team, status, probation.
6. **HR-Person:** tabs:
   - Details (master record).
   - Documents.
   - Letters.
   - Salary (structure, payslips: view only).
   - Attendance and leave (view).
   - Assets.
   - History (HR audit rows).
7. **HR-Documents:** everything missing, waiting for a check, or due for deletion.
8. **HR-Letters:** templates (offer, appointment, confirmation, experience, relieving, warning) with fields filled from the record. Printable page and PDF.
9. **HR-Policies:** policy texts with versions, and who has signed which version.
10. **HR-Statutory:** monthly CSVs for the CA: PF return lines, ESI lines, PT, LWF, joiners and leavers. Also shows the company's registration numbers, which the CEO fills in Settings.
11. **HR-Exits:** a list of exits and their checklist (4.9).
12. **HR-Holidays:** the existing holiday list. HR edits it; the CEO is told.

**For the CEO:**
- **C-Team** gets an "HR" tab: approve a salary proposal, see onboarding status.
- The CEO creates the HR account itself.

**For staff (console and Laboura Field "Me"):**
- My documents (what is missing).
- My letters (read and download).
- Sign the policy.
- Resign (later).

### 4.3 Data model additions (additive only: new tables or new nullable columns)

- **`StaffProfile`** (one per staff member):
  - Legal name, date of birth, designation, employment type (full-time, intern, fixed-term), probation end date, confirmed on, notice days.
  - UAN (PF number), ESI number.
  - PAN: encrypted, plus the last 4 digits for display.
  - Personal WhatsApp number: encrypted, plus the last 4, plus a WhatsApp consent flag.
  - Emergency contact name and number: encrypted.
  - Address: encrypted. Needed for letters and PF.
  - Who set it, and when.
  - **Never:** Aadhaar number or image, religion, caste, marital status or health (AGENTS §2.3 and §6).
  - Nominee or family details for PF forms: the lawyer must say whether HR may collect them; if not, they are entered on EPFO directly.
- **`StaffDocument`:** staff, kind (fixed list), private storage path under `staff-docs/<staffId>/`, file hash, type, size, uploaded by and when, status (waiting / verified / rejected), checked by and when, reason, `deleteAfter`, `deletedAt`.
- **`HrCandidate`:** name, encrypted phone + last 4, role applied for, source, stage, preferred Team Lead, proposed salary (paise), joining date, `staffId` once joined, `deleteAfter`.
- **`HrCandidateEvent`:** stage changes and interview notes (who, when, outcome). Notes must hold no personal data beyond the job.
- **`StaffChecklistItem`:** staff, list (onboarding / exit), key, status (open / done / not needed), done by and when, note.
- **`HrLetter`:** staff or candidate, kind, template version, hash of the rendered text (same idea as `LegalDocumentText`), issued by and when, accepted at (in-app tick), storage path of the PDF.
- **`StaffPolicyAcceptance`:** staff, policy key, version, accepted at, device.
- **`StaffSalary`:** add nullable `basicPaise`, `hraPaise`, `specialPaise`, flags `pfApplies`, `esiApplies`, `ptApplies`, `lwfApplies`, `proposedByStaffId`, `approvedByStaffId`, and status (proposed / approved). Existing rows keep working: no split means today's 50/20/30.
- **`StaffAsset`:** staff, kind (phone, SIM, ID card, bag), label, issued at, returned at, checked by.
- **`StaffExit`:** staff, resigned on, last working day, reason category, notice served or waived, assets all returned, access removed at, final pay due by (last day + 2 working days), final pay paid at (Finance), letters issued.
- **Settings** (CEO only, in `PricingPolicy` or a new `CompanyStatutory` table): Shops & Establishments number, PT registration number, ESI code, PF code, LWF number, TAN.
  - Statutory rates and ceilings are kept **as settings with an effective date**, never hard-coded. Examples: PF 12% up to ₹25,000; ESI 0.75% and 3.25% up to ₹21,000; PT slab; LWF ₹50/₹100. The CA confirms each one before it is switched on.

### 4.4 Onboarding flow (how it plugs into what exists)

1. **HR adds a candidate** and books the interview. The Team Lead or Manager interviews. HR records the result.
2. **HR marks the candidate "Selected"** with role, Team Lead, joining date and a proposed salary. **The CEO approves the salary** with one tap. The approval is audited, and amounts appear only in CEO and HR views.
3. **HR makes the offer letter** from the template and sends it:
   - Share on WhatsApp from HR's phone (a link only), or an approved WhatsApp template.
   - The candidate accepts: signs on paper, or (later) uses a one-time code link (reusing the public-page code pattern).
4. **On joining day, HR presses "Create login".** The server calls the existing `StaffService.createStaff` with the role, `teamLeadId`/`reportsToId` and `joinedOn`. Same rules as today:
   - The temporary password is shown once.
   - "Share on WhatsApp" for agents.
   - The account stays "Not signed in yet" until set-up is done.
   - HR is allowed to create only agent roles.
5. **First sign-in (existing):** live selfie → new password → the Team Lead approves the device → the Team Lead reveals the daily login code. HR does none of these.
6. **Things the system can't do by itself become checklist items:**
   - TeleCMI entry: CEO or developer until a settings screen exists (audit B3).
   - Bank account: Finance enters it on the existing screen, or HR enters it and Finance checks.
   - PF and ESI enrolment: done by HR or the CA on the EPFO and ESIC portals. HR records the UAN and ESI number.
   - Appointment letter signed. Policies signed. Documents verified.
7. **Policy sign-off at first sign-in:** a blocking "Read and accept" screen, like customer re-consent. Recorded in `StaffPolicyAcceptance`.

> **Be clear with yourself:** "automatically gets everything" is true for the **login, team, attendance, leave, salary sheet and payslips**. PF and ESI sign-up happens on government websites. The software can only remind HR and record the numbers.

### 4.5 Onboarding checklist (fixed list)
Offer accepted · CEO salary approval · login created · selfie and password done · device approved · TeleCMI set (call agents) · bank account set · PAN · ID proof · address proof · photo (auto) · emergency contact · previous employer letter (if any) · appointment letter signed · policies signed · PF enrolment (when PF applies) · ESI enrolment (if salary ≤ ₹21,000) · police check (if you choose it) · first-day training.

### 4.6 Document upload and storage
- **Where:** the same private document store as signed agreements and expense bills (`SupabaseAgreementDocumentStorage`, `AGREEMENT_STORAGE_MODE=supabase`), under `staff-docs/<staffId>/`.
- **Viewing:** files are never public, and opened only through short-lived signed links.
- **Types:** PDF, JPG, PNG, WEBP, HEIC; 10 MB max (same limits as bills).
- **Who sees:** HR and the CEO. Finance sees only the bank proof and PAN. Team Leads and Managers see none.
- **Audit:** every upload, view, download, check and deletion is logged with who, when and the document kind. **Never** the file contents or the numbers (AGENTS: no personal data in the audit log).
- **Retention (lawyer to confirm):**
  - ID, address and police check: deleted 6 months after the person leaves.
  - Letters, payslips and pay records: 8 years (existing money rule).
  - Registers: at least 5 years.
  - Rejected candidates: deleted 6 months after rejection.
  - A nightly job (existing retention job) does the deleting.
- **Backup gap:** uploaded files are not in database backups today (audit R9). Fix that before staff documents go in.

### 4.7 Salary structure setup
- HR proposes the monthly gross. The system suggests a split that keeps basic at 50% or more of total pay (CA confirms the split). HR sets which deductions apply.
- The CEO approves. It is saved as a new `StaffSalary` row; history is kept.
- Payroll reads the split and flags. Deductions are worked out in integer paise, with the rate settings in force for that month:
  - PF on wages up to the ceiling.
  - ESI only for staff with wages ≤ ₹21,000.
  - PT ₹200 (₹300 in February) for ₹25,000+.
  - LWF in its due month.
- Tests needed: the edge at exactly ₹21,000, ₹25,000 and the PF ceiling; February PT; a part-month joiner; loss of pay.

### 4.8 Payslips
- Already built (`payroll-self.controller.ts`, `payslipFromLine`). Additions:
  - Real PF, ESI, PT and LWF lines, plus employer contributions in a footnote.
  - UAN and ESI number printed.
  - Payslip issued when Finance marks the person paid. This already happens and meets "on or before payment".
- Message: "Your payslip is ready" by WhatsApp template once approved. Until then, the in-app bell, which exists.

### 4.9 Exit checklist
1. Resignation recorded (by HR, or the staff member in the app later). Last working day worked out from notice days.
2. Handover: the existing deactivate already moves their work to teammates (`deactivateStaff` + split hooks).
3. Assets returned: phone, SIM, ID card.
4. Access removed: the existing deactivate ends all sessions. HR asks the CEO to remove the TeleCMI entry and any Cloudflare Access email.
5. **Final pay due within 2 working days of the last day.** A countdown and a bell to Finance and the CEO. Finance pays through the existing payroll correction path, or a one-off final pay line (CA to confirm the method).
6. Experience and relieving letters issued from templates.
7. Documents put on the deletion timer.

### 4.10 Statutory exports for the CA (HR and CEO; Finance too)
- Monthly: PF return lines (UAN, gross, PF wages, shares), ESI lines (ESI number, days, wages, shares), PT list, LWF list, joiners and leavers.
- The exact file layouts (EPFO ECR, ESIC upload) must come from the CA before building. Without them, CSVs only.

### 4.11 Notifications (WhatsApp only)
- **Needs:** each staff member's own WhatsApp number (encrypted, with consent), plus **new Meta-approved utility templates**:
  - `staff_offer_ready`
  - `staff_joining_reminder`
  - `staff_document_missing`
  - `staff_payslip_ready`
  - `staff_exit_confirmed`
- **Until approved:** in-app bells (exist) plus "Share on WhatsApp" buttons that open HR's own WhatsApp with the text. No template is needed for that.
- **Never SMS. No email** (the system has none).

### 4.12 Audit and access (applies to every HR route)
- Every write is audited with actor, time, reason, and before and after **field names**. Amounts appear only where the viewer may see salaries.
- No personal data in audit text.
- Every reveal of an encrypted field (PAN, phone, address, bank) is a separate audited action, CEO or HR only, with a limit per hour like the full-number search rule.
- Each route has a role guard. `route-guard-coverage.spec.ts` already fails the build otherwise.

---

## 5. Phased plan

### 5a. Monday 14 Dec minimum (code freeze Thu 10 Dec 23:00)

**Recommendation: no HR code changes before Monday.** Everything needed for day one already exists. A rushed new role touches security in 80+ files.

Do these **without code**, this week:
1. **CEO creates all accounts** on C-Team with the joining date and Team Lead (exists). Shares temporary passwords on WhatsApp (exists).
2. **CEO enters each salary** (C-Team-Salaries) and **Finance enters each bank account** (exists).
3. **CEO enters holidays** for Dec–Mar (exists) once the lawyer confirms the list.
4. **Paper offer and appointment letters** for all ~11 joiners. Use a lawyer-checked template. Each one signs a copy.
5. **Joining form and documents** go into **one locked Google Drive folder** that only the CEO (later HR) can open. No Aadhaar copies.
6. **Get these going with the CA/lawyer now:** Shops & Establishments, PT registration, ESI registration (10+), LWF, POSH Internal Committee members and policy.
7. **Check every offered salary against the Karnataka minimum wage** before letters are signed.
8. TeleCMI IDs for the 5 call agents entered by the developer (audit B3), tested before Monday.

What to test (no new code): each new agent can do the first sign-in, get a device approved and get a login code. Their payslip page opens (empty).

### 5b. First month (to about 10 Jan 2027), in this order

| # | Work | Size | Why first |
|---|---|---|---|
| 1 | **Statutory deductions in payroll**: rate settings with effective dates; ESI, PT, LWF (PF switch ready for 20 staff); payslip lines; salary split columns on `StaffSalary` | M | December pay is prepared 1 Jan and paid by 7 Jan |
| 2 | **HR role**: `hr` in RBAC, money and phone masking, authenticator, CEO device approval; empty `/hr` portal; deny tests | M | Everything else hangs on it |
| 3 | **Employee master + documents**: `StaffProfile`, `StaffDocument`, private storage, audit, HR-People and HR-Person | M | Moves the Drive folder into the system |
| 4 | **Onboarding checklist + "Create login" from HR** (agent roles only, via existing `createStaff`) + CEO salary approval | M | The flow you asked for |
| 5 | **Letters**: offer, appointment, confirmation, experience, relieving templates; printable and PDF; in-app acceptance | M | Legal need (appointment letters) |
| 6 | **Exit checklist** with the 2-working-day final pay timer and asset list | S–M | First leavers will come |
| 7 | **Policy sign-off at sign-in** | S | Cheap; needed for POSH and code of conduct |
| 8 | **Statutory CSVs for the CA** (layouts from the CA) | M | Monthly filings |
| 9 | **Staff WhatsApp number + templates** (submit templates on day 1; Meta takes days) | S | Messages |
| 10 | **TeleCMI agent settings screen** (audit B3) | S–M | Removes the developer from every call agent hire |
| 11 | **Copy uploaded files to a second store nightly** (audit R9) | S–M | Before real staff documents go in |

What to test in month one:
- **Payroll:** amounts at ₹20,999 / ₹21,000 / ₹21,001 (ESI), ₹24,999 / ₹25,000 (PT and PF), February PT, a part-month joiner, loss of pay, net never below ₹0, a month already locked. Total paise match the CSV.
- **HR denial:** HR gets 403 on every customer, money, audit, login-code, device and salary-write route. HR cannot create CEO, Manager, Finance or HR accounts. HR sees phone last-4 only.
- **Onboarding:** HR "Create login" makes the same account a CEO would. The Team Lead still approves the device and reveals the code. The temporary password is shown once, not cached.
- **Documents:** upload, view by signed link, a Team Lead or Manager is refused, every view is audited, the deletion job removes only that person's files.
- **Exit:** deactivate ends sessions and hands over work (exists). The final-pay countdown bells Finance. Letters render.
- **Browser click-through** as CEO, HR, Finance, Team Lead and an agent (your usual testing rule).

### 5c. Later (after month one)
- Candidate pipeline (HR-Candidates) with interview scheduling: **M**. Until then, keep a sheet.
- Earned leave accrual, carry-forward and encashment, per lawyer: **M**.
- TDS on salary: declarations (Form 124), monthly TDS, Form 138 data, Form 130 yearly: **L**. Only once someone is taxable.
- Bonus and gratuity accrual and payment: **M**.
- Probation review form and yearly review: **S–M**.
- Training records and training mode for new agents: **S–M**.
- Staff grievance route, plus a restricted POSH case log seen only by the Internal Committee: **M**. POSH can stay on paper until then.
- Self-service: staff update address, upload documents, resign in the app: **M**.
- Offer acceptance by one-time code link: **S**.
- Ex-staff data retention job: **S**.

What to test later: tax maths against the CA's worked examples; that only the Internal Committee can open the POSH log (CEO too only if the lawyer allows); leave balance edge cases at the year end.

---

## 6. Compliance items for the CA and lawyer to confirm

### CA must confirm
1. ESI applies now (10+), our ESI code, and the monthly due date. Rates 0.75% / 3.25%, ceiling ₹21,000 ([Legal Service India](https://www.legalserviceindia.com/Legal-Articles/esi-wage-ceiling-social-security-code-2026/); [SCC Online](https://www.scconline.com/blog/?p=402264); [Taxmann on 10+](https://www.taxmann.com/post/blog/analysis-esi-under-code-on-social-security)).
2. PF from 20 employees ([PIB](https://www.pib.gov.in/FactsheetDetails.aspx?id=150473)), ceiling ₹25,000 from 17 Sep 2026 ([BDO](https://www.bdo.in/en-gb/insights/alerts-updates/alert-new-epf-ceiling-hiked)). Should we join voluntarily before 20? Contribution on full wages or capped?
3. Karnataka PT: ₹200 at ₹25,000+ ([Zoho](https://www.zoho.com/in/payroll/academy/payroll-laws/karnataka/professional-tax.html)). Is exactly ₹25,000 taxed? February ₹300 ([TeamLease](https://teamleaseregtech.com/updates/article/51970/karnataka-govt-issued-advisory-for-payment-of-profession-tax-for-the-m/)). The company's own PT amount.
4. LWF: ₹50 / ₹100 for 10+ ([KSK](https://ksandk.com/newsletter/karnataka-labour-welfare-fund-amendment-act-2025/); [KSK](https://ksandk.com/newsletter/karnataka-labour-welfare-fund-coverage/)). How often, and the due date.
5. TDS on salary under section 392, Forms 124/130/138 ([Zoho](https://www.zoho.com/in/payroll/academy/taxes-and-compliance/new-income-tax-act-2025.html)). Do we need a TAN now?
6. Salary split: is basic 50% / HRA 20% / special 30% fine under the 50% wage rule ([PIB](https://pib.gov.in/FactsheetDetails.aspx?Id=150481))?
7. Bonus: from what headcount, and the wage limit.
8. How to pay final settlement in our payroll (one-off line vs next sheet), within 2 working days.
9. File layouts for the PF return (ECR) and the ESI monthly upload.
10. Record keeping: 8 years for pay records (our rule) vs income-tax rules.

### Lawyer must confirm
1. Which Karnataka labour code rules are final today ([Lexplosion](https://lexplosion.in/government-of-karnataka-invites-comments-on-draft-code-on-wages-karnataka-rules-2026-by-08-03-2026/); [TeamLease](https://teamleaseregtech.com/updates/article/52250/draft-code-on-social-security-karnataka-rules-2026/); [Mondaq](https://www.mondaq.com/india/employee-benefits-compensation/1785848/the-four-labour-codes-and-their-rules-a-complete-guide-for-karnatakas-manufacturing-sector); [Business Today](https://www.businesstoday.in/jobs/story/one-year-of-labour-codes-implementation-some-progress-made-but-still-a-long-way-to-go-568765-2026-11-20)).
2. **Minimum wage for our roles:** the 22 May 2026 Karnataka notice (Zone 1 unskilled ₹25,714 in its table), whether it covers us, and its validity ([India Briefing](https://www.india-briefing.com/news/karnataka-minimum-wage-overhaul-2026-rates-zones-compliance-mandates-45289.html); [DLA Piper](https://knowledge.dlapiper.com/dlapiperknowledge/globalemploymentlatestdevelopments/2026/karnataka-introduces-major-minimum-wage-reforms-despite-ongoing-legal-uncertainty)).
3. Hours: 6 days × 09:30–18:30 against 9 h/day and 48 h/week ([India Briefing](https://www.india-briefing.com/news/karnataka-shops-commercial-establishments-act-compliance-45479.html/)).
4. Holidays: 5 or 10 per year ([L&S](https://employmentlaw.lkslaw.com/holidays/karnataka) vs [Simpliance](https://www.simpliance.in/nfh_detail/karnataka)).
5. Leave: earned leave 1 per 20 days, plus sick/casual. Is our 1+1 per month enough? Carry-forward and encashment.
6. Appointment letter template, and the offer, notice and probation clauses ([Mondaq](https://www.mondaq.com/india/employee-benefits-compensation/1785848/the-four-labour-codes-and-their-rules-a-complete-guide-for-karnatakas-manufacturing-sector)).
7. POSH: Internal Committee make-up, SHe-Box registration in Karnataka, policy and yearly report ([SS Rana](https://ssrana.in/posh-law/articles/mwcd-notification-on-she-box-portal/)).
8. Shops & Establishments registration and whether the 2026 amendment changed it ([India Briefing](https://www.india-briefing.com/news/karnataka-shops-commercial-establishments-act-compliance-45479.html/)).
9. Gratuity: from what headcount; fixed-term after 1 year ([PIB](https://www.pib.gov.in/FactsheetDetails.aspx?id=150473)).
10. Staff data under DPDP: notice text, what we may collect (PAN, address, nominee), retention periods, dates 13 Mar / 13 May 2027 ([Bar & Bench](https://www.barandbench.com/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025); [India Briefing](https://www.india-briefing.com/news/dpdp-removal-of-difficulties-order-2026-consent-data-audit-47274.html/)).
11. Aadhaar for staff: can PF/ESI KYC be done without us storing Aadhaar? Our rule: never store it.
12. Police verification of field agents: allowed with consent? Wording.
13. Maternity benefit duties (26 weeks; 80 days' work) ([PIB](https://www.pib.gov.in/FactsheetDetails.aspx?id=150473)).

---

## 7. Questions for the owner (12)

1. **Who does HR's job until the HR person joins: you?** Someone must own letters, documents and registrations from Monday.
2. **Which salaries may HR see:** all staff (Team Leads, Manager, Finance) or only agents? The CEO's own is always hidden. It decides what HR's screens show.
3. **Salary approval: you only (as today), with HR proposing?** It keeps money decisions with you.
4. **May HR create Team Lead accounts, or only agents?** Team Leads approve devices and reveal codes, so they are powerful accounts.
5. **Probation length and notice period?** For example 3 months' probation, then 15 days' / 30 days' notice. They go into every letter.
6. **What exactly are the call agent and field agent salaries?** We must check them against the Karnataka minimum wage and the ESI and PT limits before offers.
7. **Keep 6 days a week, 09:30–18:30?** The lawyer may say it exceeds the weekly limit.
8. **Leave: keep 1 casual + 1 emergency a month, and add earned leave if the law needs it?** It changes payroll and leave balances.
9. **Police verification for field agents: yes or no?** They walk into shops in Laboura's name.
10. **Will you give company phones or SIMs?** Then the exit checklist must track their return.
11. **May the company message staff on their personal WhatsApp?** We need their number and consent for payslip and joining messages.
12. **Who sits on the POSH Internal Committee?** The law needs it now at 10+ staff, normally with a senior woman as head and one outside member.

---

## 8. What I checked and did not check

**Checked:**
- AGENTS.md in full: roles, login, money, privacy and security rules.
- The prior audit `/home/claude/audit-company-gaps-2026-12-09.md` (HR and CA sections).
- `prisma/schema.prisma`: `Staff` (role text column at line 1089), `LeaveAccrual`, `LeaveRequest`, `AttendanceCorrection`, `Holiday`, `StaffSalary`, `StaffSalaryAccount`, `PayrollRun`, `PayrollLine`, `PayrollCorrection`, `MonthClose`, `StaffAwayPeriod`, `StaffCoachingNote`, `StaffRequest`, and the attendance and leave settings in `PricingPolicy`.
- `src/common/rbac/rbac.types.ts` (permission matrix), `src/common/auth/sign-in-roles.ts`, and a count of role guards (683 in 81 files).
- `src/modules/staff/staff.controller.ts` and `staff.service.ts` (create and deactivate rules, Manager limits).
- `src/modules/finance/payroll-rules.ts`, `payroll.service.ts` (payslips), `finance-b.controller.ts`, `finance-c.controller.ts`, `payroll-self.controller.ts`, `expense-bill.storage.ts`.
- `src/modules/attendance/` (file list, holiday and request routes).
- Web screen and sidebar lists (`web/src/portals/sidebars.ts`, `web/src/screens/ceo`).
- Searches for salary TDS, staff WhatsApp and staff retention (none found).
- Web sources for each rule, cited in sections 2 and 6.

**Not checked:**
- I did not run the app, the tests or a database.
- I did not read every attendance, leave or payroll function line by line, or the web HR-related screens' code.
- I could not open government sites directly for most figures. Most figures come from law firm, payroll vendor and news summaries of government notices. PIB factsheets were the official sources.
- **Not verified:**
  - ESI and PF due dates.
  - LWF period and due date.
  - Bonus and gratuity size thresholds.
  - The Shops Act 2026 amendment.
  - The Karnataka minimum wage for our exact job category.
  - The POSH committee make-up and penalty amount.
  - The IR Code standing-orders threshold.
- Sources disagree on Karnataka holidays (5 vs 10) and on which Karnataka code rules are final.
- I could not read the Laboura project docs (readiness and legal notes); they are not on disk here.
- No legal or tax opinion is given. Every rule is for the CA or lawyer to confirm.
