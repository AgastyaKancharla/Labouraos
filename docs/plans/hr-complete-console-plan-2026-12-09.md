# LABOURA — Complete HR console plan (research and design only)

Date: Wed 9 Dec 2026. Code read: `origin/main` at `c539b43`. Nothing was changed, pushed or deployed.
Written for the owner. Not legal or tax advice: every rule is for the CA or lawyer to confirm.

**How this fits with the earlier plan.** `hr-module-plan-2026-12-09.md` (same day) already covers: the HR role idea, payroll deductions (PF, ESI, PT, LWF, TDS), the salary split, letters, documents storage, onboarding and exit checklists, and the first CA/lawyer lists. **This plan does not repeat that.** It adds what a large BPO HR team runs that the first plan left out or kept thin:
- hiring as a pipeline with rounds and scorecards (like Concentrix),
- background checks,
- the full joining file per role,
- induction, classroom training, nesting and a certification test,
- probation reviews, performance reviews, improvement plans,
- grievance, POSH case log, the disciplinary process,
- exit interviews, rehire list (alumni), data deletion,
- HR numbers (attrition, absenteeism, time to hire),
- a screen-by-screen view of who sees what,
- a build order in small pieces.

> **Note for the owner:** I could not open the Laboura project docs from here (no Projects tool in this session). I read the local copy of the first HR plan, the company audit and AGENTS.md on disk. **This file has not been saved to the project.** Please upload it to `claude/hr/hr-complete-console-plan-2026-12-09.md` yourself, or ask the main session to do it.

---

## 0. Summary (read this first)

1. **Nothing in this plan is built before Monday 14 Dec.** The code freeze is Thu 10 Dec 23:00. For the first 3–4 weeks, HR runs on paper, a locked Drive folder and one Google Sheet (section 9a).
2. **The first deadline is 1 Jan 2027, when December pay is prepared.** Statutory deductions (from the first plan) come first. The CA must answer first.
3. **Two security fixes have to go in before any new role.** Today a new role would see **full phone numbers** and **money**. Both are confirmed in the code (section 6.1). These fixes are PR 1.
4. **Big-BPO HR in one line:** a job opening → candidates → rounds with scores → offer → background check → joining file → induction → classroom → nesting → certification → probation → confirmation → monthly scorecard → yearly review → exit → rehire list. Every step has an owner, a deadline and a record.
5. **What LABOURA should copy and what not.** Copy the stages, checklists, scorecards and records. Do **not** copy a long voice test, outside verification firms for every hire, or drug tests. They are too slow and costly at 11–25 staff.
6. **Aadhaar clash to fix with the lawyer.** PF now needs the employee's own Aadhaar face check on the UMANG app (since July 2026). Our rule is never to store Aadhaar. **Proposal:** the employee does Aadhaar steps on government apps. LABOURA records only the UAN and "KYC done: yes/no". No copy, no number.
7. **Minimum wage is still the biggest money risk.** On 21 Sep 2026 the Karnataka High Court refused to pause the May 2026 wage notice. Treat it as in force until the lawyer says otherwise.
8. **Size:** about 26 small PRs in 6 waves over about 8–10 weeks after go-live. Wave 1 (security + payroll deductions) must land before 1 Jan.

---

## 1. Research: how a large Indian BPO runs HR (Concentrix-style)

What I found, and what it means for LABOURA. Company-specific details come from candidate reviews and vendor blogs, not official policy. Treat them as typical practice, not fact.

