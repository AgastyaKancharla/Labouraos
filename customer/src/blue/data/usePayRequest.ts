import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Linking } from 'react-native';
import { isApiError } from '@/api/errors';
import { meetingQueryKeys } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import { isUpiUri } from '@/sheet/links';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { PaymentSummary } from '@/verify/types';
import { line, problemOf, toLoad, useAct, type Act, type Line, type Load } from './core';
import { stepProblem } from './useLink';

/** While a payment is not matched yet, the page looks again by itself. */
export const LOOK_AGAIN_MS = 15_000;

/** Digits only, 12 at most: the UPI number (UTR) a UPI app shows for a payment. */
export const cleanUtr = (text: string): string => text.replace(/\D/g, '').slice(0, 12);

/**
 * waiting: asked, nothing heard. checking: the person gave the UPI number, our team looks in the bank by hand. paid: found.
 * closed: never pay on it. review: nothing to pay while our team checks the person.
 */
export type PayState = 'waiting' | 'checking' | 'paid' | 'closed' | 'review';

export interface PayRequest {
  state: PayState;
  amountPaise: number;
  /** Null while it may not be paid here: the switch is off, it is closed or paid. */
  pay: { amountPaise: number; payee: string; reference: string; upiUri: string | null; qrSvg: string } | null;
  confirmedAt: string | null;
}

export function toPayRequest(s: PaymentSummary, payOn: boolean): PayRequest {
  const state: PayState = s.state === 'received' ? 'paid' : s.state === 'closed' || s.stopped ? 'closed' : s.underReview ? 'review' : s.state === 'confirming' ? 'checking' : 'waiting';
  const may = payOn && s.pay && (state === 'waiting' || state === 'checking');
  return {
    state,
    amountPaise: s.amountPaise,
    pay: may && s.pay ? { amountPaise: s.pay.amountPaise, payee: s.pay.payeeName, reference: s.pay.upiReference, upiUri: isUpiUri(s.pay.upiUri) ? s.pay.upiUri : null, qrSvg: s.pay.qrSvg } : null,
    confirmedAt: s.confirmedAt,
  };
}

/** Everything that shows this profile's money is asked again. */
export function useRefreshMoney(profileId: string): () => void {
  const client = useQueryClient();
  return () => {
    for (const queryKey of [queryKeys.payments(profileId), queryKeys.home(profileId), queryKeys.firstHire(profileId), meetingQueryKeys.matches(profileId), ['verify', 'registration']]) void client.invalidateQueries({ queryKey });
  };
}

export interface PayNow extends Load<PayRequest> {
  /** Opens a UPI app with the server's own link. False: none opened, so the QR code from another phone is the way. It proves nothing. */
  openUpi: () => Promise<boolean>;
  noUpiApp: boolean;
  /** "I have paid": 12 digits. It helps our team to find the money; it is not a proof. */
  sendUtr: Act<[utr: string], void>;
  /** The UPI number typed just now was saved. */
  utrSaved: boolean;
  /** Said while it is checked. Never "a few seconds": a person looks in the bank. */
  note: Line | null;
}

const KNOWN = { NOT_FOUND: 'This payment request is closed. Do not pay on it. If you have already paid, message us.' } as const;

/** One payment request in every state (J20b, J21, J22 and B21, B21b, B21c). It looks again by itself until the money is found. */
export function usePayRequest(token: string | null, { profileId, payOn }: { profileId: string; payOn: boolean }): PayNow {
  const steps = useStepsApi();
  const refreshMoney = useRefreshMoney(profileId);
  const [noUpiApp, setNoUpiApp] = useState(false);
  const query = useQuery({
    queryKey: ['verify', 'pay-summary', token],
    queryFn: async () => {
      const summary = await steps.paymentSummary(token ?? '');
      if (summary.state === 'received') refreshMoney();
      return summary;
    },
    enabled: token !== null,
    retry: false,
    refetchOnMount: 'always',
    refetchInterval: (q) => (q.state.data?.state === 'pending' || q.state.data?.state === 'confirming' ? LOOK_AGAIN_MS : false),
  });
  const load = toLoad(query, (s) => toPayRequest(s, payOn), { ready: token !== null });
  const gone = isApiError(query.error) && (query.error.status === 404 || query.error.status === 410);
  const sendUtr = useAct(
    async (utr: string) => {
      const clean = cleanUtr(utr);
      if (!token || clean.length !== 12) throw new Error('12 digits');
      await steps.utrHint(token, clean);
      await query.refetch();
      refreshMoney();
    },
    { problem: (err) => (isApiError(err) && [404, 409].includes(err.status) ? problemOf(err, { ...KNOWN, NOT_ALLOWED: KNOWN.NOT_FOUND }) : stepProblem(err)) },
  );
  return {
    ...load,
    // A request that is not there any more is closed, not "switched off".
    available: true,
    reason: null,
    error: gone ? problemOf(query.error, KNOWN) : load.error,
    openUpi: async () => {
      setNoUpiApp(false);
      const uri = load.data?.pay?.upiUri;
      const opened = uri ? await Linking.openURL(uri).then(() => true, () => false) : false;
      setNoUpiApp(!opened);
      return opened;
    },
    noUpiApp,
    sendUtr,
    utrSaved: sendUtr.done,
    note: load.data?.state === 'checking' ? line("Our team looks for your money in Laboura's bank account by hand, so this can take some hours. Do not pay again.") : null,
  };
}
