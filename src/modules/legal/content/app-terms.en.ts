import type { SentenceChange } from './two-part-terms.en';

/**
 * Paid interviews in the Laboura app (switch `app_interviews`; the owner's flow of 26 Dec 2026): what the terms say to
 * someone who signs up and pays INSIDE THE APP. DRAFT WORDING: it follows the owner's rules only and waits for the lawyer.
 *
 * It is used only for the app's own pages and the links the app opens for the signed-in person. A link staff send, the web
 * pages and everything accepted before keep the normal text, word for word, and the document version is not raised, so
 * nobody who accepted the old terms is asked again and nobody loses the promise they paid under.
 *
 * Each change is one `from` -> `to`; a `from` that is not in the text throws, so an edit of the normal text cannot
 * silently drop one. The numbers come from Settings.
 */
export const JOB_SEEKER_APP_CHANGES: readonly SentenceChange[] = [
  { where: 'summary', from: 'You pay **{{fee}}** once to register.', to: '**Registering, looking at jobs and tapping Interested are free.** You pay **{{fee}}** once, and only when a real interview is waiting for you. It covers up to **{{seekerInterviews}} interviews**.' },
  {
    where: 'summary',
    from: "**Our promise:** within **{{guaranteeDays}} days** of your registration being complete — your {{fee}} in Laboura's bank **and** your ID verified — we give you at least **one suitable job offer** (a confirmed interview), **or you get the full {{fee}} back**, with nothing taken off.",
    to: '**Our promise:** if you go to your interviews and no business selects you within **{{guaranteeDays}} days**, you can ask for **the full {{fee}} back**, with nothing taken off.',
  },
  {
    where: 'summary',
    from: '**Your {{guaranteeDays}} days start only after your government ID is verified.** Until then your registration is paused. If your ID cannot be verified (or shows you are under 18), you can ask for the full {{fee}} back. A forged or altered ID gets no refund.',
    to: "**Your ID is checked before you pay**, never after. Your {{guaranteeDays}} days start when your {{fee}} is in Laboura's bank. A forged or altered ID gets no refund.",
  },
  {
    where: 'summary',
    from: '"Suitable" means: your trade, a salary at or above the floor you saw and ticked before paying, within your travel distance, your shift, and a real business with a real interview time.',
    to: "**You choose which interviews you take.** Saying no to an interview in the app, or not answering in time, is not a hit and does not end your refund.",
  },
  {
    where: 'summary',
    from: "**Your refund ends** if you say no to a suitable offer, don't reply to an offer within **{{offerReplyHours}} hours**, don't go to a booked interview, find a job on your own,",
    to: "**Your refund ends** if you don't go to a booked interview, find a job on your own,",
  },
  {
    where: 'summary',
    from: 'saying no to a suitable offer, not replying in {{offerReplyHours}} hours, or not going to an interview.',
    to: 'or not going to an interview. If our team offers you a suitable interview on a call, saying no or not replying in {{offerReplyHours}} hours is a hit too, and ends your refund.',
  },
  { where: 'body', from: 'If the ID check (which comes after the payment) shows you are under 18, registration stops there, and you can ask for the full {{fee}} back (clause 9.5).', to: 'If the ID check (which comes before the payment in the app) shows you are under 18, registration stops there and nothing is charged.' },
  {
    where: 'body',
    paragraph: true,
    from: '4.3 **In the Laboura app.**',
    to: `4.3 **In the Laboura app.** You sign up with your **mobile number**, and you give your consent inside the app. In the app these steps apply, and where they differ from another clause of these terms, this clause applies:
- **Free:** registering, looking at jobs and tapping **Interested**, as often as you like.
- **A match** is when you and a business both tap Interested. The business then pays Laboura for the position and offers you interview times.
- **You have {{seekerPayHours}} hours** to take the interview: you pick a time, your ID is checked if it was not checked before, and you pay the {{fee}}. While our team is still looking at your ID, the time does not run. If you do not take it in time, nothing is charged and the business can choose someone else.
- **Saying no** to an interview in the app, or letting its time pass, is not a hit and does not end your refund.
- **After both have paid**, you see the business's name, address, time and who to ask for. Phone numbers are not shown; calls go through Laboura's number.
- **The {{fee}} is paid once and covers up to {{seekerInterviews}} interviews.**
- **After the interview** you and the business each say Selected or Not selected. If the two answers differ, Laboura checks with both.`,
  },
  { where: 'body', from: '5.1 The fee is **{{fee}}**, paid once for each registration.', to: '5.1 The fee is **{{fee}}**, GST included. In the app it is not a fee to register: you pay it once, only when an interview is waiting for you, and it covers up to {{seekerInterviews}} interviews.' },
  {
    where: 'body',
    from: '6.1 **Our promise.** Within {{guaranteeDays}} days of the start of your guarantee (clause 5.4), Laboura gives you at least **one suitable job offer**. If we don\'t, **you get the full {{fee}} back, with nothing taken off** (clause 9).',
    to: '6.1 **Our promise.** If you go to the interviews booked for you and no business selects you within {{guaranteeDays}} days of the start of your guarantee (clause 5.4), **you can ask for the full {{fee}} back, with nothing taken off** (clause 9).',
  },
];

