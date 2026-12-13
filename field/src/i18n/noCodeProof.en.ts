/**
 * NO_CODE_PROOF (owner decision, 13 Dec 2026): Laboura Field when a number is proved by a WhatsApp
 * "Hi", not a code. Shown only while the server says the setting is on. Honest words: nothing here
 * says "code" or "OTP" for a proof that was not a code, and the agent never ticks for the person.
 */
export const noCodeProofEn = {
  'proof.openWhatsapp': 'Laboura WhatsApp: {number} (tap to open)',
  'proof.askHi': 'Ask them to send "Hi" to the Laboura WhatsApp number from {number}.',
  'proof.linkGoesTo': 'The link goes to {number}.',
  'proof.check': 'Check',
  'proof.autoRefresh': 'This checks again by itself every few seconds.',
  'proof.stopped': 'Stopped checking. Press Check when they have sent it.',
  'proof.notYet': 'Not yet: no WhatsApp message from this number.',
  'proof.error': 'Could not check right now. Try again.',
  'proof.green': 'Number proved: WhatsApp message received {time}',
  'proof.paper': 'No WhatsApp on this phone? Do not register them here. Use the paper form and tell your Team Lead.',
  'proof.needNumber': 'Type the mobile number first.',
  'proof.needWhatsApp': 'Type their WhatsApp number first.',
  'proof.change': 'Change number',
  'proof.whatsappSame': 'Yes, this is also their WhatsApp number',
  'proof.checkMobileHint': 'Do this last. Ask them to send "Hi" to the Laboura WhatsApp. Never ask for a code, and never tick anything for them.',
  'proof.noTick': 'They prove their own number by sending Hi, and give consent themselves on their own phone. You can never tick it for them.',
  'proof.verifyBelow': 'Prove the mobile number first (section 8).',
  'proof.expired': 'The proof is no longer valid. Prove the number again: everything you typed is kept.',
  'vacProof.title': 'Confirm on a recorded call',
  'vacProof.help': 'Call the owner from Laboura Field (the call is recorded). Read the details out loud. Save only when they have said yes on the call.',
  'vacProof.script': 'Read this out: We have this job: {details}. Is this right? Please say yes if you confirm.',
  'vacProof.note': 'Your note about the call',
  'vacProof.noteHint': 'What did they say? A few words.',
  'vacProof.save': 'Save: they confirmed on the call',
  'vacProof.needCall': 'Needs your own answered call to this business, made after the last change to this vacancy.',
  'vacProof.noteTooShort': 'Write a short note about what they said (at least 5 letters).',
} as const;
