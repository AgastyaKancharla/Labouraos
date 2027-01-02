import { useState } from 'react';
import { useCustomerApi } from '@/api/ApiProvider';
import { PIN_PROOF, type OtpProof, type OtpSent, type StepUpPurpose } from '@/api/types';
import { useAct, type Act } from './core';
import { useFlags } from './useFlags';
import { RESEND_AFTER_MS } from './useSignIn';

export interface Proof {
  /** `pin`: the person types their PIN, nothing is sent. `code`: `send` first, then the 6 digits. Null: not known yet. */
  way: 'pin' | 'code' | null;
  digits: 4 | 6;
  /** A code is on its way (always true with a PIN). */
  asked: boolean;
  resendAt: number | null;
  send: Act<[], void>;
  /** What was typed, as the protected call takes it; null while it is not complete. The call itself checks it. */
  of: (typed: string) => OtpProof | null;
  reset: () => void;
}

/**
 * "Confirm it is you", before a vacancy goes live, a permission changes, new terms are accepted, the number changes or the
 * account is deleted. Give `proof.of(typed)` to the action; a wrong one comes back as that action's error.
 */
export function useProof(purpose: StepUpPurpose): Proof {
  const api = useCustomerApi();
  const { flags } = useFlags();
  const way = flags.signIn === null ? null : flags.signIn === 'code' ? 'code' : 'pin';
  const [sent, setSent] = useState<{ otp: OtpSent; at: number } | null>(null);
  const send = useAct(async () => {
    const same = sent && sent.otp.resendsLeft !== 0 ? sent.otp.requestId : undefined;
    setSent({ otp: await api.sendStepUp(purpose, same), at: Date.now() });
  });
  const digits = way === 'code' ? 6 : 4;
  return {
    way,
    digits,
    asked: way === 'pin' || sent !== null,
    resendAt: sent ? sent.at + RESEND_AFTER_MS : null,
    send,
    of: (typed) => {
      const clean = typed.replace(/\D/g, '');
      if (way === null || clean.length !== digits) return null;
      if (way === 'pin') return { requestId: PIN_PROOF, code: clean };
      return sent ? { requestId: sent.otp.requestId, code: clean } : null;
    },
    reset: () => setSent(null),
  };
}
