import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { CustomerAccount, LegalHomeStatus, ProfileSummary, ReferralHome, StepState } from '@/api/types';
import { t2 } from '../i18n';
import { formatDayIst } from '../i18n/format';
import { useNav } from '../nav';
import { NOTE_FG, Note, Txt } from '../ui';
import { useMyProfile } from './accountParts';

/**
 * Parts shared by the connected referral partner screens (refer, payouts, ready to be paid).
 * Everything here shows only what Laboura's server answered.
 */

// ------------------------------------------------------------------ the partner's own home

export interface Partner {
  account: CustomerAccount | null;
  /** The signed-in person's partner profile; null while loading and when there is none. */
  profile: ProfileSummary | null;
  /** The server's home answer for it; null until it has loaded. */
  home: (ReferralHome & { legal?: LegalHomeStatus | null }) | null;
  /** The account or the home could not be loaded. */
  error: unknown;
  retry: () => void;
}

/** The partner's profile and the server's home answer for it (GET /me/profiles/:id/home). */
export function usePartner(): Partner {
  const api = useCustomerApi();
  const mine = useMyProfile('referral_partner');
  const profileId = mine.profile?.id ?? '';
  const query = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const home = query.data?.kind === 'referral_partner' ? query.data : null;
  const error: unknown = mine.error ?? (query.isError || (query.data && !home) ? (query.error ?? new Error('not a partner home')) : null);
  return {
    account: mine.account,
    profile: mine.profile,
    home,
    error,
    retry: () => {
      if (mine.error) mine.retry();
      else void query.refetch();
    },
  };
}

// ------------------------------------------------------------------ the four checks

export type CheckKey = keyof ReferralHome['steps'];

export interface PartnerCheck {
  key: CheckKey;
  title: string;
  why: string;
  state: StepState;
}

const CHECKS: readonly { key: CheckKey; title: string; why: string }[] = [
  { key: 'terms', title: 'Partner terms', why: 'Your yes to the partner terms' },
  { key: 'selfie', title: 'Your photo', why: 'A photo of you, taken live' },
  { key: 'idCheck', title: 'ID check', why: 'So Laboura pays the right person' },
  { key: 'upi', title: 'Payout details', why: 'The UPI ID or bank account Laboura pays to' },
];

/** The four checks before a partner can be paid, each with the state the server reports. */
export function partnerChecks(home: ReferralHome): PartnerCheck[] {
  return CHECKS.map((check) => ({ ...check, state: home.steps[check.key] }));
}

/** How many of the four checks the server reports as done. */
export function checksDone(home: ReferralHome): number {
  return partnerChecks(home).filter((check) => check.state === 'done').length;
}

/** The reward for one person who joins a job, as the server's home answer gives it; null when it gives none. */
export function rewardOf(home: ReferralHome | null): number | null {
  const paise = home?.money.rewardPaise;
  return typeof paise === 'number' && paise > 0 ? paise : null;
}

// ------------------------------------------------------------------ dates and money words

/** "Wed 2 Dec" (India time) for a time the server sent; null when it sent none or it cannot be read. */
export function dayOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return Number.isNaN(new Date(iso).getTime()) ? null : formatDayIst(iso);
}

/** Where a reward stands, from the server's status, in plain words. */
export function rewardWords(status: 'due' | 'approved' | 'paid', paidAt: string | null, referenceLast4: string | null): string {
  if (status === 'approved') return t2('Approved, payment on its way');
  if (status === 'paid') {
    const day = dayOf(paidAt);
    return [day ? t2('Paid {day}', { day }) : t2('Paid'), referenceLast4 ? t2('ref …{last4}', { last4: referenceLast4 }) : null].filter(Boolean).join(' · ');
  }
  return t2('Waiting for Laboura to approve');
}

// ------------------------------------------------------------------ shared notes

export const PAUSED_TEXT = 'Your partner account is paused. New referrals are not taken for now. Money you already earned is still paid.';

/** Payout details are never typed in the app (they need a code to the number): the way on is a call with the team. */
export const PAYOUT_CALL_TEXT = "To add or change your payout details, ask Laboura's team for a call.";

/** The partner terms, the photo and the ID check can be done in the app; true while one of them is left. */
export function checksLeftHere(home: ReferralHome): boolean {
  const s = home.steps;
  return s.terms !== 'done' || s.selfie !== 'done' || s.idCheck !== 'done';
}

/** A message that opens the real Help screen when tapped. */
export function HelpNote({ tone, text, testID }: { tone: 'warn' | 'info' | 'bad'; text: string; testID: string }) {
  const nav = useNav();
  return (
    <Note tone={tone} onPress={() => nav.go('X2Help')}>
      <Txt v="note" color={NOTE_FG[tone]} testID={testID}>
        {t2('{problem} Tap here to open Help.', { problem: t2(text) })}
      </Txt>
    </Note>
  );
}
