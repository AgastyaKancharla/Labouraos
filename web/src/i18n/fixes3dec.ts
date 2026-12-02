/* 3 Dec 2026 deep check of the WhatsApp messages: new and changed words. */

export const fixes3DecEn = {
  // Payout details page (item 28): the payout_details_link message opens it.
  'screen.P08-Payout': 'Where should we pay you?',
  'pub.payout.title': 'Where should we pay you?',
  'pub.payout.intro': 'Hi {name}, Laboura has money to pay you (a refund or a reward). Tell us where to send it. Use an account in your own name.',
  'pub.payout.introNoName': 'Laboura has money to pay you (a refund or a reward). Tell us where to send it. Use an account in your own name.',
  'pub.payout.method': 'How should we pay you?',
  'pub.payout.methodUpi': 'UPI ID (fastest)',
  'pub.payout.methodBank': 'Bank account',
  'pub.payout.upiLabel': 'Your UPI ID (for example name@okaxis)',
  'pub.payout.accountLabel': 'Account number',
  'pub.payout.ifscLabel': 'IFSC code (11 letters and numbers, on your passbook)',
  'pub.payout.fillFirst': 'Fill in your UPI ID, or your account number and IFSC, first.',
  'pub.payout.send': 'Send code to save',
  'pub.payout.hint': 'Type the code we sent to save these details.',
  'pub.payout.saving': 'Saving…',
  'pub.payout.saved': 'Saved. We will pay to {value}.',
  'pub.payout.savedNote': 'Laboura checks the name on the account before paying. We will message you when the money is sent.',
  'pub.payout.safe': 'Only Laboura’s finance team can see these details. Never share an OTP or PIN with anyone who calls you.',
} as const;
