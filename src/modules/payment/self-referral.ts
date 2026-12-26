import { parseIndianMobile } from '../../common/phone/indian-mobile';

/**
 * "You never earn for referring yourself" (partner terms 3.4). Partner test, 21 Dec 2026: a partner
 * registered his second SIM as a job seeker with his own code and was paid. The registration only
 * compared the partner's main phone; now the referral payout is compared against EVERY number we know
 * for the partner (main phone, WhatsApp number, the app account that holds his partner profile, his
 * business's phones for a business partner) and his payout UPI ID / bank account (any the referred
 * person gave for refunds), and the full name. A match never pays by itself and never cancels money:
 * it raises the `payout_self_referral` flag (Finance / CEO decide "genuine" or "fraud") and the payout
 * waits until it is closed as genuine.
 *
 * Not caught (said to the owner): a second SIM in another person's name with other payout details.
 */
export type SelfReferralReason = 'same_phone' | 'same_payout_account' | 'same_name';

export interface SelfReferralPartner {
  name: string | null;
  phones: Array<string | null | undefined>;
  payoutHashes: string[];
}

export interface SelfReferralSeeker {
  name: string | null;
  phones: Array<string | null | undefined>;
  payoutHashes: string[];
}

/** Lower case, dots as spaces, single spaces ("R.K. Ravi" = "r k  ravi"). */
function normalisedName(value: string | null | undefined): string {
  return (value ?? '').toLocaleLowerCase('en-IN').replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

function mobiles(values: Array<string | null | undefined>): Set<string> {
  const out = new Set<string>();
  for (const v of values) {
    const parsed = parseIndianMobile(v ?? '');
    if (parsed) out.add(parsed);
  }
  return out;
}

/** Why this payout may be the partner paying himself (empty: nothing found). */
export function selfReferralReasons(partner: SelfReferralPartner, seeker: SelfReferralSeeker): SelfReferralReason[] {
  const reasons: SelfReferralReason[] = [];
  const partnerPhones = mobiles(partner.phones);
  if ([...mobiles(seeker.phones)].some((p) => partnerPhones.has(p))) reasons.push('same_phone');
  const partnerHashes = new Set(partner.payoutHashes.filter(Boolean));
  if (seeker.payoutHashes.some((h) => h && partnerHashes.has(h))) reasons.push('same_payout_account');
  // A full name (two words or more): a single first name is far too common to mean anything.
  const a = normalisedName(partner.name);
  const b = normalisedName(seeker.name);
  if (a && a === b && a.includes(' ')) reasons.push('same_name');
  return reasons;
}

export const SELF_REFERRAL_FLAG = 'payout_self_referral';

/** Plain words for Finance's screen and the refusal. */
export const SELF_REFERRAL_REASON_WORDS: Record<SelfReferralReason, string> = {
  same_phone: "the referred person's phone is one of the partner's numbers",
  same_payout_account: "the referred person's UPI ID or bank account is the partner's",
  same_name: 'the referred person has the same full name as the partner',
};
