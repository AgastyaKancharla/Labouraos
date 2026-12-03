/* P08-Payout (WhatsApp deep check item 28, 3 Dec 2026): the page the `payout_details_link`
   WhatsApp opens. A job seeker (refunds, rewards), a business (refunds) or a partner adds where
   Laboura sends money: a UPI ID or a bank account, confirmed with the code sent to their number. */
export const payoutEn = {
  'screen.P08-Payout': 'Where should we send your money?',
  'pub.payout.title': 'Where should we send your money?',
  'pub.payout.hello': 'Hello {name}.',
  'pub.payout.intro': 'Laboura sends refunds and rewards here. It must be in your own name: it is checked against your name before any money is sent.',
  'pub.payout.sendToSave': 'Send code to save',
  'pub.payout.codeSaves': 'Typing the code saves your details.',
  'pub.payout.saving': 'Saving…',
  'pub.payout.fillFirst': 'Enter your UPI ID or bank account first.',
  'pub.payout.savedTitle': 'Details saved',
  'pub.payout.savedBody': 'We will send money to {value}. The name on this account is checked before the first payment; your Laboura agent will call you if anything is wrong.',
  'pub.payout.mismatch': "The name on this account doesn't match the name we have. Laboura's Finance team will check it, and your agent will call you.",
  'pub.payout.waiting': 'For your safety, new or changed details start working after a short waiting time.',
} as const;
