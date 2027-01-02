import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { LeadKind, ReferralLeadsAnswer } from '@/api/types';
import { v3bQueryKeys, type EarningsAnswer, type ReferralStage, type ReferralTrack } from '@/api/v3b';
import { useMe as useAccount } from '../state/session';
import { asLoad, line, useAct, type Act, type Line, type Load, type Words } from './core';
import { switchOf, useFlags } from './useFlags';
import { useFormOptions } from './useRegister';
import { useHome } from './useSeeker';
import { mobileOf } from './useSignIn';

/** What one person earns (the CEO's number on the server). Null until it is there: then the sentence goes without an amount. */
export function useReward(): number | null {
  return useFormOptions().data?.referral?.rewardPaise ?? null;
}

const STAGES: Readonly<Record<ReferralStage, string>> = { lead_sent: 'We will call them', registered: 'Signed up', paid: 'Applied', interview: 'Interview', joined: 'Joined', not_joined: 'Did not join' };
export const personStage = (stage: ReferralStage): Line => line(STAGES[stage]);

export interface LeadTyped {
  name: string;
  phone: string;
  kind: LeadKind | null;
  area: string;
  /** "This person agreed that Laboura can call them." Never ticked beforehand. */
  agreed: boolean;
}

/** What is wrong with a number before it is sent; null when nothing is. */
export function leadMissing(d: LeadTyped, ownPhone: string | null): Line | null {
  const name = d.name.trim().replace(/\s+/g, ' ');
  const phone = mobileOf(d.phone);
  if (name.length < 2 || name.length > 80 || /\d{5,}/.test(name.replace(/[\s-]/g, '')) || (d.kind === 'job_seeker' && /\d/.test(name))) return line('Type their name, without numbers in it.');
  if (!phone) return line('Type their 10-digit mobile number.');
  if (ownPhone && mobileOf(ownPhone) === phone) return line('This is your own number. Type the number of the person you are referring.');
  return d.agreed ? null : line('Tick that this person agreed that Laboura can call them.');
}

const LEAD_WORDS: Words = {
  NOT_IMPLEMENTED: 'We do not take numbers in the app now. Share your link instead.',
  NOT_ALLOWED: 'You can send a number after your four checks are done.',
  LIMIT_REACHED: 'You sent many numbers today. Try again tomorrow, or share your link.',
  PHONE_INVALID: 'Type their 10-digit mobile number.',
};

/** Everything of a referral partner (R03, R10 to R15). Terms, photo, ID and UPI are in `usePartnerSteps`. */
export function useReferral(profileId: string) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { me } = useAccount();
  const flags = useFlags();
  const ready = profileId !== '';
  const home = useHome(profileId, 'referral_partner');
  const people: Load<ReferralTrack[]> = asLoad<ReferralTrack[]>(useQuery({ queryKey: v3bQueryKeys.referrals(profileId), queryFn: () => api.referrals(profileId), enabled: ready }), { ready });
  const earnings: Load<EarningsAnswer> = asLoad<EarningsAnswer>(useQuery({ queryKey: v3bQueryKeys.earnings(profileId), queryFn: () => api.earnings(profileId), enabled: ready }), { ready });
  const on = switchOf(flags, 'sendLead');
  const leadsQuery = useQuery({ queryKey: queryKeys.referralLeads(profileId), queryFn: () => api.referralLeads(profileId), enabled: ready && on === true });
  const leads: Load<ReferralLeadsAnswer> = asLoad<ReferralLeadsAnswer>(leadsQuery, { on, ready, reason: 'We do not take numbers in the app now. Share your link instead.' });
  const h = home.data;
  const s = h?.steps;
  const checksLeft = s ? [s.terms, s.selfie, s.idCheck, s.upi].filter((x) => x !== 'done').length : null;
  const sendLead: Act<[typed: LeadTyped], { leadId: string; stage: string }> = useAct(
    async (d: LeadTyped) => {
      if (leadMissing(d, me?.phone ?? null)) throw new Error('something is missing');
      return api.sendReferralLead(profileId, { name: d.name.trim().replace(/\s+/g, ' '), phone: mobileOf(d.phone), personAgreed: true, ...(d.kind ? { kind: d.kind } : {}), ...(d.area.trim() ? { area: d.area.trim() } : {}) });
    },
    { words: LEAD_WORDS, after: () => [queryKeys.referralLeads(profileId), v3bQueryKeys.referrals(profileId)].forEach((queryKey) => void client.invalidateQueries({ queryKey })) },
  );
  return {
    home,
    people,
    earnings,
    leads,
    /** Sharing works at once, before any check. */
    share: h ? { code: h.code, link: h.shareLink, text: h.shareText ?? null } : null,
    /** "Finish {n} short checks to get your money" → R16. Null: not known yet. */
    checksLeft,
    /** R11's second way: shown only when it can really be used. */
    canSendNumber: leads.available && leads.data?.open === true && checksLeft === 0 && h?.paused !== true,
    paused: h?.paused === true,
    /** Due and approved together: "coming". */
    comingPaise: h ? h.money.duePaise + h.money.approvedPaise : null,
    missing: (d: LeadTyped) => leadMissing(d, me?.phone ?? null),
    sendLead,
  };
}
