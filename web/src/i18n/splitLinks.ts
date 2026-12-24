/**
 * Two links for a job seeker (owner, 20 Dec 2026): the free registration link (consent, selfie, ID check) and the
 * payment link the agent sends by hand when a job is found. Owner, 21 Dec 2026: both buttons side by side from the
 * start; a payment link sent before consent and the selfie takes him through them first, then the ₹499.
 * Kannada for the public page words in knJobSeeker.ts.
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
  'reg.links.done': 'Paid. No link to send.',
  'reg.status.sendFirstPaymentLink': 'Send ₹99 payment link',
  'reg.status.sendBalanceLink': '₹400 balance',
  'reg.balance.hint': 'He paid the ₹99. Send the ₹400 balance when the job is finalised: the interview is done and both sides agree.',
  'reg.copyLink': 'Copy link',
  'reg.copyLink.copied': 'Copied',
  'reg.copyLink.hint': 'Nothing was sent. Ask them to send "Hi" on WhatsApp, then paste this in the chat.',
  'reg.copyLink.failed': 'The link could not be made. Try again.',
  'reg.status.paymentLinkSent': 'Payment link sent to {phone} · valid until {until}',
  'reg.status.paymentLinkNote': 'Payment link: it opens at the ₹99: the terms, a tick to agree, then UPI. If consent and the selfie are not done yet, it takes {name} through them first, then the ₹99.',
  'reg.status.registeredNotPaid': '✓ {name} is registered (consent, selfie and ID check done). Send the ₹99 payment link.',
  'reg.status.sendNoteFree': 'Free registration: consent, selfie and ID check, no payment. On WhatsApp, with SMS as backup, valid 48 hours. The OTP always goes to their own number.',
  'reg.preview.noteFree': 'The registration link has no payment. The ₹499 comes on the payment link you send when a job is found. If consent and the selfie are not done yet, the payment link does them first, then the ₹499.',
} as const;
