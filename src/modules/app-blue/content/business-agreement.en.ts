/**
 * DRAFT 2.0 (2 Jan 2027): the business agreement of the new Laboura app, word for word from the owner's draft, which a lawyer still has to
 * approve. Shown only while the CEO's switch app_blue_terms is on. The texts in use today (legal/content/*) are other documents and
 * are not touched by this one. {{names}} are filled from Settings (app-legal.ts). A place still open in the draft stays in
 * [square brackets]. Changing a word here needs a new APP_LEGAL_VERSION.
 */
import type { LegalDocumentSource } from '../../legal/legal-document.types';

export const APP_BUSINESS_AGREEMENT_EN: LegalDocumentSource = {
  title: 'Business agreement',
  summary: [
    '{{firstHireFee}} for one person, or {{feePercent}}% of one month\'s pay for one hire with {{windowDays}} days replacement.',
    'Every fee is paid in full in advance. Nothing more after you select.',
    'You are the employer, not Laboura.',
    'Hire people you met here only through Laboura, for {{noBypassMonths}} months.',
    'Use people\'s details only to hire. Do not share them.',
  ],
  body: `## 1. Parties and signing

1.1 This agreement is between **{{company.name}}** ("Laboura"), CIN {{company.cin}}, {{company.office}}, and the **business** whose name, address and contact person are in the Laboura app ("you").

1.2 The person who signs confirms that they are 18 or older and **have the authority** to sign for the business.

1.3 You sign by ticking the boxes in the app after your mobile number is confirmed with a code. This is a valid electronic contract under the Information Technology Act, 2000. The app keeps the signed copy, its version, date and time for both sides.

1.4 One agreement covers all your vacancies and branches. You sign one time. We ask again only if the terms change.

## 2. Meanings

| Word | Meaning |
| --- | --- |
| **Candidate** | A job seeker whose profile Laboura shows you, or who applied to your vacancy |
| **Introduced** | Laboura showed you the candidate's profile, or connected you by call or interview. The app records the date |
| **Selected** | You mark the candidate as selected, or the candidate starts work with you |
| **First day** | The day the candidate starts work |
| **Monthly pay** | The starting gross pay for one month that you wrote in the vacancy |
| **{{firstHireFee}} plan, {{feePercent}}% plan** | The two plans in clause 5 |

## 3. What Laboura does

3.1 Laboura shows your vacancies to job seekers, shows you people who applied or who suit the job, connects calls, fixes interviews and follows up after the first day.

3.2 **You are the employer.** Laboura is not an employer, a labour contractor or a payroll company, and no candidate becomes an employee of Laboura.

3.3 Laboura uses reasonable care, but **does not promise** that a candidate will join, stay, or do the work well.

3.4 "Verified" means that we checked the candidate's selfie, identity and age. **It is not a police, court, health or skill check.** You do your own checks where the work needs them, especially for cash, keys, children, patients or vehicles.

## 4. Your account and vacancies

4.1 Give true details about the business, the exact place, the work, pay, hours, weekly off and food or stay. We may ask for proof, visit or call before we show candidates.

4.2 **Pay must be at least the minimum wage** for that work and place.

4.3 A vacancy must not exclude people because of religion, caste, disability or gender, unless the law allows it for that work.

4.4 We may refuse, pause or remove a vacancy that is false, unsafe or against the law.

## 5. Fees

5.1 **Joining, posting vacancies and looking at candidates is free.**

5.2 **Every fee is paid in full in advance**, before you can call a candidate. There is no second payment after you select.

| | {{firstHireFee}} plan | {{feePercent}}% plan |
| --- | --- | --- |
| Price | {{firstHireFee}} | {{feePercent}}% of the monthly pay |
| Who you can call | One person that you pick | As many people as you want for that vacancy |
| You can hire | That one person | One person |
| Replacement | No | Yes, {{windowDays}} days, up to {{maxReplacements}} times |
| When you pay | In full, in advance | In full, in advance |

5.3 You can use both plans, any time, for different people or vacancies.

5.4 **Example for the {{feePercent}}% plan:** monthly pay ₹15,000. {{feePercent}}% is {{ex15.fee}}{{gstExample}}, paid one time.

5.5 If you wrote a pay range, the fee is worked out on the **lowest pay** in the range. You must write the real pay. If you wrote less than you really meant to pay in order to lower the fee, the difference is due.

5.6 **GST** is added at the rate in force, and only when Laboura is registered for GST on the invoice date. The full amount is always shown before you pay, and an invoice comes in the app.

5.7 If you deduct TDS, send us the certificate. Until then that amount stays open.

5.8 Pay only inside the app, to {{company.name}}. **Never pay cash or any staff member.**

## 6. Money back

6.1 **{{feePercent}}% plan:** if Laboura does not bring you at least one suitable candidate for interview within **{{firstHireRefundDays}} days** of payment, you get the full fee back.

6.2 A candidate is suitable when the work, distance, pay, shift and first day fit your vacancy. If you said no to **{{firstHireTurnDowns}} suitable candidates**, or did not hold their interviews, the fee is not given back.

6.3 **{{firstHireFee}} plan:** if the person you picked does not agree to an interview, or cannot be reached for 3 days, you pick another person at no extra cost. If you do not want another person, you get the {{firstHireFee}} back.

6.4 After you select a candidate the fee is not given back, except under clause 7.

6.5 Money back goes to the same account within **7 working days** after approval, with a credit note.

6.6 A vacancy can be cancelled free before any interview is fixed. The fee already paid is then kept as credit for 90 days, or given back if you ask.

## 7. Replacement, only with the {{feePercent}}% plan

7.1 The **{{windowDays}} days** start on the first day of the first person. They do not start again when a replacement joins.

7.2 You get up to **{{maxReplacements}} replacements** in those {{windowDays}} days, at no extra fee.

7.3 **You must tell us in the app that the person joined, within 2 days of the first day.** If you do not tell us, there is no replacement.

7.4 When the person leaves, report it in the app within **{{claimDays}} days** and pick the true reason. We also ask the worker. We decide within **{{decisionHours}} hours** and tell you why.

| Covered | Not covered |
| --- | --- |
| Left for a personal or family reason | You changed the work, pay, hours, shift or place |
| Left for a health reason, or moved to another place | You did not pay, or paid late |
| Stopped coming for 3 days without telling you | The workplace was unsafe, or the worker was treated badly |
| Was selected but never joined | You closed the job, or asked the person to leave without a reason |
| Serious misconduct, with proof | You reported it after {{claimDays}} days |

7.5 A person who never joined does not use up one of your {{maxReplacements}} replacements.

7.6 We bring a suitable replacement within **{{searchDays}} days** of your report. If we cannot, you get the full {{feePercent}}% fee back.

7.7 The replacement right ends when the {{windowDays}} days end, when {{maxReplacements}} replacements are used, or when you say no to {{maxRejections}} suitable replacements.

## 8. Hire only through Laboura

8.1 For **{{noBypassMonths}} months** after a candidate is introduced, you may hire that person only after paying Laboura's fee for them. This also covers hiring through a relative, another branch, a partner business or an agency.

8.2 If you hire without paying, you owe the {{feePercent}}% fee and {{penaltyWords}}. In total this is **{{bypassPercent}}% of one month's pay, with GST** if it applies. Both sides agree that this is a fair estimate of Laboura's loss and cost, and not a punishment.

8.3 This clause does not apply if you can show that you already knew the candidate, or that the candidate applied to you on their own before we introduced them.

8.4 **The worker is always free to take the job.** Laboura never stops a person from working and never asks the worker for this money.

## 9. Interviews and conduct

9.1 Offer times that you can keep. Tell us at least 2 hours before if you must change one. See people within 45 minutes of their time.

9.2 You must never:

- ask a candidate for money or a deposit
- keep original IDs, certificates or phones
- ask about religion, caste, marriage, pregnancy or health, unless the law needs it for the work
- threaten, harass or touch a candidate
- hire anyone under 18 through Laboura

9.3 Mark the result in the app on the same day: selected, not selected or did not come.

9.4 Phone numbers stay hidden. Do not ask a candidate for a number in order to avoid Laboura.

## 10. Your duties as employer

10.1 You are responsible for everything an employer must do by law: a written record of the terms you agreed, wages on time and not below the minimum wage, working hours, weekly off and overtime, PF and ESI where they apply, a safe workplace, and the rules against sexual harassment at work.

10.2 Women working at night must have the safety, transport and agreement that the law of your state asks for.

10.3 You pay the candidate what was written in the vacancy or agreed at the interview.

## 11. Candidates' personal data

11.1 The data terms in **Schedule 1** are part of this agreement. In short: use a candidate's details only to hire for your vacancy, do not share or sell them, delete them when you do not need them, and tell us at once if they leak.

## 12. Your data

12.1 How Laboura uses the details of your contact person is written in the separate **Data Notice**. Calls are recorded only if the person on the call allowed it.

## 13. Pausing or closing an account

13.1 We may pause your account at once for a safety complaint, false details, misuse of data or unpaid fees. We tell you the reason and hear your side.

13.2 For serious breaches, such as fraud, violence, harassment, asking candidates for money or hiring a child, we may close the account for good and inform the authorities.

13.3 You can stop using Laboura at any time. Fees already due, clause 8, Schedule 1 and any running replacement continue.

## 14. Responsibility between us

14.1 Laboura is not responsible for what a candidate or employee does or does not do, including theft, damage, an accident or leaving without notice.

14.2 You will cover Laboura's loss and cost from claims that arise because you broke this agreement, a labour law or a data law.

14.3 Laboura's total responsibility to you for a hire is limited to the fee you paid for that hire. Neither side is responsible for lost profit or lost business.

14.4 These limits do not apply to fraud, to harm done on purpose, or where the law does not allow a limit.

## 15. Events outside control

15.1 Neither side is at fault for a delay caused by something outside its control, such as a flood, strike, government order, or a failure of the internet, phone network or bank. Running days are paused for that time.

## 16. Confidential information and name

16.1 Each side keeps the other's private business information secret, during this agreement and for 2 years after.

16.2 You may not use the Laboura name or logo without written permission. We may show your business to job seekers as written in the Data Notice.

## 17. Complaints and disputes

17.1 Write to the Grievance Officer: {{grievanceName}}, {{contactEmail}}, {{grievancePhone}}. We confirm within 48 hours and close the complaint within one month.

17.2 If that does not solve it, a director of Laboura and your owner try to settle it within 30 days.

17.3 After that, courts in **Bengaluru** decide, under Indian law. Any right that you have under consumer law stays.

## 18. General

18.1 **Changes:** we show you what changed and ask you to agree again. What you already paid for stays on the old terms.

18.2 **Notices** go to your registered mobile number and in the app. Notices to us go to {{contactEmail}}.

18.3 You may not pass this agreement to another person without our written yes. Laboura may pass it to a company that takes over its business, after telling you.

18.4 If one part is not valid, the rest stays valid. Not using a right once does not mean giving it up.

18.5 This agreement, its schedule and the plan you picked are the whole agreement between us. If a translation differs, [English] applies.

## Schedule 1. Data terms for candidates' details

S1. **Roles.** Laboura and the business each decide their own use of a candidate's data. From the moment you receive it, you are a **Data Fiduciary** under the Digital Personal Data Protection Act, 2023 for what you do with it, and you must follow that Act.

S2. **Data you receive.** Before payment: first name, age, work, experience, languages, distance, pay wanted, first day, Verified mark and a blurred photo. After payment: full name and clear photo. You never receive the phone number or ID number from us.

S3. **Only purpose.** To decide on and hire for your vacancy. Nothing else: no marketing, no lists, no sharing in groups, no use in another business, no training of computer systems.

S4. **No copying.** Do not take screenshots, download lists or try to clear a blurred photo.

S5. **People.** Only people in your business who take part in the hiring may see the data. You are responsible for them.

S6. **Security.** Keep phones and accounts locked. Do not share your login.

S7. **Delete.** Delete the details of people you did not hire within **30 days** after the vacancy closes. For people you hire, keep what the law asks an employer to keep.

S8. **Requests.** If a candidate asks you to show, correct or delete their data, do it, and tell Laboura within 2 days.

S9. **Leak.** Tell Laboura at {{contactEmail}} **within 24 hours** of knowing about a loss, leak or misuse, with what happened, when and whose data. Help us inform the people and the Data Protection Board.

S10. **Checking.** We may ask how you follow these terms, and stop access at once if they are broken.

S11. **After the end.** These terms continue as long as you hold any candidate's data.
`,
};
