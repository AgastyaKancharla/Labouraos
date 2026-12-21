/**
 * Job seeker fixes from the scenario test (21 Dec 2026). English is the source; the five other
 * languages have the same keys and {slots} (jsfix.hi/kn/te/ta/ml.ts).
 */
export const jsfixEn = {
  // Problem 2: one hit ends the refund, not his 30 days.
  'jsfix.stillFindingTitle': "We're still finding you a job",
  'jsfix.refundEnded': 'Your 30 days run until {date}. Your {amount} refund no longer applies.',
  'jsfix.refundEndedShort': 'Your {amount} refund no longer applies.',
  // Problem 5: he says he paid — "Checking your payment", never "Pay ₹499" again.
  'jsfix.checkingTitle': 'Checking your payment',
  'jsfix.checkingBody': 'You told us you paid. We are matching it with the bank. This can take up to 1 working day. We will message you when it is confirmed. Please do not pay again.',
  'jsfix.seePayment': 'See my payment',
};
