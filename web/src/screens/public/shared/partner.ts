import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useScreenPath } from '../../../portals/PortalContext';
import { partnerApi, type PartnerOpen, type PartnerStep } from './api';
import { gatePollInterval, PAGE_PASS_REQUEST_ID, pagePass } from './pageGate';
import { tabMemory } from './ui';

/**
 * The referral partner's one link that resumes (guide, "Registering a
 * partner"): referral terms and call-recording consent → selfie → ID check
 * → UPI. It works exactly like the job seeker's link (shared/registration.ts):
 * the code verified on the first page is kept for this tab only, every step
 * sends it, and when it runs out the partner goes back to the first page for
 * a fresh code — finished steps stay finished.
 */
const otpKey = (token: string) => `laboura_partner_otp:${token}`;

export const partnerSession = {
  // NO_CODE_PROOF: with the page open by a page pass there is no code request; steps get a stand-in id.
  requestId: (token: string) => tabMemory.get(otpKey(token)) ?? (pagePass.isOpen(token) ? PAGE_PASS_REQUEST_ID : null),
  save: (token: string, requestId: string) => tabMemory.set(otpKey(token), requestId),
  clear: (token: string) => {
    tabMemory.remove(otpKey(token));
    pagePass.setOpen(token, false);
  },
};

export const PARTNER_STEP_SCREEN: Record<PartnerStep, string> = {
  terms: 'P-PartnerTerms',
  selfie: 'P-PartnerSelfie',
  id_check: 'P-PartnerIDCheck',
  upi: 'P-PartnerUPI',
  complete: 'P-PartnerDone',
};

export function usePartnerToken(): string {
  return useParams<{ token: string }>().token ?? '';
}

export function usePartnerStatus(token: string) {
  const requestId = partnerSession.requestId(token);
  const query = useQuery({
    queryKey: ['partner-link', token, requestId],
    queryFn: () => partnerApi.status(token, requestId),
    enabled: Boolean(token),
    staleTime: 0,
    // NO_CODE_PROOF: while the page waits for the WhatsApp Hi it asks again every 5 seconds.
    refetchInterval: (q) => gatePollInterval(q.state.data),
  });
  return { ...query, requestId };
}

/** Number of the four steps already finished (for "You've already done 2 of 4"). */
export function partnerStepsDone(status: PartnerOpen): number {
  return [status.steps.terms, status.steps.selfie, status.steps.id, status.steps.upi].filter((s) => s.state === 'done').length;
}

/**
 * Keeps a step page honest: without a verified code the partner goes back to
 * the first page; on the wrong step, to the first unfinished one. Returns the
 * open status once they may be here.
 */
export function usePartnerStepGuard(step: PartnerStep) {
  const token = usePartnerToken();
  const query = usePartnerStatus(token);
  const navigate = useNavigate();
  const to = useScreenPath();
  const data = query.data;
  // NO_CODE_PROOF: an open page by page pass has no code request; the stand-in id is what steps send.
  const effectiveRequestId = query.requestId ?? (data?.pageGate?.state === 'open' ? PAGE_PASS_REQUEST_ID : null);
  const stoppedAtId = step === 'id_check' && data && !data.otpRequired && data.stopped === 'under_18';

  useEffect(() => {
    if (!data) return;
    if (data.otpRequired || !effectiveRequestId) {
      partnerSession.clear(token);
      navigate(to('P-PartnerOpen', { token }), { replace: true });
      return;
    }
    // An older version of the terms accepted: "We've updated our terms" first (rev 176).
    if (data.reconsent?.needsReconsent) {
      navigate(to('P-PartnerReconsent', { token }), { replace: true });
      return;
    }
    if (data.currentStep !== step && !stoppedAtId) {
      navigate(to(PARTNER_STEP_SCREEN[data.currentStep], { token }), { replace: true });
    }
  }, [data, navigate, effectiveRequestId, step, stoppedAtId, to, token]);

  const backToStart = useCallback(() => {
    partnerSession.clear(token);
    navigate(to('P-PartnerOpen', { token }), { replace: true });
  }, [navigate, to, token]);

  const open = data && !data.otpRequired && !data.reconsent?.needsReconsent && (data.currentStep === step || stoppedAtId) ? data : undefined;
  return { token, requestId: effectiveRequestId ?? '', status: open, query, backToStart };
}
