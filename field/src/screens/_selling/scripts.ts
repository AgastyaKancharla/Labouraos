/**
 * "Read this to them" texts for the field agent, in English (English only,
 * Master Guide rev 193). The consent wording is the same as the call agent's
 * (web CA08); the pitch is FA14.
 */
export const JOB_SEEKER_CONSENT_SCRIPT = '“This call is recorded. Laboura uses your details only to find you a job. Businesses see your first name, photo, age and experience — never your phone number. We check your ID and keep only the result, never your Aadhaar number. We send job updates by SMS and WhatsApp.\n\nYou’ll get one link. On it you tick these permissions yourself, take a selfie, pay ₹499 and then check your ID. Your 30 days start only after your government ID is verified. If we don’t offer you a suitable job within those 30 days, you get your ₹499 back. If you turn down a suitable offer or stop answering, the guarantee ends.”';

/**
 * FA14 — "Explain Laboura" in four lines. Every number comes from Settings (3 Dec 2026: the ₹499
 * first hire, or the percentage with the guarantee; every later hire the percentage). GST is said
 * only when it is on.
 */
export function pitchLines(
  feePercent: number,
  gstPercent: number,
  replacements = 2,
  guaranteeDays = 60,
  firstHire: { feePaise?: number | null; refundDays?: number } = {},
): string[] {
  const gst = gstPercent > 0 ? ` + ${gstPercent}% GST` : '';
  const fh = typeof firstHire.feePaise === 'number' ? `₹${(firstHire.feePaise / 100).toLocaleString('en-IN')}` : 'a small first-hire fee';
  return [
    'We send you verified staff — ID-checked, with a photo and experience.',
    `Your first hire is ${fh}, for one person, with no replacement. Nobody selected within ${firstHire.refundDays ?? 15} days? The ${fh} comes back.`,
    `Or take the guarantee: ${feePercent}% of their first month’s salary${gst}. If they leave within ${guaranteeDays} days, we replace them free, up to ${replacements} times.`,
    `Every hire after the first is ${feePercent}%${gst}, with the guarantee.`,
  ];
}
