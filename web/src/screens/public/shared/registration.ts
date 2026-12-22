import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useScreenPath } from '../../../portals/PortalContext';
import { registrationApi, type RegistrationOpen, type RegistrationStep } from './api';
import { gatePollInterval, PAGE_PASS_REQUEST_ID, pagePass } from './pageGate';
import { tabMemory } from './ui';

/**
 * The one registration link (P00 → P02b). The OTP he verified on P00 is kept
 * for this tab only; every step sends it, and the API checks it is still a
 * verified code for his own number. When it lapses, he is sent back to P00
 * for a fresh code — finished steps stay finished.
 */
const otpKey = (token: string) => `laboura_reg_otp:${token}`;
export const paidTappedKey = (token: string) => `laboura_reg_paid_tapped:${token}`;

export const registrationSession = {
  // NO_CODE_PROOF: with the page open by a page pass there is no code request; steps get a stand-in id.
  requestId: (token: string) => tabMemory.get(otpKey(token)) ?? (pagePass.isOpen(token) ? PAGE_PASS_REQUEST_ID : null),
  save: (token: string, requestId: string) => tabMemory.set(otpKey(token), requestId),
  clear: (token: string) => {
    tabMemory.remove(otpKey(token));
    pagePass.setOpen(token, false);
  },
};

/** Rev 211 (25 Nov): Consent → Selfie → Payment → ID check. */
export const STEP_SCREEN: Record<RegistrationStep, string> = {
  consent: 'P01-Consent',
  selfie: 'P01c-Selfie',
  payment: 'P02-Payment',
  id_check: 'P01d-IDCheck',
  complete: 'P02b-Paid',
};

/**
 * The page he belongs on. Under 18 by his typed date of birth (or a standing under-18 stop) before
 * paying: registration stops at consent, before any payment (A10). After paying, the ID check page
 * shows the stop.
 */
export function targetStep(data: Pick<RegistrationOpen, 'currentStep' | 'stopped' | 'steps'>): RegistrationStep {
  return data.stopped === 'under_18' && !data.steps.payment ? 'consent' : data.currentStep;
}

/**
 * How many steps his link shows (owner, 21 Dec 2026): all four, or three on the free link; with the selfie and
 * ID check off, one (consent) or two (consent, then the ₹499 on a payment link).
 */
export function stepTotal(data: Pick<RegistrationOpen, 'paymentOnLink' | 'selfieIdRequired'>): 1 | 2 | 3 | 4 {
  const payment = data.paymentOnLink !== false;
  if (data.selfieIdRequired === false) return payment ? 2 : 1;
  return payment ? 4 : 3;
}

export function useRegistrationToken(): string {
  return useParams<{ token: string }>().token ?? '';
}

export function useRegistrationStatus(token: string, options: { poll?: boolean } = {}) {
  const requestId = registrationSession.requestId(token);
  const query = useQuery({
    queryKey: ['registration', token, requestId],
    queryFn: () => registrationApi.status(token, requestId),
    enabled: Boolean(token),
    // NO_CODE_PROOF: while the page waits for the WhatsApp Hi it asks again every 5 seconds.
    refetchInterval: (q) => gatePollInterval(q.state.data) || (options.poll ? 10_000 : false),
    staleTime: 0,
  });
  return { ...query, requestId };
}

/**
 * Keeps a step page honest: without a verified code he goes back to P00; on
 * the wrong step he goes to the first unfinished one. Returns the open status
 * once he may be here.
 */
export function useStepGuard(step: RegistrationStep, options: { poll?: boolean } = {}): {
  token: string;
  requestId: string;
  status: RegistrationOpen | undefined;
  query: ReturnType<typeof useRegistrationStatus>;
  backToStart: () => void;
} {
  const token = useRegistrationToken();
  // poll: the payment page asks again every 10 s, so a payment made by scanning the QR from
  // another phone (no UPI app tap here) moves him on to the ID check by itself (29 Nov).
  const query = useRegistrationStatus(token, { poll: options.poll });
  const navigate = useNavigate();
  const to = useScreenPath();
  const data = query.data;
  // NO_CODE_PROOF: an open page by page pass has no code request; the stand-in id is what steps send.
  // This also covers the first answer (before the saved "open" flag is read again on the next render).
  const effectiveRequestId = query.requestId ?? (data?.pageGate?.state === 'open' ? PAGE_PASS_REQUEST_ID : null);

  useEffect(() => {
    if (!data) return;
    if (data.otpRequired || !effectiveRequestId) {
      registrationSession.clear(token);
      navigate(to('P00-Open', { token }), { replace: true });
      return;
    }
    // An older version of the terms accepted: "We've updated our terms" first (rev 176).
    if (data.reconsent?.needsReconsent) {
      navigate(to('P-Reconsent', { token }), { replace: true });
      return;
    }
    const target = targetStep(data);
    if (target !== step && !(step === 'id_check' && data.stopped === 'under_18')) {
      navigate(to(STEP_SCREEN[target], { token }), { replace: true });
    }
  }, [data, navigate, effectiveRequestId, step, to, token]);

  const backToStart = useCallback(() => {
    registrationSession.clear(token);
    navigate(to('P00-Open', { token }), { replace: true });
  }, [navigate, to, token]);

  const open = data && !data.otpRequired && data.reconsent?.needsReconsent ? undefined : data && !data.otpRequired && targetStep(data) === step ? data : data && !data.otpRequired && step === 'id_check' && data.stopped ? data : undefined;
  return {
    token,
    requestId: effectiveRequestId ?? '',
    status: open,
    query,
    backToStart,
  };
}
