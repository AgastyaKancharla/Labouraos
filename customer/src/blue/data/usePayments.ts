import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { MoneyBackView } from '@/api/blue';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome, PaymentsView } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { tokenFromLink } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { PartnerPayout } from '@/verify/types';
import { asLoad, line, toLoad, useAct, type Act, type Line, type Load } from './core';
import { stepProblem } from './useLink';
import { useFlags } from './useFlags';
import { RESEND_AFTER_MS } from './useSignIn';

const KINDS: Readonly<Record<string, string>> = {
  job_seeker_fee: 'Registration fee', first_hire: 'First hire fee', position_fee: 'Fee for a position', placement_fee: 'Hiring fee', guarantee_upgrade: 'Replacement added', replacement_upgrade: 'Higher pay of a replacement',
};
/** What a payment was for. A kind this app does not know is never shown raw. */
export const paymentLine = (kind: string): Line => line(KINDS[kind] ?? 'Payment to Laboura');

/** Money due, paid (with receipt and invoice pages) and given back (J50, J51, B36, B37). For a business only the owner: give '' for anyone else. */
export function usePayments(profileId: string): Load<PaymentsView> {
  const api = useCustomerApi();
  return asLoad<PaymentsView>(useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: profileId !== '' }), { ready: profileId !== '' });
}

export type MoneyBack =
  /** Asked: our team checks it. */
  | { state: 'asked'; amountPaise: number; dueOn: string | null }
  /** The 30 days are over with no job: it can be asked for. */
  | { state: 'due'; amountPaise: number; dueOn: string | null }
  | { state: 'being_sent'; amountPaise: number; dueOn: string | null }
  | { state: 'paid'; amountPaise: number; on: string | null; last4: string | null }
  | { state: 'not_owed' };

/** Where the job seeker's money back stands (J10f, J40, J41). Null: nothing is to come back. Dates only when the server has them. */
export function moneyBack(home: JobSeekerHome | null, payments: PaymentsView | null): MoneyBack | null {
  const r = home?.refund;
  if (!r) return null;
  const sent = payments?.refunds.find((x) => x.status === 'paid') ?? null;
  const amountPaise = sent?.amountPaise ?? payments?.refunds[0]?.amountPaise ?? home.money?.paidPaise ?? r.amountPaise;
  if (r.status === 'not_eligible') return { state: 'not_owed' };
  if (r.status === 'paid') return { state: 'paid', amountPaise, on: sent?.paidAt ?? null, last4: sent?.referenceLast4 ?? null };
  return { state: r.status === 'due' ? 'due' : 'being_sent', amountPaise, dueOn: r.dueOn };
}

/** The same from the server's own answer (`appRequests`, contract §30.7). */
export function moneyBackOf(v: MoneyBackView): MoneyBack | null {
  const dueOn = v.guaranteeEndsAt;
  switch (v.state) {
    case 'not_due':
      return null;
    case 'can_ask':
      return { state: 'due', amountPaise: v.amountPaise, dueOn };
    case 'asked':
      return { state: 'asked', amountPaise: v.amountPaise, dueOn };
    case 'checking':
      return { state: 'being_sent', amountPaise: v.amountPaise, dueOn };
    case 'sent':
      return { state: 'paid', amountPaise: v.amountPaise, on: v.sentAt, last4: v.reference?.slice(-4) ?? null };
    case 'not_owed':
      return { state: 'not_owed' };
  }
}

export interface MoneyBackNow extends Load<MoneyBack | null> {
  /** True: the button asks the server. False with `data.state` 'due': a chat message is the way (`useTeamMessage`). */
  canAsk: boolean;
  /** The ID check comes first (J26): that is why it cannot be asked yet. */
  idFirst: boolean;
  /** Where it will be sent, masked by the server; null: fill J52 first. */
  sentTo: { masked: string; /** A new one is used only from this time on. */ from: string | null } | null;
  ask: Act<[], void>;
}

/** Money back after the 30 days (J40, J41). */
export function useMoneyBack(profileId: string, home: JobSeekerHome | null): MoneyBackNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { flags } = useFlags();
  const own = flags.appRequests;
  const queryKey = ['money-back', profileId] as const;
  const query = useQuery({ queryKey, queryFn: () => api.moneyBack(profileId), enabled: own && profileId !== '' });
  const payments = usePayments(own ? '' : profileId);
  const ask = useAct(async () => void client.setQueryData(queryKey, await api.askMoneyBack(profileId)), { after: () => void client.invalidateQueries({ queryKey: queryKeys.home(profileId) }) });
  if (!own) {
    const { data, ...rest } = payments;
    return { ...rest, data: moneyBack(home, data), canAsk: false, idFirst: false, sentTo: null, ask };
  }
  const v = query.data;
  return { ...toLoad(query, moneyBackOf, { ready: profileId !== '' }), canAsk: v?.canAsk === true, idFirst: v?.why === 'id_not_checked', sentTo: v?.sentTo ? { masked: v.sentTo.masked, from: v.sentTo.activeFrom } : null, ask };
}

const UPI = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
/** What was typed as the server takes it; null while it is not complete. */
export const upiOf = (typed: string): PartnerPayout | null => (UPI.test(typed.trim()) ? { method: 'upi', upiId: typed.trim() } : null);
export function bankOf(account: string, ifsc: string): PartnerPayout | null {
  const [number, code] = [account.replace(/\s/g, ''), ifsc.trim().toUpperCase()];
  return /^\d{9,18}$/.test(number) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(code) ? { method: 'bank', accountNumber: number, ifsc: code } : null;
}

export interface PayoutForm {
  /** A code goes to the person's own WhatsApp, also when signing in is by PIN. */
  sendCode: Act<[], void>;
  asked: boolean;
  resendAt: number | null;
  /** Used 48 hours later. Answers the masked copy; nothing typed is kept on the phone. */
  save: Act<[code: string, details: PartnerPayout], { maskedValue: string; status: string }>;
}

/** Where money is sent to (J52, and a partner's change in R16): a UPI ID or a bank account, proven by a code. */
export function usePayoutForm(profileId: string): PayoutForm {
  const api = useCustomerApi();
  const steps = useStepsApi();
  const client = useQueryClient();
  const [asked, setAsked] = useState<{ token: string; requestId: string; at: number } | null>(null);
  return {
    asked: asked !== null,
    resendAt: asked ? asked.at + RESEND_AFTER_MS : null,
    sendCode: useAct(
      async () => {
        const token = asked?.token ?? tokenFromLink((await api.payoutLink(profileId)).url);
        if (!token) throw new Error('no payout link');
        setAsked({ token, requestId: (await steps.sendPayoutOtp(token)).requestId, at: Date.now() });
      },
      { problem: stepProblem },
    ),
    save: useAct(
      async (code: string, details: PartnerPayout) => {
        if (!asked) throw new Error('no code asked');
        const saved = await steps.submitPayout(asked.token, asked.requestId, code, details);
        // The link is used up; another change starts with a new one.
        setAsked(null);
        for (const queryKey of [queryKeys.payments(profileId), v3bQueryKeys.earnings(profileId), queryKeys.home(profileId)]) void client.invalidateQueries({ queryKey });
        return saved;
      },
      { problem: stepProblem },
    ),
  };
}
