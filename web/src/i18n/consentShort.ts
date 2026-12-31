/**
 * The short "In short" box at the top of the job seeker consent page (30 Dec 2026, after the owner played a customer:
 * "This is a very big page. What should I do here?"). Kannada is in knConsentShort.ts, Hindi in hiConsentShort.ts.
 *
 * Each line only repeats what the Job Seeker Terms already say (src/modules/legal/content): `what` clauses 1.1, 2.2 and 6.2;
 * the pay lines clauses 5.1, 5.6 and 5.7 and the "Your payment" box; `back` clauses 5.4 and 9.1; `noBack` clauses 7.1 and 7.2;
 * `data` Part B 1 and 5 and Part C 3 and 4; `now` Part B. Check them again when the terms change. No amount or number of
 * days is written here: the server sends them from Settings (`inShort` on the link's status).
 */
export const consentShortEn = {
  'pub.short.title': 'In short',
  'pub.short.what': 'We look for jobs that suit you and book interviews. The business decides whom to hire.',
  'pub.short.payFirst': 'Pay {first} now. Pay {second} only when your job is final: you and the business both agree. Total {fee}.',
  'pub.short.payFirstOnly': 'The full fee is {fee}. This link asks you to pay {first} now.',
  'pub.short.payFull': 'Pay {fee} now. That is the full fee.',
  'pub.short.payNothing': 'You pay nothing on this page. The fee is {fee}, paid later: all at once, or {first} first and {second} only when your job is final.',
  'pub.short.payNothingOnce': 'You pay nothing on this page. The fee is {fee}, paid once, later.',
  'pub.short.back': 'No job through us in {days} days? You get back everything you paid. The days start when your payment has reached us and your ID is checked.',
  'pub.short.noBack': 'No money back if you say no to a suitable job, do not answer an offer in {hours} hours, miss a booked interview, or find a job yourself. There are more reasons: read them below.',
  'pub.short.data': 'We use your details to find you work, and to call and message you about it. We never sell them.',
  'pub.short.now': 'Now: scroll down to the end. Tick the boxes you agree to. Press “{button}”.',
  'pub.short.official': 'This is only a short help. The full terms below are what you agree to.',
  'pub.short.progress': 'You are {percent}% there. Keep scrolling down.',
} as const;
