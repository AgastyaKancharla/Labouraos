/**
 * DRAFT 2.0 (2 Jan 2027): the job seeker terms of the new Laboura app, word for word from the owner's draft, which a lawyer still has to
 * approve. Shown only while the CEO's switch app_blue_terms is on. The texts in use today (legal/content/*) are other documents and
 * are not touched by this one. {{names}} are filled from Settings (app-legal.ts). A place still open in the draft stays in
 * [square brackets]. Changing a word here needs a new APP_LEGAL_VERSION.
 */
import type { LegalDocumentSource } from '../../legal/legal-document.types';

export const APP_JOB_SEEKER_TERMS_EN: LegalDocumentSource = {
  title: 'Job seeker terms',
  summary: [
    'Joining and looking at jobs is free.',
    '{{fee}} one time at your first Apply. Nothing more when you get the job.',
    'No suitable offer in {{guaranteeDays}} days: the full {{fee}} comes back.',
    'Laboura does not promise a job. The business decides.',
  ],
  body: `## B1. The service

B1.1 These terms are between you and **{{company.name}}**. Laboura shows you vacancies, sends your application to businesses, fixes interviews and stays in touch with both sides.

B1.2 **Laboura is not your employer.** The business decides who to hire, pays your salary and is responsible for your working conditions.

B1.3 **Laboura does not promise a job**, a salary or how long a job will last. No staff member may promise this. If someone does, tell us.

B1.4 You can join if you are 18 or older and allowed to work in India.

## B2. Words used here

| Word | Meaning |
| --- | --- |
| **Suitable offer** | A fixed interview with a real business, for the work you chose, within your distance and shift, with at least the pay shown on your payment page |
| **{{guaranteeDays}} days** | Starts on the day when both your payment is received and your ID is checked |
| **Hit** | Only the two things written in clause B7.1 |
| **Selected** | The business says in the app that it wants to hire you, or you start working there |

## B3. What you pay

B3.1 **Joining, making a profile and looking at jobs is free.**

B3.2 You pay **{{fee}} one time, in full, at your first Apply**. The price includes tax, if tax applies. The full amount is shown before you pay and nothing is added later.

B3.3 The {{fee}} pays for the service: checking your ID, sending your applications, fixing interviews and our support. It is **not** a payment for a job, and it does not depend on your salary.

B3.4 After you pay you can apply to as many vacancies as you want until you are selected. **There is nothing more to pay when you get a job**, and no part of your salary goes to Laboura.

B3.5 Pay only inside the app, to {{company.name}}. **Never pay cash, and never pay any staff member or business.** A business is not allowed to ask you for money. Report it and we will act.

B3.6 You get a receipt in the app. If money leaves your bank but the payment fails, or you pay twice, the extra money comes back in full.

## B4. Checking your ID

B4.1 After payment we check your selfie and one government ID. Your first application goes to the business when the check is done.

B4.2 If your ID cannot be checked, or it shows that you are under 18, you can ask for your {{fee}} and get all of it back.

B4.3 Laboura checks identity and age only. We do not do police or court checks.

B4.4 A fake or changed ID, or another person's ID, means a ban and no money back.

## B5. Money back

B5.1 **If you get no suitable offer in {{guaranteeDays}} days, you get the full {{fee}} back.** Nothing is cut.

B5.2 Ask for it in the app under Payments. We check the record, a person at Laboura approves it, and the money goes to the same UPI account within **7 working days**.

B5.3 If a business does not select you, that is not your fault. We keep looking, and your applications stay open.

B5.4 Money that is due to you is paid even if you delete your account.

## B6. When money is not given back

B6.1 You do not get the {{fee}} back if, during the {{guaranteeDays}} days, you:

- say no to every suitable interview
- do not reply to a suitable offer within {{seekerPayHours}} hours
- miss a fixed interview without telling us before it
- find a job yourself, or stop looking
- take back the permissions that we need to find you a job (run my account, show my profile)
- join a business that we showed you without telling us
- get {{maxHits}} hits
- gave false details or a fake ID

B6.2 We tell you the reason in writing. You can question it under clause B12, and a different person looks at it again.

## B7. The {{maxHits}} hits rule

B7.1 **These are hits:** not replying to Laboura for a full day after we called and sent a message, and missing a fixed interview without telling us.

B7.2 **These are not hits:** saying no, choosing a better job, asking for another time before the interview, not being selected, or a network problem that you tell us about.

B7.3 We tell you about each hit at once, with the reason. **You have 7 days to question it.** If we were wrong, it is removed.

B7.4 {{maxHits}} hits switch off your profile. To start again you pay {{fee}} again and your hits go back to zero.

## B8. Interviews

B8.1 The business offers up to 3 times and you pick one. If none suits you, send your free times. If two interviews are at the same time, the app shows it.

B8.2 The business name, photo, address and the person to ask for are shown when the interview is booked.

B8.3 After the interview we ask both sides what happened. Please answer truthfully. **Tell us when you join**, so that your first day and the business's replacement are recorded correctly.

B8.4 You are free to take any job from anyone. Laboura never stops you from working anywhere.

## B9. Your safety

B9.1 Do not give your original ID, certificates, phone or any deposit to a business.

B9.2 If the place, the work or the pay is not what was shown, or you feel unsafe, leave and tell us. This is never a hit.

B9.3 In danger, call **112**. Women can also call **181**.

## B10. What we ask from you

B10.1 Give true details, keep your number active, behave politely, and do not share business details with others.

B10.2 We may pause or close an account for fraud, theft, violence, threats or harassment. We tell you the reason, unless the law stops us.

## B11. Our responsibility

B11.1 We provide the service with reasonable care. We are not responsible for what an employer does or does not do, such as unpaid salary, an accident or a dispute at work. We will still record your complaint and may stop working with that business.

B11.2 If we are responsible for a loss, our total responsibility is limited to the amount you paid us. **This limit does not apply** to fraud, to harm done on purpose, or where the law does not allow a limit.

B11.3 Nothing here takes away your rights under the Consumer Protection Act, 2019 or any other law.

## B12. Complaints

B12.1 Raise a complaint in the app, or write to the Grievance Officer: {{grievanceName}}, {{contactEmail}}, {{grievancePhone}}.

B12.2 We confirm within **48 hours** that we received it, give you a number to follow it, and close it within **one month**.

B12.3 You can also call the National Consumer Helpline on **1915** or go to a consumer commission.

## B13. Ending and changes

B13.1 You can delete your account at any time in Settings.

B13.2 If we change these terms, we show you what changed and ask you to agree again. What you already paid for stays on the old terms.

B13.3 Indian law applies. Courts in Bengaluru can hear a dispute, and you can still use any consumer commission that the law allows you to use.

B13.4 By ticking "I have read and agree" you sign these terms electronically, which Indian law accepts. A copy stays in your app.
`,
};
