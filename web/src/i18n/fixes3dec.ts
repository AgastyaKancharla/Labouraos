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
  // Cancel or move an interview (item 18).
  'ca.ivChange.move': 'Move',
  'ca.ivChange.cancel': 'Cancel interview',
  'ca.ivChange.moveTitle': 'Move this interview',
  'ca.ivChange.cancelTitle': 'Cancel this interview',
  'ca.ivChange.newSlot': 'New slot',
  'ca.ivChange.pickSlot': 'Pick a slot',
  'ca.ivChange.walkInDay': 'Walk-in day',
  'ca.ivChange.reason': 'Reason (required)',
  'ca.ivChange.told': 'The candidate is told on WhatsApp, and the owner too if he already had the candidate\'s details.',
  'ca.ivChange.confirmMove': 'Move interview',
  'ca.ivChange.confirmCancel': 'Cancel interview',
  'ca.ivChange.moved': 'Moved. Both sides are being told.',
  'ca.ivChange.cancelled': 'Cancelled. No missed response is recorded for the candidate.',
  // "Details are wrong" on the vacancy page (item 19).
  'pub.vc.wrong': 'Details are wrong',
  'pub.vc.wrongTitle': 'What is wrong?',
  'pub.vc.wrongPlaceholder': 'For example: salary is ₹16,000, not ₹15,000',
  'pub.vc.wrongSend': 'Tell my agent',
  'pub.vc.wrongSent': 'Thank you. Your agent will call you to correct it. Do not confirm until it is right.',
  // WhatsApp tab: voice notes and photos (item 37).
  'wa.media.play': '▶ Play voice note',
  'wa.media.show': 'Show',
  'wa.media.openFile': 'Open file',
  'wa.media.photoAlt': 'Photo sent on WhatsApp',
  'wa.media.failed': 'Could not open it. Meta keeps media for 30 days; ask them to send it again.',
  // Help number on every public page (item 36).
  'legal.footer.help': 'Need help? Call or WhatsApp Laboura:',
  // Signed copy at the end of registration (item 12).
  'pub.copy.get': 'Download your signed copy',
  'pub.copy.open': 'Open your signed copy (tap Save as PDF to keep it)',
} as const;
