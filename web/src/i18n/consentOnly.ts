/**
 * Consent-only call-centre links (owner, 21 Dec 2026): a link sent from the call centre asks only for the terms
 * (no selfie, no ID check) while the CEO switch "Selfie and ID check on call-centre links" is Off. The payment
 * link is a second link. English only here; Kannada for the public page words is in knJobSeeker.ts and agent
 * words stay English (the same pattern as splitLinks.ts).
 */
export const consentOnlyEn = {
  'pub.stepOf2': 'Step {n} of 2 · {label}',
  'pub.open.introConsentOnly': '1 short step. Free: no payment.',
  'pub.open.introConsentPay': '2 short steps.',
  'pub.open.progressIntroConsentOnly': '{done} of {total} steps done. You won\'t be asked again.',
  'pub.open.step2Pay': '2. Pay ₹499',
  'pub.consent.paymentLinkHeading': 'This is your Laboura payment link.',
  'pub.open.step2PayAmt': '2. Pay ₹{amount}',
  'pub.open.step3PayAmt': '3. Pay ₹{amount}',
  'pub.consentOnly.title': 'Thank you. You\'re registered.',
  'pub.consentOnly.body': 'Our team will send you the payment link on WhatsApp.',
  'pub.consentOnly.help': 'Any doubts, or want an update? Reply to our WhatsApp message.',
  'reg.status.consentDoneNotPaid': '✓ {name} agreed to the terms. Send the ₹99 payment link.',
  'reg.status.sendNoteConsentOnly': 'Free registration: the terms only, no selfie and no ID check, no payment. On WhatsApp, with SMS as backup, valid 48 hours. The OTP always goes to their own number.',
  'reg.status.paymentLinkNoteConsentOnly': 'Payment link: it opens at the ₹99: the terms, a tick to agree, then UPI. If the terms are not agreed yet, it asks for them first, then the ₹99.',
  'reg.preview.noteConsentOnly': 'The registration link asks only for the terms and has no payment. The ₹499 comes on the payment link you send.',
} as const;