### 1.1 Hiring (sourcing, screening, rounds)
- **Sources:** walk-ins, job sites, staffing agencies, and staff referrals. Candidates book a slot first.
- **Rounds at Concentrix Bengaluru (candidate reviews):** an HR round, a **Versant** spoken-English test on a computer, then a manager round. Another review says assessment → phone interview → aptitude test → final interview. The process can finish the same day ([Glassdoor, Concentrix Bengaluru voice process](https://static-pc.glassdoor.de/Interview/Concentrix-Voice-Process-Interview-Questions-EI_IE31549.0,10_KO11,24_IP4.htm); other reviews: [1](https://www.glassdoor.co.in/Interview/Concentrix-Interview-E31549-RVW51945758.htm), [2](https://www.glassdoor.com/Interview/Concentrix-Interview-E31549-RVW42092050.htm)). **Not verified** as official.
- **For LABOURA:**
  - Call agent: HR phone screen (5 min) → a short **voice and language check**: Kannada/Hindi/English, as the owner decides → a **mock call** with a Team Lead → Manager or CEO OK.
  - Field agent: HR screen → two-wheeler, licence and area check → a field role-play with a Team Lead → Manager or CEO OK.
  - Team Lead, Manager, Finance: HR screen → Manager round → **CEO round** (always).
  - Each round gets a score out of 5 on fixed points, plus "Go / No go" and a reason. That is how big BPOs make hiring fair and checkable.

### 1.2 Offer and pre-joining
- An offer letter, then documents shared **about a week before joining**. Originals are checked on day 1. The appointment letter is given on or before day 1 ([SalaryBox 2026 onboarding guide](https://salarybox.in/employee-onboarding-process-in-india-2026-complete-checklist-compliance-documents-best-practices/)).
- PF Form 11 and Form 2, ESI declaration and UAN linking are done **in the first week** (same source).

### 1.3 Background verification (BGV)
- Big BPOs use outside firms to check past jobs, education, address, court records and database records ([KPMG](https://kpmg.com/in/en/services/advisory/consulting/risk-and-integrity-advisory/forensic-managed-services/employee-background-checks-and-verification-services.html); [Deloitte](https://www.deloitte.com/content/dam/Deloitte/in/Documents/finance/in-fa-DashVerify-Employee-Background-Verification-Services-noexp.pdf)).
- **Data law (DPDP):** BGV is allowed, but it is not unlimited.
  - It needs a clear notice: what is checked, why, and by whom.
  - An outside firm needs a written contract.
  - Collect only what the role needs.
  - Do not keep reports forever, especially for people not hired.
  - Criminal-record questions must be specific, and the decision must be fair ([King Stubb & Kasiva](https://ksandk.com/data-protection-and-data-privacy/employee-background-verification-dpdp-act/)).
- **Karnataka police verification:**
  - Applied for and paid on **Seva Sindhu**; the certificate is digitally signed.
  - Police must finish within **21 days** under the Sakala scheme ([Deccan Herald](https://www.deccanherald.com/india/karnataka/bengaluru/background-verification-in-karnataka-goes-digital-1202957.html)).
  - Which form a private company or employee uses: **not verified**.
- **For LABOURA (proposal):**
  - **Everyone:** an in-house check. Call the last employer (with consent), check the education copy if the role needs it, check PAN.
  - **Field agents** (they enter shops in Laboura's name): add police verification with written consent, if the owner agrees.
  - **Finance** (handles money): add police verification, and a reference from a past employer.
  - No outside BGV firm for now.

### 1.4 Induction, training, nesting
- **TTEC India, first 30 days:**
  - Week 1: induction and logins.
  - Weeks 2–3: classroom practice, with mock calls in a practice system.
  - Week 4: **nesting**, which means live calls with a mentor or floorwalker next to you.
  - Then the main floor. Paid from day one ([TTEC India](https://www.ttecjobs.com/en/your-first-30-days-at-ttec-india-building-career-growth-from-day-one)).
- **For LABOURA (shorter, fewer staff):**
  - **Day 1:** induction (company, rules, POSH, data privacy, the call-recording notice, code of conduct, sign-in set-up).
  - **Days 2–4:** classroom. AGENTS §6 rules in plain words (₹499, 30 days, hits, 15%, refunds), the console or Laboura Field, and mock calls or visits.
  - **Days 5–10:** nesting. Real calls or visits with the Team Lead listening (call agents use the existing "Training" status).
  - **Then a certification check:** a short quiz plus 3 calls scored on the Quality form already built (#324). Pass = the person goes "Active" on their own.
- The system already has a **Training** attendance status and a **Quality** audit form. Training records and the certification step are new.

### 1.5 Probation and confirmation
- The model standing orders for services (from the new Industrial Relations Code) use **6 months' probation, which can be extended by 3** ([Mondaq on Model Standing Orders 2026](https://www.mondaq.com/india/employee-rights-labour-relations/1805458/how-does-the-model-standing-orders-2026-under-section-29-of-the-industrial-relations-code-2020-reshape-workplace-governance-in-the-services-sector)).
- Those orders bind only establishments with **300+ workers** (same source; [Bhatt & Joshi](https://bhattandjoshiassociates.com/standing-orders-under-industrial-relations-code-2020-applicability-threshold-raised-to-300-workers/)). **LABOURA is not bound**, but it can use them as a fair model.
- **For LABOURA:** probation length is the owner's choice (Q-O5 in the first plan). The system reminds the Team Lead 14 days before it ends. The review form gets filled in, and HR issues a confirmation letter or an extension.

### 1.6 Performance, appraisal, improvement plans
- Typical BPO: a monthly scorecard (targets, quality score, attendance) and a yearly appraisal with the salary review. A **PIP** (performance improvement plan) runs 30–60 days with weekly check-ins before any exit for poor performance.
- **For LABOURA:**
  - Monthly scorecard = targets (built) + quality average (built) + attendance and lateness (built). Only the **view** is new.
  - The yearly review and PIP records are new.
  - No commission, ever (AGENTS §6: "Everyone is salaried").

### 1.7 Discipline and grievance
- The services standing orders list misconduct, including IT and data breaches, confidentiality breaches, false claims and sexual harassment. They also set out suspension, subsistence pay, a time-bound inquiry, a hearing and an appeal (same Mondaq source).
- **For LABOURA:** a written process, even below 300 staff:
  - verbal note (exists, `StaffCoachingNote` kind `note`),
  - written warning (exists, `written_warning` via `StaffRequest`),
  - **show-cause notice** (new),
  - reply within a set number of days,
  - hearing or inquiry by someone not involved,
  - decision,
  - appeal to the CEO.
  - Every step dated and recorded.
- Grievance and POSH: see the first plan. This plan adds the case screens (section 4).

### 1.8 Exit, letters, alumni
- **Final pay within 2 working days** of the exit ([PIB, Code on Wages](https://pib.gov.in/FactsheetDetails.aspx?Id=150481); first plan).
- **Service (experience) certificate within 10 days** of leaving, under the services standing orders (Mondaq). LABOURA is not bound, but this is a good target.
- **Gratuity:**
  - 15 days' wages per completed year (more than 6 months counts as a year).
  - After 5 years of service, or **after 1 year** for fixed-term staff.
  - Paid **within 30 days** of becoming due ([Fisher Phillips](https://www.fisherphillips.com/en/insights/insights/indias-new-labor-codes-expand-gratuity-payment-rules)).
  - Which company size it starts from: **not verified** (lawyer).
- **Alumni:** big BPOs keep a "rehire: yes / no / with approval" mark on every leaver. Proposal: LABOURA keeps only the name, staff code, role, dates and the rehire mark. Everything else follows the deletion rules (section 5.6).

### 1.9 PF, ESI and Aadhaar: what changed in 2026
- **UAN:** since July 2026, getting or activating a UAN happens only in the **UMANG app**, with **Aadhaar face authentication**. The EPFO member portal no longer does it ([Business Standard, 6 Jul 2026](https://www.business-standard.com/finance/personal-finance/epfo-ends-uan-activation-on-member-portal-here-s-how-to-do-it-now-126070600319_1.html); [Business Today, Sep 2026](https://www.businesstoday.in/personal-finance/story/epfo-uan-services-go-mobile-generate-activate-and-authenticate-your-account-on-umang-553528-2026-09-07)).
- **ESI:** register each employee **within 10 days of appointment**, or the registration date becomes the appointment date ([greytHR on the ESIC circular](https://www.greythr.com/blog/esic-registration-employee-within-10-days-date-appointment-employer/)). Which documents ESIC needs (Aadhaar, family details): **not verified**.
- **Meaning:** the employee must do the Aadhaar step on their own phone. HR helps them, but never keeps the number or a copy (AGENTS §2.3). The joining checklist gets the items "UAN active (employee did it)" and "ESI registered within 10 days" (a red timer).

### 1.10 Call recording and staff monitoring
- Recording staff calls can fall under the DPDP "employment" lawful use (section 7(i)), but it must match a real purpose. A clear written policy is needed: what is recorded, why, who can listen, and how long recordings are kept. Notice duties start 13 May 2027 ([Chambers](https://chambers.com/articles/can-employers-monitor-employee-devices-emails-and-communications-under-india-s-dpdp-act)).
- The app already tells callers "This call is recorded for quality and service" (`web/src/phone/i18n.ts`). **Missing:** a staff-side **call recording and monitoring policy**, signed at joining.

### 1.11 HR numbers big BPOs watch
- **Attrition % (monthly)** = leavers in the month ÷ average headcount × 100. Annual is the same over the year ([Keka](https://www.keka.com/glossary/attrition-rate)). Also split voluntary (resigned) vs involuntary (let go).
- Others:
  - **early attrition** (left within 90 days),
  - **absenteeism %** = days absent ÷ working days scheduled,
  - **lateness count**,
  - **time to hire** = days from opening to offer accepted,
  - **offer drop rate** = accepted but did not join,
  - **training pass rate**,
  - **probation confirmation rate**.

### 1.12 Minimum wage: latest
- On **21 Sep 2026** the Karnataka High Court **refused interim protection** to employers challenging the 22 May 2026 notice. The case continues ([LiveLaw](https://www.livelaw.in/high-court/karnataka-high-court/karnataka-high-court-minimum-wage-notification-challenge-interim-protection-employers-551044)).
- On 18 Sep it had stayed the government circulars that paused the new wages (same source; [Bar & Bench](https://www.barandbench.com/news/litigation/karnataka-hc-stays-circulars-deferring-revised-minimum-wages-for-outsourced-contract-workers)).
- **Meaning:** treat the new rates as in force. The lawyer must say which category our call and field agents fall in.

---

## 2. The lifecycle, stage by stage (who, what, the system's part)

Legend: **Exists** = built today. **New** = this plan. **Paper** = outside the system for now.

| # | Stage | Who does it | What happens | System part |
|---|---|---|---|---|
| 1 | Job opening (requisition) | Manager or TL asks; CEO approves | Role, team, number, salary range, start date | New: HR-Openings |
| 2 | Sourcing | HR | Walk-ins, job sites, staff referrals, agencies | New: candidate source field. Staff referral bonus needs an owner decision (Q-N3) |
| 3 | Screening | HR | 5-minute phone screen: location, language, salary expectation, shift, two-wheeler (field) | New: candidate stage "screened" + short form |
| 4 | Assessment | HR + TL | Voice/language check (call), area knowledge (field), simple numbers test (Finance) | New: round with score |
| 5 | Interview rounds | TL → Manager → CEO (senior roles) | Fixed scorecard per round, Go/No go + reason | New: rounds and scorecards |
| 6 | Selection + salary | HR proposes; **CEO approves salary** | Role, Team Lead, joining date, salary | New (first plan 4.4) |
| 7 | Offer | HR | Offer letter; candidate accepts | New: letters (first plan) |
| 8 | Pre-joining | HR + candidate | Document list sent; consent for checks; BGV starts | New: BGV checks |
| 9 | Joining day | HR | Originals seen; appointment letter, NDA, policies signed; **Create login** | Exists: account set-up. New: joining file + checklist |
| 10 | Statutory enrolment | HR or CA | ESI within 10 days; UAN (employee on UMANG); PT list; LWF list | New: checklist timers; numbers recorded |
| 11 | Induction (day 1) | HR | Company, rules, POSH, privacy, recording policy, safety (field) | New: training record |
| 12 | Classroom (days 2–4) | TL / trainer | AGENTS §6 rules, the console, mock calls | Exists: "Training" status. New: modules + quiz |
| 13 | Nesting (days 5–10) | TL | Live work with the TL listening or riding along | Exists: calls, Quality form |
| 14 | Certification | TL + Manager | Quiz + 3 scored calls (call) / 2 visits (field) | New: certification record |
| 15 | Probation | TL | Monthly check-in; review 14 days before the end | New: probation review |
| 16 | Confirmation | HR + CEO | Confirmation letter or extension | New: letter |
| 17 | Daily work | Everyone | Sign-in starts the day, statuses, leave, corrections, holidays | **Exists** |
| 18 | Payroll | Finance prepares; CEO approves | Salary sheet from attendance, payslips | **Exists**; deductions New (first plan) |
| 19 | Performance | TL / Manager | Monthly scorecard; yearly review; PIP if needed | Targets, Quality, coaching notes **Exist**; review/PIP New |
| 20 | Recognition | TL / CEO | Non-cash: certificates, "agent of the month" | Optional, later |
| 21 | Grievance | HR (CEO if about HR) | Staff complaint with an owner and due date | New |
| 22 | POSH | Internal Committee | Restricted case log | New, later; paper first |
| 23 | Discipline | TL → HR → CEO | Note → warning → show cause → inquiry → decision → appeal | Note and warning **Exist**; rest New |
| 24 | Transfers / role change | HR + CEO | New team or role; letter | Exists: reporting line. New: letter |
| 25 | Resignation | Staff → HR | Notice dates worked out | New |
| 26 | Clearance | HR, TL, Finance | Assets, handover, access off | Deactivate + handover **Exist**; checklist New |
| 27 | Final pay (F&F) | Finance; CEO approves | Within 2 working days; leave encashment; recoveries | New timer (first plan) |
| 28 | Letters | HR | Relieving + experience (target 10 days) | New |
| 29 | Exit interview | HR | Fixed reasons + free text (no personal data) | New |
| 30 | Alumni | HR | Rehire mark; data deleted on schedule | New |
| 31 | HR numbers | HR, CEO | Attrition, absenteeism, time to hire | New (built from existing data) |

---

## 3. The joining file: every document and form, per role

Key: **R** = required. **C** = only if it applies. **—** = not needed. **Sys** = the system already captures it.
"Store?" says where it lives.

### 3.1 Identity, address, tax, bank

| Item | Call | Field | TL | Mgr | Fin | Store? / notes |
|---|---|---|---|---|---|---|
| Live photo (selfie) | Sys | Sys | Sys | Sys | Sys | Exists, first sign-in |
| Passport photo (ID card, ESI) | R | R | R | R | R | Staff doc |
| PAN card copy | R | R | R | R | R | Staff doc; number encrypted, last 4 shown |
| ID proof other than Aadhaar (voter ID, DL, passport) | R | R | R | R | R | Staff doc |
| **Aadhaar** | — | — | — | — | — | **Never stored** (AGENTS §2.3). Employee uses it directly on UMANG/ESIC. Lawyer Q-L1 |
| Address proof (current + permanent) | R | R | R | R | R | Staff doc; address encrypted |
| Driving licence (two-wheeler) | — | R | C | — | — | Staff doc; expiry date tracked |
| Vehicle RC + insurance (own bike) | — | C | — | — | — | Only if the owner pays fuel or allowance (Q-N6) |
| Bank proof (cancelled cheque or passbook page) | R | R | R | R | R | Exists: `StaffSalaryAccount` (Finance). Proof as a doc |
| Emergency contact (name, relation, number) | R | R | R | R | R | Encrypted in `StaffProfile` |
| Date of birth proof (18+) | R | R | R | R | R | The PAN or ID usually shows it; store DOB only |

### 3.2 Education and past jobs

| Item | Call | Field | TL | Mgr | Fin | Notes |
|---|---|---|---|---|---|---|
| Highest education certificate | C | C | R | R | R | The owner sets the minimum per role (Q-N1) |
| Past employer relieving letter | C | C | R | R | R | If any past job |
| Last 3 payslips | — | — | C | C | C | Only for salary talks; delete after offer |
| Experience letter | C | C | R | R | R | |
| Reference (name + number of a past manager) | — | C | R | R | R | Called with consent; note only "OK / not OK" |

### 3.3 Statutory forms (PF, ESI, tax)

| Item | Applies when | Notes |
|---|---|---|
| **EPF Form 11** (declaration: past PF, UAN) | From PF registration (20 staff, or earlier if joined voluntarily) | Has an Aadhaar box. Proposal: the employee fills it on the EPFO side, or we keep a copy with Aadhaar masked. **Lawyer Q-L1** |
| **EPF Form 2** (PF and pension nominee) | Same | Has family details. Proposal: done on the EPFO portal by the employee (e-nomination); we record only "done" |
| **UAN** active and KYC seeded | Same | The employee does the face check on UMANG. We store the UAN and "KYC done" |
| **ESI declaration / registration** | ESI applies (10+ staff, pay ≤ ₹21,000) | **Within 10 days** of joining. ESI number recorded. Family details stay on ESIC |
| **Gratuity nomination (Form F under the old rules)** | When gratuity applies | Lawyer: is it still needed under the Social Security Code, and which form? (Q-L4) |
| Tax regime choice + investment proofs (old Form 12BB; new Act form number to confirm) | When anyone is near taxable pay | CA Q-C3. Probably not needed for agents |
| PT and LWF | Automatic from salary | No form from the employee |

### 3.4 Agreements and policies (signed at joining)

| Document | Call | Field | TL | Mgr | Fin | Notes |
|---|---|---|---|---|---|---|
| Offer letter (accepted) | R | R | R | R | R | Template; first plan |
| **Appointment letter** | R | R | R | R | R | Required by law for every worker (first plan) |
| NDA / confidentiality (customer data) | R | R | R | R | R | Our staff see job seeker and business data |
| Code of conduct + discipline policy | R | R | R | R | R | Includes the misconduct list (1.7) |
| **Data privacy and staff data notice** (DPDP) | R | R | R | R | R | What we keep about the employee, why, for how long |
| **Call recording and monitoring policy** | R | C | R | R | — | Calls are recorded; location at field sign-in (field) |
| IT and device use policy (login codes, no sharing, approved devices) | R | R | R | R | R | Mirrors AGENTS §7 Login |
| POSH policy acknowledgement | R | R | R | R | R | Names the Internal Committee |
| Leave, attendance and holiday policy | R | R | R | R | R | |
| Asset form (phone, SIM, ID card, bag) | C | C | C | C | C | If the company gives one (Q-O10 in the first plan) |
| Field safety and conduct in shops | — | R | C | — | — | Never take cash; ID card on; how to report trouble |
| Money handling / conflict of interest | — | — | — | C | R | Finance releases money (AGENTS §6) |
| Police verification certificate + consent | — | C | C | — | C | If the owner says yes (Q-N2). Seva Sindhu |
| BGV consent and notice | R | R | R | R | R | Even for the in-house check |
| Medical certificate | — | — | — | — | — | **Not collected.** AGENTS never collects health conditions. Optional "fit to work" self-declaration only, if the lawyer agrees (Q-L6) |

### 3.5 Never collect
Aadhaar number or image, religion, caste, marital status, health conditions, family income, blood group (unless ESI needs it on its own site), social media passwords, a personal bank PIN or OTP.

---

## 4. The HR console: screens and who sees what

### 4.1 Roles
- **`hr`** (HR executive): one person. Signs in with an authenticator. The device is approved by the CEO. This is the first plan's 4.1, unchanged.
- **POSH Internal Committee:** not a role. A per-person flag `poshCommittee` set by the CEO, checked on the server. It opens **only** the POSH case log.
- **Trainer:** not a role now. Team Leads do training.
- **Naming note:** `hr` is already used as a **business contact** role in the customer app (`CUSTOMER_BUSINESS_ROLES`, `BUSINESS_CONTACT_ROLES`). Customer sign-in is a separate realm, so there is no security clash. It is a source of confusion in code and tests. The developer should search with care. Renaming is optional.

### 4.2 Screens (office web `/hr`, about 20)

| Code | Screen | What it does |
|---|---|---|
| HR-Home | Today | Counts: joiners, missing docs, ESI 10-day timers, probation due, exits, final pay due, open grievances, statutory dates |
| HR-Openings | Job openings | Requests from Manager/TL, CEO approval, filled/open |
| HR-Candidates | Pipeline | Stages new → screened → assessed → interviews → selected → offer → accepted → joined / rejected / withdrew / no-show |
| HR-Candidate | One candidate | Details (phone last 4), rounds + scorecards, BGV, offer |
| HR-Interviews | Calendar | Rounds booked today/this week, interviewer, result pending |
| HR-Onboarding | Joiners | Checklist per joiner (first plan 4.5 + this plan's items) |
| HR-People | Directory | Filter by role, team, status, probation, intern |
| HR-Person | One person | Tabs: Details · Documents · Letters · Statutory · Salary (view) · Attendance & leave (view) · Training · Reviews · Discipline (HR only) · Assets · History |
| HR-Documents | Document queue | Missing, waiting for check, expiring (DL), due for deletion |
| HR-BGV | Checks | Per person: reference, education, police (if used); status and due date |
| HR-Training | Training | Modules, who attended, quiz scores, certification status |
| HR-Probation | Probation | Ending in 30/14 days; review forms; confirm or extend |
| HR-Reviews | Performance | Monthly scorecards (targets + quality + attendance), yearly reviews, PIPs |
| HR-Discipline | Cases | Show cause, reply due, hearing, decision, appeal |
| HR-Grievances | Staff complaints | Owner, due date, status; never routed to the person complained about |
| HR-Letters | Templates + issued | Offer, appointment, confirmation, extension, transfer, warning, show cause, relieving, experience |
| HR-Policies | Policies | Versions; who signed which version |
| HR-Exits | Exits | Resignation → notice → clearance → F&F timer → letters → exit interview → rehire mark |
| HR-Statutory | For the CA | PF/ESI/PT/LWF lists, joiners and leavers (layouts from the CA) |
| HR-Reports | HR numbers | Attrition, early attrition, absenteeism, lateness, time to hire, offer drop, training pass, confirmation rate |
| HR-Holidays | Holidays | The existing holiday list (HR edits, CEO told) |
| POSH-Cases | POSH log | **Only the Internal Committee** (CEO only if the lawyer allows) |

**Staff self-service (console "Me" + Laboura Field "Me" tab, which exists):**
- My documents (what is missing; upload).
- My letters.
- Sign policy.
- My training.
- My reviews (read).
- Raise a grievance.
- Resign.
- Exists already: My attendance, leave, payslips, targets.

### 4.3 Who sees what (enforced on the server, AGENTS §2.2)

Key: ✔ full · V view only · O own team/tree · S self only · ✖ refused (403) · L last 4 digits only

| Data / screen | CEO | HR | Finance | Manager | Team Lead | Agent |
|---|---|---|---|---|---|---|
| Candidates + rounds | ✔ | ✔ | ✖ | O (rounds they sit in) | O (rounds they sit in) | ✖ |
| Candidate / staff phone | full (audited) | L | ✖ | L | L | ✖ |
| Staff master record | ✔ | ✔ (not the CEO's) | name, code, bank only | O (no PAN, address, DOB) | O (name, role, joining date) | S |
| PAN, address, emergency contact | ✔ reveal audited | ✔ reveal audited | PAN reveal (TDS) | ✖ | ✖ | S |
| Documents (files) | ✔ | ✔ | bank proof + PAN only | ✖ | ✖ | S (own) |
| BGV results | ✔ | ✔ | ✖ | ✖ (only "cleared: yes/no") | ✖ | ✖ |
| Salary amounts | ✔ (only writer) | V + propose (owner Q-O2 first plan) | ✔ | **✖ never** (AGENTS §7) | ✖ | S (payslip) |
| Payroll prepare / approve / pay | approve | ✖ | prepare, pay | ✖ | ✖ | ✖ |
| Attendance, leave | ✔ | V (all but CEO) | V (for payroll) | O | O | S |
| Training + certification | ✔ | ✔ | ✖ | O | O (records, scores) | S |
| Monthly scorecard | ✔ | V | ✖ | O | O | S |
| Yearly review, PIP | ✔ | ✔ | ✖ | O (writes for directs) | O (writes for agents) | S (after shared) |
| Discipline cases | ✔ | ✔ | ✖ | O (raises; sees own tree) | raises; sees own cases | S (own, after issue) |
| Grievances | ✔ (except about the CEO: lawyer) | ✔ (except about HR → CEO only) | ✖ | ✖ | ✖ | S (own) |
| POSH cases | lawyer to say | ✖ | ✖ | ✖ | ✖ | S (own complaint status) |
| Exits + F&F | ✔ | ✔ (no amounts unless Q-O2) | F&F amounts, pay | O (status only) | O (status only) | S |
| HR reports | ✔ | ✔ | ✖ | O (counts, no money) | O (own team counts) | ✖ |
| Statutory CSVs | ✔ | ✔ | ✔ | ✖ | ✖ | ✖ |
| Job seekers, businesses, payments, pricing | (as today) | **✖** | (as today) | (as today) | (as today) | (as today) |
| Login codes, device approval, password reset | (as today) | **✖** (can only ask) | (as today) | (as today) | (as today) | — |
| General audit log | ✔ | HR rows only | (as today) | (as today) | (as today) | ✖ |

Rules that carry over from AGENTS.md:
- Only the CEO sees full phone numbers, and each view is audited (§7).
- Managers see no rupee figure anywhere (§7).
- Nobody below Manager downloads lists (§7). HR is above Manager for staff data only.
- No personal data in audit rows (§6).
- Edit routes write an allowlist only (AC-1). The Prisma write check applies (M4).

---

## 5. What exists vs what is new

### 5.1 Already built (reuse, do not rebuild)
- Account creation, temporary password, selfie, password, authenticator, device approval, login codes, reset (`src/modules/staff/`, `login-code/`, `staff-device*`).
- Reporting line and teams (`reporting-scope.service.ts`, `Staff.teamLeadId/reportsToId/teamName`). Intern flag (`Staff.isIntern`). Joining date (`Staff.joinedOn`).
- Attendance: the day starts at sign-in, statuses including **Training**, corrections, away periods (`src/modules/attendance/`, `StaffAwayPeriod`).
- Leave (casual + emergency), holidays (`LeaveAccrual`, `LeaveRequest`, `Holiday`).
- Salary history, salary account, payroll run, payslips, corrections, month lock (`StaffSalary`, `StaffSalaryAccount`, `PayrollRun/Line/Correction`, `MonthClose`).
- Targets (Phase 6.7). **Quality audit form v2** (`CallQualityScore`, #324). Coaching notes and written warnings (`StaffCoachingNote`, `StaffRequest` kind `written_warning`).
- Deactivate with handover and sessions ended (`staff.service.ts` `deactivateStaff`).
- Private file storage pattern (`expense-bill.storage.ts`, agreement storage). Retention job (`retention.service.ts`). Laboura Field "Me" tab (attendance, leave, payslips, targets).

### 5.2 New in the first plan (unchanged here)
HR role, `StaffProfile`, `StaffDocument`, onboarding/exit checklist, letters, policy sign-off, statutory deductions and rate settings, statutory CSVs, `StaffAsset`, `StaffExit`, staff WhatsApp number + templates.

### 5.3 New in this plan
Openings, candidate pipeline with rounds and scorecards, BGV checks, training and certification, probation reviews, monthly scorecard view, yearly review, PIP, discipline cases, grievances, POSH case log, exit interview, rehire mark, HR reports, the per-role document matrix as fixed lists, and retention rules for every HR record.

### 5.4 Data model additions (additive only: new tables, new nullable columns; no renames, no drops)
All money in integer paise. All times UTC. Phone, PAN, address and emergency numbers are AES-GCM encrypted with a last-4 copy (same pattern as `callRoutingPhone`).

| Table | Main fields | Notes |
|---|---|---|
| `HrOpening` | role, teamLeadId?, count, salaryMinPaise, salaryMaxPaise, neededBy, requestedBy, approvedBy, status (requested/approved/filled/closed) | Salary range shown to CEO and HR only |
| `HrCandidate` | (first plan) + openingId?, source (walk_in/job_site/referral/agency/other), referredByStaffId?, consentAt, consentVersion | `deleteAfter` 6 months after reject (lawyer) |
| `HrInterviewRound` | candidateId, kind (screen/voice/mock_call/field_roleplay/manager/ceo), interviewerStaffId, scheduledAt, result (go/no_go/hold), scores Json (keyed by question), reasonCategory, note | Note holds no personal data beyond the job |
| `HrScorecardForm` | key, version, role, questions Json | Same "keyed by question key" idea as the Quality form |
| `HrBgvCheck` | staffId or candidateId, kind (reference/education/past_employer/police/pan), status (pending/clear/concern/not_done), checkedBy, checkedAt, dueBy, outcomeNote (no details of any offence) | The report file is a `StaffDocument` with a short deletion date |
| `StaffProfile` | (first plan) + uan, uanKycDone, esiNumber, esiRegisteredAt, dlExpiry, bloodGroup **not added** | |
| `StaffDocument` | (first plan) + kind from the fixed list in section 3 | |
| `StaffChecklistItem` | (first plan) + dueAt (ESI 10-day timer), roleRule | Items come from a per-role list in code (section 3) |
| `HrTrainingModule` | key, title, role, version, passMark | |
| `StaffTrainingRecord` | staffId, moduleKey, version, attendedAt, trainerStaffId, quizScore, passed | |
| `StaffCertification` | staffId, role, quizScore, scoredCallIds String[], decidedBy, decidedAt, result (pass/retry/fail) | Reads existing `CallQualityScore` rows |
| `StaffProbation` | staffId, startsOn, endsOn, extendedTo?, status (running/confirmed/extended/ended), reviewForm Json, reviewerStaffId, decidedAt | |
| `StaffReview` | staffId, kind (yearly/probation/adhoc), period, ratings Json, strengths, improve, reviewerStaffId, sharedAt, acknowledgedAt | No salary amount here (Manager writes reviews and sees no money) |
| `StaffPip` | staffId, startsOn, endsOn, goals Json, checkIns Json, ownerStaffId, outcome (passed/extended/exit) | |
| `StaffDisciplinaryCase` | staffId, category (fixed list), raisedBy, showCauseIssuedAt, replyDueAt, replyAt, hearingAt, decidedBy, decision (no_action/warning/final_warning/suspension/termination), appealAt, appealDecision, closedAt | Text kept short; no personal data beyond the job |
| `StaffGrievance` | raisedByStaffId, aboutStaffId?, category, ownerStaffId, dueAt, status, outcome, closedAt | Routing never goes to `aboutStaffId` or their line |
| `PoshCase` | complainantStaffId, respondentStaffId, receivedAt, inquiryDueAt, status, outcome | Separate route group; IC flag only; lawyer sets the time limits |
| `StaffExit` | (first plan) + exitInterview Json, reasonCategory, rehire (yes/no/ask_ceo), serviceCertDueAt | |
| `CompanyStatutory`, `StatutoryRate` | (first plan) | Effective-dated settings |
| `Staff` | add nullable `poshCommittee Boolean @default(false)` | Only new column on `Staff` |

### 5.5 Statutory timers the system should show (red when late)
- ESI registration: 10 days from joining.
- Salary paid by the 7th. Final pay: 2 working days from the last day.
- Service certificate: 10 days (target).
- Gratuity: 30 days from due.
- PT by the 20th. PF/ESI monthly due (CA to confirm the dates).
- Probation end minus 14 days. DL expiry minus 30 days.

### 5.6 Keeping HR data (lawyer to confirm, Q-L7)

| Record | Kept | Then |
|---|---|---|
| Rejected candidate (record, scores, documents) | 6 months after the decision | deleted |
| BGV report files | until the check is decided + 30 days; for staff, until exit + 6 months | deleted; "clear/concern" kept |
| ID, address, police certificate files | exit + 6 months | deleted |
| Letters, payslips, pay and statutory records | 8 years (AGENTS money rule) | deleted |
| Registers (wages, attendance) | at least 5 years | deleted |
| Reviews, PIPs, discipline, grievances | exit + 3 years (proposal) | deleted |
| POSH case files | lawyer to set | — |
| Alumni line (name, code, role, dates, rehire mark) | 8 years | deleted |

A nightly job (copy `src/jobs/win-back.job.ts`, AGENTS §9a) deletes files under `staff-docs/<staffId>/` only, one person at a time, audited by kind.

---

## 6. Build order (small PRs a Sonnet session can finish), with the freeze line

### 6.1 Must-fix before any new role (confirmed in code today)
- `src/common/rbac/pii-masking.interceptor.ts`: a role that is not finance and not in `AGENT_PHONE_ROLES` falls to the last branch. There, **phones go out unmasked**.
- `src/common/rbac/money-visibility.ts:38`: `MONEY_BLIND_ROLES` holds only `manager`, and `seesMoney` returns true for any other role.
- **Both must become default-deny** (mask unless CEO; strip money unless CEO or Finance), with a test that loops over every role. The Quality plan found the same thing; do it **once** and share it.

### 6.2 Before Mon 14 Dec: no code (freeze Thu 10 Dec 23:00)
See section 9a for the paper version.

### 6.3 Waves after go-live

| PR | Wave | What | Size | Waits for |
|---|---|---|---|---|
| 1 | 1 (wk of 15 Dec) | Default-deny phone masking + money stripping, with an all-roles test | S | — |
| 2 | 1 | `StatutoryRate` + `CompanyStatutory` settings (CEO), effective dates | S | CA rates |
| 3 | 1 | Payroll deductions ESI/PT/LWF (+PF switch), payslip lines, edge tests | M | PR 2, CA |
| 4 | 1 | Salary split columns on `StaffSalary` + payroll reads them | S | CA split |
| 5 | 2 (wk of 22 Dec) | `hr` role plumbing: RBAC row (all customer resources `none`), sign-in roles, CEO device approval, portal shell `/hr`, deny tests | M | PR 1 |
| 6 | 2 | `StaffProfile` (encrypted fields) + HR-People + HR-Person Details tab; reveal audited + hourly limit | M | PR 5 |
| 7 | 2 | `StaffDocument` + private storage + upload/view/verify + Documents tab | M | PR 6; **backup of files (audit R9) first** |
| 8 | 2 | File backup copy job (audit R9) | S–M | — |
| 9 | 3 (wk of 29 Dec) | Checklists (onboarding/exit) from per-role lists + ESI 10-day timer + HR-Onboarding | M | PR 6 |
| 10 | 3 | HR "Create login" (agent roles only) through `createStaff` + CEO salary approval | M | PR 5, 9 |
| 11 | 3 | Letters engine (templates, hash, PDF) + offer, appointment | M | lawyer templates |
| 12 | 3 | Policy sign-off at sign-in (`StaffPolicyAcceptance`), incl. recording policy | S | lawyer texts |
| 13 | 3 | Exit: `StaffExit`, F&F 2-working-day timer, relieving/experience letters, rehire mark | M | PR 9, 11 |
| 14 | 4 (Jan wk 2) | Statutory CSVs for the CA | M | CA layouts |
| 15 | 4 | `HrOpening` + HR-Openings (CEO approve) | S | PR 5 |
| 16 | 4 | `HrCandidate` + pipeline list and stages | M | PR 15 |
| 17 | 4 | `HrInterviewRound` + scorecard forms + HR-Interviews; interviewer sees only their rounds | M | PR 16 |
| 18 | 4 | Candidate → joiner hand-off (selected → offer → Create login) | S | PR 10, 16 |
| 19 | 5 (Jan wk 3) | `HrBgvCheck` + HR-BGV + consent record | S–M | lawyer consent text |
| 20 | 5 | Training modules + records + quiz | M | owner content |
| 21 | 5 | Certification (reads Quality scores) → allowed to go Active alone | S–M | PR 20 |
| 22 | 5 | Probation tracking + review form + confirm/extend letters | M | PR 11 |
| 23 | 6 (Feb) | Monthly scorecard view (targets + quality + attendance) | S | — |
| 24 | 6 | Yearly review + PIP | M | — |
| 25 | 6 | Discipline cases (show cause → decision → appeal) + letters | M | lawyer process |
| 26 | 6 | Grievances + POSH case log (IC flag) | M | lawyer POSH rules |
| 27 | 6 | HR reports (attrition, absenteeism, time to hire…) | M | data from the PRs above |
| 28 | 6 | Retention job for HR data | S | lawyer periods |
| 29 | later | Staff self-service in Laboura Field: upload docs, sign, resign, grievance | M | PRs 7, 12, 13, 26 |
| 30 | later | Staff WhatsApp number + Meta templates (submit templates early) | S | Meta approval |

Each PR:
- Has its own tests (AGENTS §9).
- Adds role guards; `route-guard-coverage.spec.ts` must pass.
- Uses no spread in Prisma writes (M4).
- Uses the clock service, not `new Date()` (audit R12).
- Ends with a browser click-through as CEO, HR, Finance, Manager, Team Lead and an agent.

---

## 7. Tests required

**Access (denial tests, AGENTS §9):**
- HR gets 403 on: `/job-seekers*`, `/businesses*`, `/vacancies*`, `/placements*`, `/payments*`, `/finance/*` (outside the allowlist), `/manager/*`, `/audit-logs` (except HR rows), login-code reveal, device approve, password-reset reveal, `PUT /finance/staff-salaries`.
- HR cannot create CEO, Manager, Finance or HR accounts, or edit the CEO's record.
- **All-roles loop:**
  - every role except the CEO gets masked phones;
  - every role except CEO and Finance gets no money fields;
  - a made-up role gets both.
- Manager and Team Lead: no PAN, address, documents or BGV detail, and never a salary figure in any HR answer (incl. reviews, exits, reports).
- Interviewer sees only their own rounds. Finance sees only the bank proof and PAN docs.
- Grievance about person X is never visible to X or X's line. A POSH case is visible only with the IC flag. The IC flag can be set only by the CEO.
- Agent sees only their own documents, letters, reviews (after shared) and cases (after issued).

**Money and timers (injectable clock):**
- ESI at ₹20,999 / ₹21,000 / ₹21,001.
- PT at ₹24,999 / ₹25,000, and February ₹300.
- PF ceiling.
- Part-month joiner, loss of pay, net ≥ ₹0, locked month.
- F&F due = last day + 2 **working** days (skips Sunday and holidays).
- ESI due = joining + 10 days. Probation reminder at end − 14 days. Gratuity due + 30 days.

**State machines:**
- Candidate stages (no skip from screened to joined).
- Probation (running → confirmed / extended → confirmed / ended).
- Discipline (show cause needs a reply due date; a decision only after the reply or the due date).
- PIP and exit.

**Privacy:**
- No personal data in audit rows (field names only).
- Encrypted fields never in list answers.
- Reveal is audited and limited per hour.
- The deletion job removes only that person's prefix.
- Rejected candidate data is gone after the period.

**Hand-offs:**
- HR "Create login" makes the same account a CEO would.
- The Team Lead still approves the device and reveals the code.
- The temporary password is shown once with `no-store`.

**Browser click-through** for each role on each wave.

---

## 8. Questions (numbered, plain language)

First-plan questions (owner 1–12, CA 1–10, lawyer 1–13) still stand. New ones below.

### Owner (new)
- **Q-N1.** What is the minimum education for each role? Example: call agent 12th pass, Team Lead graduate.
- **Q-N2.** Police verification for field agents and Finance: yes or no? It takes up to 21 days. Can they start before it comes back?
- **Q-N3.** Should staff get a reward for referring a friend who joins? AGENTS says "no commission for anyone", so it needs your decision and probably a §6 change.
- **Q-N4.** Which languages must call agents speak? This sets the voice check.
- **Q-N5.** How long is training before someone works alone (we propose 10 working days)? What happens if they fail certification twice?
- **Q-N6.** Do field agents get a fuel or travel allowance? If yes, we need their bike papers.
- **Q-N7.** Who sits in the interview rounds for each role? (Proposal: TL → Manager; senior roles add you.)
- **Q-N8.** May Managers and Team Leads write reviews and raise discipline cases for their own people? (Proposal: yes. HR runs the case; you decide termination.)
- **Q-N9.** May someone who left be rehired? Who decides: HR, or you only?
- **Q-N10.** Should the HR person see salary amounts at all, including F&F? (Same as first-plan Q2. It decides several screens.)
- **Q-N11.** Who handles a grievance about the HR person, and one about you?

### CA (new)
- **Q-C1.** ESI: what does ESIC need from the employee to register (Aadhaar? family details)? Can the employee enter it directly, so we never hold it?
- **Q-C2.** PF: once we register, can each employee do Form 11/Form 2 and UAN on UMANG/EPFO themselves, while we only record the UAN?
- **Q-C3.** Under the new Income-tax Act, what is the employee's tax-declaration form now (old 12BB), and do we need it for anyone this year?
- **Q-C4.** Leave encashment and notice-pay recovery in F&F: how do we show them on the final payslip?
- **Q-C5.** Gratuity: do we need to set aside money monthly in the books (a provision) from now?

### Lawyer (new)
- **Q-L1.** Aadhaar: EPF Form 11 has an Aadhaar box. Can we keep a copy with Aadhaar masked, or none at all, and still be compliant?
- **Q-L2.** Write or approve the BGV consent and notice (what we check, why, how long we keep it), and the police-verification consent.
- **Q-L3.** Write the staff data notice under DPDP, and the call recording and monitoring policy (calls recorded; field location at sign-in).
- **Q-L4.** Is a gratuity nomination form still needed under the Social Security Code? Which form, and from what company size?
- **Q-L5.** Discipline: a fair process for a company under 300 staff (show cause, reply days, inquiry, suspension pay, appeal). Can we use the model standing orders as our policy?
- **Q-L6.** May we ask for a "fit to work" self-declaration without collecting health details?
- **Q-L7.** Confirm every keeping period in section 5.6, especially for rejected candidates, BGV reports and POSH files.
- **Q-L8.** POSH: may the CEO see case files? What are the Internal Committee's time limits for an inquiry?
- **Q-L9.** Minimum wage: which category do our call agents and field agents fall in under the 22 May 2026 notice? Is it in force after the 21 Sep 2026 hearing?
- **Q-L10.** Notice period and service certificate: a fixed number of days for each role?

---

## 9. Running HR before the software exists

### 9a. This week and the first month (no code)
1. **One Google Sheet "HR tracker"**, shared with CEO and HR only, with tabs:
   - Candidates: stage, rounds, score, decision.
   - Joiners: checklist columns from section 3.
   - Statutory: ESI 10-day date, UAN.
   - Probation end dates.
   - Exits.
   - **No Aadhaar, no PAN number, no full phone in the sheet.**
2. **One locked Drive folder** per person for document scans. CEO and HR only.
3. **Printed** offer letter, appointment letter, NDA, code of conduct, POSH, privacy notice, recording policy. Each signed copy is scanned into the folder. Templates need a lawyer check.
4. Training: the TL runs days 1–10. Use the existing **Training** status and the Quality form for the 3 certification calls.
5. Grievances and POSH on paper, with the CEO (until the IC is formed).
6. **This week:** check each offered salary against the minimum wage (Q-L9). Start ESI and PT registration with the CA so the 10-day ESI clock can be met.

### 9b. Moving into the system
When PRs 6–9 land, HR re-enters each person once from the sheet and uploads the scans. Then the Drive folder is closed and deleted on the retention schedule.

---

## 10. Risks

| Risk | Why it matters | What we do |
|---|---|---|
| New role leaks phones or money | Confirmed default-allow in masking and money code | PR 1 before any role |
| Aadhaar stored by accident (Form 11 scans, ID uploads) | Breaks AGENTS §2.3, a legal rule | Aadhaar not on the document list; upload screen warns; HR checks each scan; lawyer Q-L1 |
| Minimum wage below the notice | Back pay and penalties | Q-L9 before offers |
| ESI registered late (>10 days) | Date fixed at registration; claims refused for the gap | Red timer on HR-Home |
| December pay without deductions | Wrong pay, late statutory payments | Wave 1 before 1 Jan; CA first |
| HR sees too much during the paper period | Drive folder shared widely | Two people only; no numbers in the sheet |
| Files lost (no backup of uploads, audit R9) | Staff documents gone | PR 8 before PR 7 goes live |
| Too many screens for one HR person | Unused features | Waves; HR-Home shows only what is due |
| Interview notes or reviews carry personal or biased remarks | DPDP, unfair decisions | Fixed scorecards, reason categories, short notes, audited |
| POSH case seen by the wrong person | Legal and trust harm | IC flag, its own routes, denial tests, lawyer Q-L8 |
| `hr` name clash with the customer business contact role | Confusing code and tests | Note in the PR; search carefully |
| Rushed code during the freeze | Go-live breaks | Nothing before Mon 14 Dec |

---

## 11. What I verified and what I did not

**Verified (read in code, `origin/main` `c539b43`):**
- `Role` has 6 values, with no `hr` (`src/common/rbac/rbac.types.ts`).
- `Staff.role` is a text column. `Staff` has `isIntern`, `joinedOn`, `teamName`, `reportsToId`, and no PAN, UAN, address or emergency fields.
- `MONEY_BLIND_ROLES = ['manager']` (`money-visibility.ts:38`). `seesMoney` is true for any other role.
- `pii-masking.interceptor.ts`: an unknown role falls to the unmasked branch.
- `hr` already exists as a business contact role (`customer-app.constants.ts:21`, `business.constants.ts:10`).
- `StaffCoachingNote` (note, written_warning), `StaffRequest` kinds, and `CallQualityScore` (form v2, coaching action, critical fails) exist.
- The Laboura Field "Me" tab has attendance, leave, correction, payslips and targets.
- The call notice text "This call is recorded for quality and service" (`web/src/phone/i18n.ts:24`).
- About 692 `RequireRoles(` uses across `src/`.
- Portals: ceo, manager, team-lead, finance, call-agent, public (`web/src/portals/index.ts`).
- Read the first HR plan, the company audit and AGENTS.md (local copies), and the Quality plan's role section.

**Verified on the web (sources linked above):**
- UAN only via UMANG with Aadhaar face check (Jul 2026).
- ESI registration within 10 days.
- High Court refused interim protection on the minimum wage (21 Sep 2026).
- Model standing orders: 300+ threshold, 6+3 months' probation, 10-day service certificate.
- Gratuity: 15 days per year, 30-day payment, 1 year for fixed-term.
- DPDP rules for BGV and monitoring.
- Seva Sindhu police verification within 21 days.
- Attrition formula.
- TTEC 4-week training path.

**Not verified:**
- Concentrix's official hiring rounds (candidate reviews only).
- ESIC's documents for registering an employee (Aadhaar, family).
- Whether Form F (gratuity nomination) survives under the new code.
- Gratuity and bonus size thresholds.
- The new Income-tax Act form for employee declarations.
- Which Seva Sindhu service a private employer uses.
- Karnataka holidays (5 vs 10, from the first plan).
- POSH inquiry time limits under current rules.
- I did not run the app, tests or a database.
- I did not read the web HR-related screens line by line.
- **I could not read or write the Laboura project docs (no Projects tool here).**

No legal or tax opinion is given.
