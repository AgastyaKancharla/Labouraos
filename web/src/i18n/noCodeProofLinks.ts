/* NO_CODE_PROOF (owner decision, 13 Dec 2026): the public link pages when there is no code box.
   The person opens the link; if Laboura does not yet have a WhatsApp "Hi" from the number the
   link went to, the page asks for one and waits. Plain words for a first-time smartphone user:
   short sentences, no "verify", no "OTP", no "proof".
   English only today (Master Guide rev 193). */
export const noCodeProofLinksEn = {
  'pub.gate.title': 'One small step',
  'pub.gate.intro': 'To open this page, send us the word Hi on WhatsApp. Send it from the phone number {phone}.',
  'pub.gate.introNoNumber': 'To open this page, send us the word Hi on WhatsApp. Send it from the phone number this link came to.',
  'pub.gate.step1': 'Press the green button below.',
  'pub.gate.step2': 'WhatsApp opens. Press Send.',
  'pub.gate.step3': 'Come back here. This page opens by itself.',
  'pub.gate.button': 'Send Hi on WhatsApp',
  'pub.gate.noNumberButton': 'Send Hi to the Laboura WhatsApp number.',
  'pub.gate.waiting': 'Waiting for your Hi…',
  'pub.gate.checkNow': 'I sent it. Check now',
  'pub.gate.noWhatsApp': 'No WhatsApp on this phone? Tell your Laboura agent. They will call you.',
  'pub.gate.tooManyTitle': 'This link cannot open here',
  'pub.gate.tooMany': 'This link was already opened on other phones. Please ask your Laboura agent to send you a new link.',
  'pub.gate.opening': 'Opening your page…',
  'pub.agreement.signNow': 'Sign the agreement',
  'pub.agreement.signNote': 'Press this when you have read the agreement, ticked the boxes and typed your name. It signs for you.',
  'pub.vac.confirmNow': 'Yes, these details are right',
  'pub.vac.confirmNote': 'Press this only if everything above is right.',
} as const;

/* Hindi, Kannada and Telugu: the words are not written yet. When a translator supplies them they go
   here, key by key (a missing key shows the English). They are not read by anything today, because
   the app is English only (a test fails if a screen file carries Kannada or Hindi letters, so the
   translated text will have to come from a data file the owner approves, not from a screen). */
export type LinkLanguage = 'hi' | 'kn' | 'te';
export const noCodeProofLinksPending: Record<LinkLanguage, Partial<Record<keyof typeof noCodeProofLinksEn, string>>> = {
  hi: {},
  kn: {},
  te: {},
};
