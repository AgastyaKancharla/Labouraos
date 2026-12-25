/** What each kind of payment is called in the connected app. */
const KIND_WORDS: Record<string, string> = {
  job_seeker_fee: 'Interview fee',
  first_hire: 'First hire fee',
  position_fee: 'Interview fee for a position',
  placement_fee: 'Hiring fee',
  guarantee_upgrade: 'Guarantee added',
  replacement_upgrade: 'Replacement salary difference',
};

/** What a payment was for. A kind this app does not know is never shown raw. */
export function paymentWords(kind: string): string {
  return KIND_WORDS[kind] ?? 'Payment to Laboura';
}
