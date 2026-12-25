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
    to: "**Both plans are paid in full before the interview is fixed**, by UPI to Laboura's company account. If the person does not come, one more interview for that position is free.",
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
- **After the interview** you and the person each say Selected or Not selected. Selected closes the position. Until you answer, you cannot open the next person for it. If the two answers differ, Laboura checks with both first.`,
  },
  { where: 'body', paragraph: true, from: '7.0A **Your first hire with the guarantee.**', to: '7.0A **Before your first payment** in the app, Laboura makes sure that your shop is real: a live photo taken at the shop, with the phone\'s location, and its place on Google Maps. If that does not work, Laboura calls you.' },
  { where: 'body', from: 'and for a first hire with the guarantee, you pay', to: 'and hired outside the app, you pay' },
  { where: 'body', from: '7.3 Apart from the {{firstHireFee}} for your first hire (clause 7.0), there is', to: '7.3 For positions filled outside the app there is' },
  { where: 'body', from: '8.1 **When:** as soon as you select a candidate, Laboura sends', to: '8.1 **When:** for a position filled in the app, before the interview is fixed (clause 7.0). For any other hire, as soon as you select a candidate, Laboura sends' },
  { where: 'body', from: 'A {{firstHireFee}} first hire (clause 7.0) has no replacement and no refund, unless you add the guarantee while that worker is still with you (clause 7.0A).', to: 'The {{firstHireFee}} plan (clause 7.0) has no replacement.' },
];
