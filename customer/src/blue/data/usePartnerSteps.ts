import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys } from '@/api/v3b';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { OtherIdType, PartnerOpen, PartnerPayout, PartnerStatus, PhotoFile } from '@/verify/types';
import { asLoad, problemOf, type Act, type Load } from './core';
import { useLegal, type LegalText } from './useLegal';
import { linkOpen, proofOf, useLink, useLinkAct, useLinkCode } from './useLink';
import { cleanId, idNumberOk, idResult, type IdResult } from './useSeekerPay';

/** The partner's own four checks, in the server's order (R16): terms, selfie, ID, payout. */
export type PartnerStage = 'code' | 'terms' | 'selfie' | 'id_check' | 'id_with_team' | 'payout' | 'under_18' | 'done';

export function partnerStage(s: PartnerStatus | null, open: boolean): PartnerStage | null {
  if (!s) return null;
  if (s.otpRequired || !open) return 'code';
  if (s.stopped === 'under_18') return 'under_18';
  if (s.steps.terms.state !== 'done') return 'terms';
  if (s.steps.selfie.state !== 'done') return 'selfie';
  if (s.steps.id.state !== 'done') return s.idCheck.waitingForTeamLead ? 'id_with_team' : 'id_check';
  return s.steps.upi.state === 'done' ? 'done' : 'payout';
}

export interface PartnerSteps extends Load<PartnerOpen> {
  stage: PartnerStage | null;
  terms: Load<LegalText>;
  /** All three of the server's ticks together: the terms, call recording, the ID check. Say them on the button's page. */
  acceptTerms: Act<[], void>;
  selfie: Act<[photo: PhotoFile], void>;
  scan: Act<[qrText: string], IdResult>;
  otherId: Act<[id: { type: OtherIdType; number: string; photo: PhotoFile }], void>;
  payout: Act<[details: PartnerPayout], { maskedValue: string; status: string }>;
  code: ReturnType<typeof useLinkCode>;
}

export function usePartnerSteps(profileId: string): PartnerSteps {
  const steps = useStepsApi();
  const client = useQueryClient();
  const link = useLink('referral_registration', profileId);
  const { token } = link;
  const key = ['verify', 'partner', token] as const;
  const query = useQuery({ queryKey: key, queryFn: () => steps.partnerStatus(token ?? '', proofOf(token)), enabled: token !== null, staleTime: 0 });
  const after = () => {
    for (const queryKey of [['verify', 'partner'], queryKeys.home(profileId), v3bQueryKeys.earnings(profileId)]) void client.invalidateQueries({ queryKey });
  };
  const answer = query.data ?? null;
  const usable = answer !== null && token !== null && linkOpen(answer, token);
  const base = asLoad<PartnerStatus>(query, { ready: token !== null });
  return {
    ...base,
    data: usable && answer && !answer.otpRequired ? answer : null,
    loading: link.error === null && (link.loading || base.loading),
    error: link.error ? problemOf(link.error) : base.error,
    retry: () => (link.error || !token ? link.renew() : base.retry()),
    stage: partnerStage(answer, usable),
    terms: useLegal('referral_terms'),
    acceptTerms: useLinkAct(link, async (at) => void (await steps.acceptPartnerTerms(at.token, at.requestId)), { after }),
    selfie: useLinkAct(link, async (at, photo: PhotoFile) => void (await steps.partnerSelfie(at.token, at.requestId, photo)), { after }),
    scan: useLinkAct(link, async (at, qrText: string) => idResult(await steps.partnerAadhaarQr(at.token, at.requestId, qrText)), { after }),
    otherId: useLinkAct(
      link,
      async (at, id: { type: OtherIdType; number: string; photo: PhotoFile }) => {
        if (!idNumberOk(id.type, id.number)) throw new Error('the number is not complete');
        const { captureNonce } = await steps.partnerCaptureNonce(at.token, at.requestId);
        await steps.partnerOtherId(at.token, at.requestId, id.type, cleanId(id.number), id.photo, captureNonce);
      },
      { after },
    ),
    payout: useLinkAct(link, async (at, details: PartnerPayout) => steps.partnerPayout(at.token, at.requestId, details), { after }),
    code: useLinkCode(token, async (requestId, typed) => {
      client.setQueryData(key, await steps.verifyPartnerOtp(token ?? '', requestId, typed));
    }),
  };
}
