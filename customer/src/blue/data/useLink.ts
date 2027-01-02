import { useCallback, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { MOCK_SHEET_URL, mockLinkToken } from '@/api/mockLinks';
import type { SheetPurpose } from '@/api/types';
import type { PageGate } from '@/verify/types';
import { isCodeExpired, openWithoutCode, PAGE_PASS_REQUEST_ID, tokenFromLink } from '@/verify/stepsApi';
import { useStepsApi } from '@/verify/StepsApiProvider';
import { problemOf, shared, useAct, type Act, type Problem, type Words } from './core';

/**
 * The person's own link page, used from inside the app: the server makes a fresh link for the signed-in person, and every step
 * (permission, selfie, payment, ID, agreement) calls it. All pages of one profile share the same link, in memory only.
 */
export type LinkKind = Extract<SheetPurpose, 'registration' | 'referral_registration' | 'business_agreement'>;

/** At most 10 links an hour are made for a profile, so one is used again for this long. */
const LINK_LIVES_MS = 20 * 60_000;

/** The code proof of a link that asks for one (the page gate is closed): token → request. */
const proofs = shared<{ byToken: Record<string, string> }>({ byToken: {} });

export const linkKey = (kind: LinkKind, profileId: string) => ['blue', 'link', kind, profileId] as const;

const STEP_WORDS: Words = { SELFIE_FIRST: 'Take your selfie first.', VALIDATION_FAILED: 'This was not accepted. Look at it again and try once more.' };

/** A refused step of a link. Its answers carry English sentences for the person but mostly no code. */
export function stepProblem(err: unknown): Problem {
  const base = problemOf(err, STEP_WORDS);
  if (!isApiError(err) || err.isNetworkError || (err.code && err.code !== 'VALIDATION_FAILED')) return base;
  const said = err.message.toLowerCase();
  const as = (text: string, help = false): Problem => ({ ...base, text, vars: undefined, help });
  if (err.status === 429) return base;
  if (err.status === 409 && said.includes('being checked by our team')) return as('Our team is checking your details first. Nothing needs to be paid now.', true);
  if (isCodeExpired(err) || /\b(otp|code)\b/.test(said)) return as('Wrong code. Look at the newest WhatsApp message from Laboura and type it again.');
  if (/expired|already been used|no longer|revoked/.test(said)) return as('This page is too old now. Go back and open it again.');
  if (/photo|image|picture|blur|selfie/.test(said)) return as('This photo was not accepted. Take it again in good light.');
  return base;
}

/** True when a new link is needed: the old one ran out or was replaced. */
const isOldLink = (err: unknown): boolean => isApiError(err) && (err.status === 404 || err.status === 410 || /expired|already been used|revoked|invalid .*token/i.test(err.message));

export interface LinkNow {
  token: string | null;
  /** What every step sends as its proof. */
  requestId: string;
  loading: boolean;
  error: unknown;
  /** Asks for a fresh link. */
  renew: () => void;
}

export function useLink(kind: LinkKind, profileId: string, wanted = true): LinkNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const key = linkKey(kind, profileId);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { url } = await api.sheetLink(profileId, kind);
      const token = url === MOCK_SHEET_URL ? mockLinkToken(profileId) : tokenFromLink(url);
      if (!token) throw new Error('no link');
      return token;
    },
    enabled: wanted && profileId !== '',
    staleTime: LINK_LIVES_MS,
    gcTime: LINK_LIVES_MS,
    retry: false,
  });
  const byToken = useSyncExternalStore(proofs.subscribe, () => proofs.get().byToken, () => proofs.get().byToken);
  const token = query.data ?? null;
  return {
    token,
    requestId: (token && byToken[token]) || PAGE_PASS_REQUEST_ID,
    loading: wanted && !query.data && !query.isError,
    error: query.error,
    renew: () => void client.resetQueries({ queryKey: key }),
  };
}

/** Whether a link's answer may be used now: its page gate is open, or the person typed the code of this link. */
export const linkOpen = (data: { otpRequired?: boolean; pageGate?: PageGate }, token: string): boolean => data.otpRequired !== true && (openWithoutCode(data) || Boolean(proofs.get().byToken[token]));

/** The status call of a link asks with the code's request when there is one. */
export const proofOf = (token: string | null): string | null => (token ? (proofs.get().byToken[token] ?? null) : null);

/** The code of a link whose page gate is closed: sent to the person's own number. */
export function useLinkCode(token: string | null, check: (requestId: string, code: string) => Promise<unknown>) {
  const steps = useStepsApi();
  const pending = useSyncExternalStore(sent.subscribe, sent.get, sent.get);
  const send: Act<[], void> = useAct(
    async () => {
      if (!token) throw new Error('no link');
      sent.set({ requestId: (await steps.sendLinkOtp(token)).requestId, at: Date.now() });
    },
    { problem: stepProblem },
  );
  const verify = useAct(
    async (code: string) => {
      const { requestId } = sent.get();
      if (!token || !requestId) throw new Error('no code asked');
      await check(requestId, code);
      proofs.set({ byToken: { ...proofs.get().byToken, [token]: requestId } });
    },
    { problem: stepProblem },
  );
  return { asked: pending.requestId !== null, sentAt: pending.at, send, verify };
}
const sent = shared<{ requestId: string | null; at: number | null }>({ requestId: null, at: null });

/** An action on a link that renews the link, or asks the code again, when that is why it was refused. */
export function useLinkAct<A extends unknown[], R>(link: LinkNow, work: (at: { token: string; requestId: string }, ...input: A) => Promise<R>, options: { after?: () => void; problem?: (err: unknown) => Problem } = {}): Act<A, R> {
  const { token, requestId, renew } = link;
  const run = useCallback(
    async (...input: A): Promise<R> => {
      if (!token) throw new Error('no link');
      try {
        return await work({ token, requestId }, ...input);
      } catch (err) {
        if (isCodeExpired(err)) {
          const rest = { ...proofs.get().byToken };
          delete rest[token];
          proofs.set({ byToken: rest });
        } else if (isOldLink(err)) renew();
        throw err;
      }
    },
    [token, requestId, renew, work],
  );
  return useAct(run, { problem: options.problem ?? stepProblem, after: options.after });
}
