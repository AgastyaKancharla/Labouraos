import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { toBlockers } from '@/api/live';
import type { CustomerAccount, DeletionInfo, OtpProof, OtpSent, PhoneChangeRequest } from '@/api/types';
import { useMe as useAccount, useSession } from '../state/session';
import { asLoad, line, useAct, type Act, type Line, type Load } from './core';
import { useFlags } from './useFlags';
import { mobileOf, RESEND_AFTER_MS } from './useSignIn';

const BLOCKERS: Readonly<Record<string, string>> = {
  refund_owed: 'Money has to come back to you first.',
  refund_pending: 'Money is on its way back to you.',
  refund_check_failed: 'Our team looks at your money back first.',
  money_pending: 'A payment is not finished yet.',
  open_interview: 'You have an interview that is not over.',
  live_placement: 'You have a job, or a worker, from Laboura now.',
  open_vacancy: 'You have a vacancy that is open. Close it first.',
  open_claim: 'A replacement is not finished yet.',
  staff_member: 'You are on the team of a business. The owner has to remove you first.',
  shared_business: 'Other people use this business in the app.',
};
/** Why the account cannot be deleted at once. */
export const blockerLine = (code: string): Line => line(BLOCKERS[code] ?? 'Our team has to look at something first.');

const KEPT: Readonly<Record<string, string>> = { payments: 'payments', invoices: 'invoices', refunds: 'refunds', payouts: 'payouts' };
export const keptWords = (info: DeletionInfo): string[] => info.kept.map((item) => KEPT[item] ?? item);

/** `done`: erased, and this phone is signed out. `team`: our team finishes it. `tick`: send again with the tick about the fee. `blocked`: see `blockers`, offer `askTeam`. */
export type Deleted = { kind: 'done' | 'team' | 'tick' } | { kind: 'blocked'; blockers: Line[] };

/** H11. The fee is lost only while `guaranteeRunning`; with `refundOwed` the money is sent first. */
export function useDeleteAccount(): Load<DeletionInfo> & {
  /** What is in the way now. */
  blockers: Line[];
  /** At once, when `canDeleteNow`; else it asks our team. A `tick` or `blocked` answer does not use up the proof. */
  remove: Act<[proof: OtpProof | null, tick: boolean], Deleted>;
  /** Asks our team to delete it (within the time the law gives). */
  askTeam: Act<[proof: OtpProof, tick: boolean], void>;
  /** "Keep my account", while our team has not started (`canTakeBack`). */
  keep: Act<[], void>;
} {
  const api = useCustomerApi();
  const { signOut } = useSession();
  const { refresh } = useAccount();
  const query = useQuery({ queryKey: ['deletion-info'], queryFn: () => api.deletionInfo(), refetchOnMount: 'always' });
  const load = asLoad<DeletionInfo>(query);
  const again = () => void query.refetch();
  return {
    ...load,
    blockers: (load.data?.blockers ?? []).map((b) => blockerLine(b.code)),
    remove: useAct(
      async (proof: OtpProof | null, tick: boolean): Promise<Deleted> => {
        try {
          const { status } = await api.deleteNow({ otp: proof, acceptGuaranteeLoss: tick });
          if (status !== 'done') return { kind: 'team' };
          // Every session has ended on the server; this phone forgets the account.
          await signOut('deleted');
          return { kind: 'done' };
        } catch (err) {
          if (isApiError(err) && err.code === 'GUARANTEE_WARNING_REQUIRED') return { kind: 'tick' };
          if (isApiError(err) && err.code === 'DELETE_BLOCKED') return { kind: 'blocked', blockers: toBlockers(err.field('blockers')).map((b) => blockerLine(b.code)) };
          throw err;
        }
      },
    ),
    askTeam: useAct(async (proof: OtpProof, tick: boolean) => void (await api.requestDeletion({ otp: proof, acceptGuaranteeLoss: tick })), { words: { DELETION_PENDING: 'Your request to delete your account is already with our team.' }, after: again }),
    keep: useAct(
      async () => {
        await api.cancelDeletion();
        await refresh();
      },
      { words: { NOT_ALLOWED: ['Our team has already started, so it cannot be taken back here. Message us.', true] }, after: again },
    ),
  };
}

/**
 * H12. Only with codes: with a PIN on the server `available` is false ("Our team changes it with you" + chat). Order: `useProof('change_phone')`
 * → `prove` → `send(new number)` → `verify(code)`. Old SIM lost: `send(number, true)` → `verify(code)`: our team calls the new number.
 */
export function useChangeNumber(): {
  available: boolean;
  reason: Line | null;
  prove: Act<[proof: OtpProof], void>;
  send: Act<[typed: string, lostOld?: boolean], void>;
  asked: boolean;
  resendAt: number | null;
  verify: Act<[code: string], { account: CustomerAccount | null; request: PhoneChangeRequest | null }>;
} {
  const api = useCustomerApi();
  const { setMe } = useAccount();
  const { flags } = useFlags();
  const [sent, setSent] = useState<{ otp: OtpSent; phone: string; lost: boolean; at: number } | null>(null);
  const words = { PHONE_IN_USE: ["This number can't be used for your account. Message us and we will help.", true], PHONE_INVALID: 'Enter a 10-digit mobile number.' } as const;
  const available = flags.signIn === null || flags.signIn === 'code';
  return {
    available,
    reason: available ? null : line('Our team changes the number with you. Message us.'),
    prove: useAct((proof: OtpProof) => api.verifyStepUp('change_phone', proof)),
    send: useAct(
      async (typed: string, lostOld = false) => {
        const phone = mobileOf(typed);
        const again = sent && sent.phone === phone && sent.lost === lostOld && sent.otp.resendsLeft !== 0 ? sent.otp.requestId : undefined;
        const otp = await (lostOld ? api.sendLostOldPhoneOtp(phone, again) : api.sendPhoneChangeOtp(phone, again));
        setSent({ otp, phone, lost: lostOld, at: Date.now() });
      },
      { words },
    ),
    asked: sent !== null,
    resendAt: sent ? sent.at + RESEND_AFTER_MS : null,
    verify: useAct(
      async (code: string) => {
        if (!sent) throw new Error('no code asked');
        const input = { newPhone: sent.phone, requestId: sent.otp.requestId, code };
        if (sent.lost) return { account: null, request: await api.requestLostOldPhoneChange(input) };
        const account = await api.verifyPhoneChange(input);
        setMe(account);
        return { account, request: null };
      },
      { words },
    ),
  };
}
