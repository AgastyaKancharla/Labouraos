/**
 * Two links for a job seeker (owner, 20 Dec 2026): the free registration link (consent, selfie, ID check) and the
 * payment link the agent sends by hand when a job is found. Kannada for the public page words in knJobSeeker.ts.
 */
export const splitLinksEn = {
  'pub.stepOf3': 'Step {n} of 3 · {label}',
  'pub.open.introFree': '3 short steps. Free: no payment.',
  'pub.open.progressIntroFree': '{done} of 3 steps done. You won\'t be asked again.',
  'pub.open.step3Id': '3. Check your ID',
  'pub.regDone.title': 'Your registration is successful',
  'pub.regDone.body': 'Our team is now finding a job for you. We will contact you as soon as we find one.',
  'pub.regDone.help': 'Any doubts, or want an update? Reply to our WhatsApp message.',
  'reg.status.sendPaymentLink': 'Send payment link',
  'reg.status.paymentLinkSent': 'Payment link sent to {phone} · valid until {until}',
  'reg.status.paymentLinkNote': 'Send it when a job is found for {name}. It opens at the ₹499: the terms, a tick to agree, then UPI.',
  'reg.status.paymentLinkWaiting': 'Consent and the selfie come first: send the registration link.',
  'reg.status.registeredNotPaid': '✓ {name} is registered (consent, selfie and ID check done). Send the payment link when a job is found.',
  'reg.status.sendNoteFree': 'Free registration: consent, selfie and ID check, no payment. On WhatsApp, with SMS as backup, valid 48 hours. The OTP always goes to their own number.',
  'reg.preview.noteFree': 'The registration link has no payment. The ₹499 comes on the payment link you send when a job is found.',
} as const;