export const BUSINESS_APP_CHANGES: readonly SentenceChange[] = [
  {
    where: 'summary',
    from: "**Your first hire: {{firstHireFee}}**, paid right after you sign, before we send profiles. It covers your **first person only**, with **no replacement and no refund** once the person is given. If no one is selected within **{{firstHireRefundDays}} days** of your payment, you get the {{firstHireFee}} back, unless you turned down **{{firstHireTurnDowns}} suitable people**.",
    to: '**Signing, posting jobs, looking at people and tapping Interested are free.** You pay for a position only after you and a person both say yes. For each position you choose one of two plans.',
  },
  {
    where: 'summary',
    from: "**Every hire after the first, or your first hire with the guarantee: {{feePercent}}% of the agreed first month's gross salary{{gstWords}}.** Example: salary ₹20,000 → fee {{ex20.total}}. For your first hire, the {{firstHireFee}} you paid counts toward it: you pay {{ex20.rest}} more.",
    to: "**One interview: {{firstHireFee}}{{gstWords}}**, for one person and one interview, with no replacement. The next person is a new payment. **With replacement: {{feePercent}}% of one month's salary{{gstWords}}**, for up to {{fullPlanPeople}} people for that position, one after the other. Example: salary ₹20,000 → {{ex20.total}}.",
  },
  {
    where: 'summary',
    from: '**Pay the {{feePercent}}% when you select** a candidate, within **{{paymentDueHours}} hours** of the payment link, by UPI to Laboura\'s company account. The joining date is confirmed only after your payment reaches our bank.',
    to: "**Both plans are paid in full before the interview is fixed**, by UPI to Laboura's company account. If the person does not come, one more interview for that position is free. If no interview can be arranged for that position, you can ask for the full amount back.",
  },
  { where: 'summary', from: 'You can add it to a {{firstHireFee}} first hire while that worker is still with you.', to: 'The {{firstHireFee}} plan has no guarantee.' },
  {
    where: 'body',
    paragraph: true,
    from: '7.0 **Your first hire.**',
    to: `7.0 **Positions you fill in the Laboura app.** For these, this clause applies, and where it differs from another clause of this agreement, this clause applies:
- **Free:** signing up, posting vacancies, looking at people and tapping **Interested**. You do not see a person's full name before both sides have paid.
- **A match** is when you and a person both tap Interested. You then offer interview times and choose one of two plans for that position.
- **One interview, {{firstHireFee}}{{gstWords}}:** one person and one interview. Whatever the result, the next person is a new payment. No replacement and no guarantee.
- **With replacement, {{feePercent}}% of one month's salary{{gstWords}}**, worked out from the highest monthly pay in your vacancy and paid in full before the first interview: up to **{{fullPlanPeople}} people** for that position, one after the other, and the guarantee in clause 10.
- **The person has {{seekerPayHours}} hours** to take the interview. If they do not, your payment stays valid for this position and you choose someone else.
- **If the person does not come** to the interview, {{freeRebookings}} more interview for that position is free.
- **Money back:** your payment stays valid for the position, and you can choose another person on it. If no interview can be arranged for it, you can ask for the **full amount back**, GST included, under Contact in the app or by calling us. A person (Finance or the CEO) approves it, and the position then closes.
- **After the interview** you and the person each say Selected or Not selected. Selected closes the position. Until you answer, you cannot open the next person for it. If the two answers differ, Laboura checks with both first.`,
  },
  { where: 'body', paragraph: true, from: '7.0A **Your first hire with the guarantee.**', to: '7.0A **Before your first payment** in the app, Laboura makes sure that your shop is real: a live photo taken at the shop, with the phone\'s location, and its place on Google Maps. If that does not work, Laboura calls you.' },
  { where: 'body', from: 'and for a first hire with the guarantee, you pay', to: 'and hired outside the app, you pay' },
  { where: 'body', from: '7.3 Apart from the {{firstHireFee}} for your first hire (clause 7.0), there is', to: '7.3 For positions filled outside the app there is' },
  { where: 'body', from: '8.1 **When:** as soon as you select a candidate, Laboura sends', to: '8.1 **When:** for a position filled in the app, before the interview is fixed (clause 7.0). For any other hire, as soon as you select a candidate, Laboura sends' },
  { where: 'body', from: 'A {{firstHireFee}} first hire (clause 7.0) has no replacement and no refund, unless you add the guarantee while that worker is still with you (clause 7.0A).', to: 'The {{firstHireFee}} plan (clause 7.0) has no replacement.' },
  // ─── Legal check of 27 Dec 2026: only what the app and the team really do is promised (claude/legal/business-agreement-app-check-2026-12-27.md) ───
  { where: 'summary', from: 'Laboura introduces verified job seekers to you. **You are the employer**, not Laboura.', to: 'Laboura introduces job seekers to you. **You are the employer**, not Laboura. Laboura does not promise that anyone will come, be selected, join or stay.' },
  { where: 'body', from: '| **Languages** | Kannada, Hindi and English. If the versions differ, the version in the language the signer chose is the one agreed. |', to: '| **Language** | English. If you want it explained in Kannada or Hindi, call Laboura before you agree. |' },
  { where: 'body', paragraph: true, from: '1.1 The **contact person**', to: '1.1 In the Laboura app, only the **owner** of the business accepts this agreement. The owner is signed in with their own mobile number and taps **I agree**. The owner confirms that they own the business or have the right to bind it. Laboura records the version, the exact text, the date and time, and the device. You can read your copy in the app at any time.' },
  { where: 'body', from: 'Once you hire someone, the employment is **only between you and that person**.', to: 'Once you hire someone, the employment is **only between you and that person**.\n\n2.3 **What Laboura does not promise.** Laboura does not promise that you will find or hire anyone, how many people you will see, that a person will come, be selected, join or stay, or how well they will work. The only promises about money and replacement are in clauses 7 and 10.' },
  { where: 'body', from: 'we record your GSTIN (checked online),', to: 'we record your GSTIN,' },
  { where: 'body', paragraph: true, from: '3.2 **Owner photos and proofs.**', to: '3.2 **Shop check in the app.** Before your first payment, you take **a live photo at your shop** with the phone\'s camera. The phone\'s location is recorded with it. You also pick your shop on **Google Maps**. Documents are optional.' },
  { where: 'body', paragraph: true, from: '3.3 **Automatic verification.**', to: '3.3 **How the check works.** The check passes by itself when the photo was taken **within about 200 metres** of the place on the map, no other business uses the same shop, and you are not blocked. If it does not pass, or your business runs from a home, **Laboura calls you** and may ask for an ID or a business proof. If we check an ID, we keep only the ID type, its last 4 characters, the name and the result. Images of the ID are deleted after the check (within 30 days at most). You can post vacancies and look at people before the check. **You cannot pay for or fix an interview until the check is done.** A vacancy with an unusually high salary, or more than 5 openings, may also be looked at by a Team Lead.' },
  { where: 'body', paragraph: true, from: '3.4 **Households and later checks.**', to: '3.4 **Households and later checks.** Laboura checks a **household** hiring help at home by a call, and a field agent may also visit. If the job is **inside your home**, candidates are told so before the interview. After an interview, Laboura may also ask the candidate whether the shop was real, at this address, and the job as described. If the answer is no, your business may be **paused** (no new candidates or interviews) while Laboura checks it; it is unpaused if everything is in order.' },
  { where: 'body', from: '4.2 **Every vacancy is confirmed by your contact person\'s OTP.** Nobody can add a vacancy for you without it.', to: '4.2 **In the app, you make a vacancy live from your own signed-in account.** You are responsible for the vacancies posted from your account.' },
  { where: 'body', from: '4.4 Ask for an age range or gender only where the law allows it and the job genuinely needs it.', to: '4.4 Do not ask for only men or only women unless a law restricts that work for one of them. Do not set an age limit unless the job truly needs it. Never ask for caste, religion or community. Laboura may remove such a filter.' },
  { where: 'body', paragraph: true, from: '5.1 Laboura shows you', to: '5.1 In the app you see a list of people who fit your vacancy. Before an interview is fixed you see a first name and work details only. You never see a phone number. **Every match and interview is logged**, with the date.' },
  { where: 'body', from: 'Your contact person agrees to this with a separate tick when signing.', to: 'You agree to this with a separate tick.' },
  { where: 'body', from: '5.3 **Interviews** are usually **walk-ins between 10:30 AM and 6 PM** on the booked day.', to: '5.3 **Interviews** fixed in the app are at one of the times you offer, at your shop.' },
  { where: 'body', paragraph: true, from: '5.4 **A Laboura field agent attends', to: '5.4 A Laboura field agent **may** attend an interview. Laboura does not promise this.' },
  { where: 'body', from: '5.5 **Recording the result.** After the interview you get a message to record the result in the Laboura page or app, confirmed by OTP, **by 8 PM the same day**:', to: '5.5 **Recording the result.** After the interview you record the result in the app:' },
  { where: 'body', from: 'If we don\'t hear from you, an agent calls you. After {{resultEscalateHours}} hours a Team Lead is told.', to: 'If you do not answer, Laboura may remind or call you. Until you answer, you cannot open the next person for that position.' },
  { where: 'body', paragraph: true, from: '5.7 **Follow-up calls.**', to: '5.7 **Follow-up calls.** Laboura may call you, the employee and candidates after an interview or a joining, to ask how it went.' },
  { where: 'body', from: '7.2 The fee is worked out from **the salary actually agreed** with the employee. If it turns out the salary agreed was higher than the salary you recorded, the fee on the difference (plus GST) is payable.', to: '7.2 For a position paid in the app, the fee is worked out from the **highest monthly pay in your vacancy**, shown to you before you pay. For other hires it is worked out from **the salary actually agreed**. If the salary agreed is higher than the pay the fee was worked out from, the fee on the difference{{gstWords}} is payable.' },
  { where: 'body', from: '8.5 **Invoice:** a GST invoice is created automatically and sent to your billing email.', to: '8.5 **Invoice:** an invoice or receipt is made for every payment, and it is sent to your billing email if you gave one. It is a GST invoice only while Laboura is registered for GST.' },
  { where: 'body', from: '8.7 **What you get after paying:** the candidate\'s **full name and the joining details**.', to: '8.7 **What you see:** for a position filled in the app, the person\'s **full name** once both of you have paid and the interview is fixed. For other hires, the full name and the joining details after you pay.' },
  { where: 'body', from: '8.8 **Joining day:** Laboura calls you and the employee to confirm that they joined. This date starts the guarantee (clause 10).', to: '8.8 **Joining day:** the joining date is the one you record. Laboura may call you and the employee to confirm it. This date starts the guarantee (clause 10).' },
  { where: 'body', from: 'Your OTP-confirmed "not selected" result is a signed record.', to: 'The result you record in the app is your own record.' },
  { where: 'body', from: 'you pay **{{feePercent}}% of the difference, plus GST**, before the replacement joins.', to: 'you pay **{{feePercent}}% of the difference{{gstWords}}**, before the replacement joins.' },
  { where: 'body', from: 'you pay {{exUp.diff}} + GST.', to: 'you pay {{exUp.diff}}{{gstWords}}.' },
  { where: 'body', from: 'for example for fraud.', to: 'for example for fraud or for harm Laboura caused on purpose.' },
  { where: 'body', from: '- the **Karnataka Shops and Commercial Establishments Act** and other labour laws that apply to you;', to: '- the labour laws that apply to you, including the **labour codes** (wages, social security, safety) and the **Karnataka Shops and Commercial Establishments Act**;\n- **not treating men and women differently** when you hire or pay for the same work;' },
  { where: 'body', from: '14.2 Under the **Digital Personal Data Protection Act, 2023**, you must not', to: '14.2 To protect candidates\' privacy, and under India\'s data protection law, you must not' },
  { where: 'body', paragraph: true, from: '15.1 **What we record:**', to: '15.1 **What we record.** About the business: its names and kind; address, map pin, Google Maps place and shop photo; documents (if any); branches; vacancies; interviews and results; payments and invoices. About you and your contact persons: name, role and mobile number; billing email (if given); the phone\'s location when the shop photo is taken; calls and call recordings; WhatsApp and app messages with Laboura; what you accepted and when, with the device and a coded form of the internet address.' },
  { where: 'body', from: 'prevent bypass and fraud, and keep tax records.', to: 'prevent bypass and fraud, and keep tax records. We need most of this to give you the service you asked for, or to follow the law. We ask your permission separately for recording calls and for calls or messages about offers. You can say no to offers and still use Laboura.' },
  { where: 'body', from: 'Laboura\'s service providers (hosting, calling, SMS and WhatsApp, our bank) process data only on our instructions.', to: 'These companies work for Laboura and get only what their work needs: Amazon Web Services and Supabase (servers and storage, Mumbai), TeleCMI (calls and recording), Meta (WhatsApp), Google (maps, place search and app notifications), Apple and Expo (app notifications), our SMS company and our bank. Anthropic gets your question only if you say yes to the assistant.' },
  { where: 'body', from: '(for example WhatsApp, app notifications, and Anthropic for the assistant on the app\'s Contact page, if you say yes to it)', to: '(WhatsApp, Google maps and place search, app notifications, and Anthropic for the assistant on the app\'s Contact page, if you say yes to it)' },
  { where: 'body', paragraph: true, from: '15.6 **Rights:**', to: '15.6 **Your rights.** You and any person whose data we hold may ask to see, correct or erase it (except what the law makes us keep), take back a permission, and name someone to act for you. Use **Privacy** in the app, call Laboura, or write to the Grievance Officer, {{grievance}}. It is free. We answer within 30 days. If you are not satisfied, you can complain to the Data Protection Board of India.' },
  { where: 'body', from: 'We will send the new version to your contact person by SMS or WhatsApp and to your billing email.', to: 'We will show you the new version in the app and tell you by WhatsApp or SMS. It applies to you only after you accept it.' },
  { where: 'body', from: 'Notices to you go to your contact person\'s verified mobile and your billing email.', to: 'Notices to you go to the owner\'s mobile number (WhatsApp, SMS or the app), and to your billing email if you gave one. Notices to Laboura go to the Grievance Officer.' },
  { where: 'body', from: 'The courts in **Bengaluru, Karnataka** have jurisdiction.', to: 'The courts in **Bengaluru, Karnataka** have jurisdiction. Please write to the Grievance Officer first. This does not take away any right the law gives you to go to a consumer forum or another authority.' },
  { where: 'body', from: '## Signing by OTP', to: '## Accepting in the Laboura app' },
  { where: 'body', from: 'The contact person ticks each box, then enters the OTP sent to their verified mobile.', to: 'The owner ticks each box and taps **I agree**. No box is ticked for you.' },
  { where: 'body', from: '- ☐ **I agree to these terms** on behalf of the business, including the {{firstHireFee}} first hire paid now, the {{feePercent}}% fee{{gstWords}} for every later hire (or a first hire with the guarantee) paid at selection, the {{windowDays}}-day guarantee and its claim reasons, and the no-bypass rule.', to: '- ☐ **I agree to this agreement** for my business. This includes the two plans paid before an interview is fixed ({{firstHireFee}}{{gstWords}} for one interview with no replacement, or {{feePercent}}% of one month\'s pay{{gstWords}} with the {{windowDays}}-day guarantee), the claim reasons and the no-bypass rule.' },
  { where: 'body', from: '- ☐ **I have authority** to agree on the business\'s behalf (as owner, manager, HR or an authorised person).', to: '- ☐ **I am the owner** of this business, or I have the right to bind it.' },
  { where: 'body', from: 'for quality, service and resolving disputes.', to: 'to check quality and settle complaints. This is a separate permission. If you take it back, Laboura cannot connect calls for you.' },
  { where: 'body', from: 'A Laboura agent can read this agreement aloud on a recorded call before the OTP is entered.', to: 'A Laboura agent can read this agreement aloud on a recorded call before you agree.' },
];
