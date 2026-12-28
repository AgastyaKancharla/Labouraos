import { formatINR } from '../../../lib/format/money';

/**
 * "Read this to them" scripts, in English (English only, Master Guide rev
 * 193). Wording from the approved designs CA08, CA13 and CA15.
 *
 * Every fee, percentage and period comes from Settings (the current
 * PricingPolicy, sent by GET /screens/call-registration/options as
 * `scriptTerms`) — never written here — so a change in Settings changes what
 * the agent reads out. A Manager never receives rupee figures (money
 * visibility), so for them the amounts are named in words instead.
 */
/** The PricingPolicy values the scripts read out. Rupee amounts are absent for Managers. */
export interface ScriptTerms {
  /** The CEO switch `registration_selfie_id`: false = no selfie and no ID check, so the script has no such steps. */
  registrationSelfieId?: boolean;
  activationFeePaise?: number | null;
  referralPayoutPaise?: number | null;
  placementFeePercent: number;
  gstPercent: number;
  jobSeekerGuaranteeDays: number;
  replacementWindowDays: number;
  maxFreeReplacements: number;
  noBypassMonths: number;
  noBypassPenaltyPercent: number;
  /** 3 Dec 2026: the ₹499 first hire (business agreement 1.3). A Manager gets no rupee figure: named in words. */
  firstHireFeePaise?: number | null;
  firstHireRefundDays?: number;
  firstHireRefundTurnDowns?: number;
}

function rupees(paise: number | null | undefined): string | null {
  return typeof paise === 'number' && Number.isInteger(paise) ? formatINR(paise) : null;
}

export function jobSeekerConsentScript(terms: ScriptTerms): string {
  const fee = rupees(terms.activationFeePaise);
  const days = terms.jobSeekerGuaranteeDays;
  return `“This call is recorded. Laboura uses your details only to find you a job. Businesses see your first name, photo, age and experience — never your phone number. We check your ID and keep only the result, never your Aadhaar number. We send job updates by SMS and WhatsApp.\n\nYou’ll get one link. On it you tick these permissions yourself, take a selfie, pay ${fee ?? 'the registration fee'} and then check your ID. Your ${days} days start only after your government ID is verified. If we don’t offer you a suitable job within those ${days} days, you get ${fee ? `your ${fee}` : 'the fee'} back. If you turn down a suitable offer or stop answering, the guarantee ends.”`;
}

/**
 * 3 Dec 2026 (owner, business agreement 1.3–1.4): the ₹499 first hire, or 15% with the guarantee for
 * the first hire; every later hire 15%. A shop is checked from the owner's selfie and shop photo in
 * the link (no visit, rev 211 B5); a household still gets a field agent's visit.
 *
 * @deprecated 20 Dec 2026: the "What to tell them" box (`AgentScriptBox`, texts in `i18n/agentScripts.ts`) replaces this on CA13 and
 * CA13b. Kept only because CA13b's agreement preview reads it.
 */
export function businessScript(terms: ScriptTerms, options: { household?: boolean; checkRequired?: boolean } = {}): string {
  const fee = terms.placementFeePercent;
  const gst = terms.gstPercent > 0 ? ` plus ${terms.gstPercent}% GST` : '';
  const window = terms.replacementWindowDays;
  const times = terms.maxFreeReplacements;
  const months = terms.noBypassMonths;
  const bypass = Math.round(fee * (100 + terms.noBypassPenaltyPercent)) / 100;
  const firstHire = rupees(terms.firstHireFeePaise) ?? 'the first-hire fee';
  const days = terms.firstHireRefundDays ?? 15;
  const turnDowns = terms.firstHireRefundTurnDowns ?? 2;
  // 27 Dec 2026: with the business check off nothing is said about a visit or a check.
  const check = options.checkRequired === false
    ? 'No visit is needed.'
    : options.household
      ? 'A field agent will visit your home before we send candidates.'
      : 'We check your business from those photos, so no visit is needed.';
  return `“This call is recorded. Laboura sends you verified, ID-checked candidates. As per company policy, your first hire is ${firstHire}, paid after you sign the agreement. It covers one person, with no replacement. If nobody is selected within ${days} days, you get the ${firstHire} back, unless you turn down ${turnDowns} suitable people. Or you can choose the guarantee for your first hire: ${fee}% of their first month’s salary${gst}. If they leave within ${window} days, we replace them free, up to ${times} times. Every hire after the first is ${fee}%${gst}, with the guarantee. If you hire someone we introduced without going through Laboura within ${months} months, you pay ${bypass}% of their first month’s salary.\n\nYou’ll get one link: ${options.household ? 'read the agreement' : 'take a selfie and a photo of your shop, read the agreement'} and agree to it by OTP, then pay ${firstHire}. ${check}”`;
}

export function referralScript(terms: ScriptTerms): string {
  const reward = rupees(terms.referralPayoutPaise);
  return `“This call is recorded. When someone you send to Laboura joins a job, you get ${reward ?? 'the referral reward'} by UPI — not when they register or pay. You’ll get a Partner ID by SMS; people you send should mention it. You’ll also get one link: agree to the terms, take a selfie, check your ID and add your UPI ID.”`;
}
