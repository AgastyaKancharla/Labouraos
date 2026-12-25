import { useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileKind, SheetPurpose } from '@/api/types';
import { AgreementSteps } from '@/screens/Verify/AgreementSteps';
import { JobSeekerSteps } from '@/screens/Verify/JobSeekerSteps';
import { PartnerSteps } from '@/screens/Verify/PartnerSteps';
import { tokenFromLink } from '@/verify/stepsApi';
import { useNav, useParams } from '../nav';
import { Btn, C, Card, Header, Screen, Txt } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { HOME_SCREEN } from './liveScreens';

/**
 * "Finish your sign-up", connected: the person's own steps on Laboura's real server, in the app.
 * - Job seeker: permission, live selfie, ID check (Aadhaar QR, or another ID a Team Lead checks).
 * - Business (`?for=business`): the owner's live selfie and shop photo, then the agreement.
 * - Partner (`?for=referral_partner`): the partner terms, live selfie, ID check.
 *
 * The server issues the person's own link (POST …/links) and every step calls that link's endpoints, the
 * same ones the link pages use, so each check stays on the server. When the server opens the link without
 * a code there is no code step; when it asks for one, the code step shows as before.
 *
 * No payment is taken in this build: the ₹499, the first hire and the payout details are never opened.
 */

const PURPOSE: Record<ProfileKind, Exclude<SheetPurpose, 'document'>> = { job_seeker: 'registration', business: 'business_agreement', referral_partner: 'referral_registration' };
const TITLE: Record<ProfileKind, string> = { job_seeker: 'Finish your sign-up', business: 'Photos and agreement', referral_partner: 'Your partner checks' };

export function kindOf(raw: string | undefined): ProfileKind {
  return raw === 'business' || raw === 'referral_partner' ? raw : 'job_seeker';
}

const LATER: Record<ProfileKind, { title: string; body: string }> = {
  job_seeker: { title: 'Your ID check is done', body: 'Only the fee is left. Paying in this app is coming soon, so nothing is paid here. Ask for a call and our team will tell you the next step.' },
  business: { title: 'What happens next', body: "Laboura's team checks your business. Payment in this app is coming soon, so nothing is paid here." },
  referral_partner: { title: 'Your ID check is done', body: 'Only your payout details are left. They need a 6-digit code that this app cannot send yet. Ask for a call and our team will help you.' },
};

export default function LiveJ9Verify() {
  const nav = useNav();
  const api = useCustomerApi();
  const client = useQueryClient();
  const kind = kindOf(useParams().for);
  const mine = useMyProfile(kind);
  const profileId = mine.profile?.id ?? '';
  const purpose = PURPOSE[kind];

  const link = useQuery({
    queryKey: ['verify', 'link', profileId, purpose],
    queryFn: () => api.sheetLink(profileId, purpose),
    enabled: profileId !== '',
    // One link per visit: the server allows 10 links an hour for a profile.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  // Home shows the new state of the steps, whichever way the person leaves.
  useEffect(
    () => () => {
      if (profileId) void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    },
    [client, profileId],
  );

  const finish = () => {
    if (profileId) void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    nav.replace(HOME_SCREEN[kind]);
  };

  const token = link.data ? tokenFromLink(link.data.url) : null;
  const failed: unknown = mine.error ?? (link.isError ? link.error : link.data && !token ? new Error('not a link the app can open') : null);
  const later = LATER[kind];

  const moneyLater: ReactNode = (
    <>
      <Card variant="focus" tone="good" gap={6} testID="j9-later">
        <Txt v="h2">{later.title}</Txt>
        <Txt v="small" muted>{later.body}</Txt>
      </Card>
      {kind === 'business' ? null : <AskForCall profileId={profileId} topic={kind === 'job_seeker' ? 'payment' : 'registration'} testID="j9-call" />}
      <Btn label="Back to home" variant="line" onPress={finish} testID="j9-home" />
    </>
  );

  let body: ReactNode;
  if (failed) body = <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void link.refetch())} />;
  else if (!token) body = <LoadingBody />;
  else {
    // The e-Aadhaar PDF is left out here: it opens the web page of the same link, which goes on to the payment.
    const flow = { token, browserBusy: false, onFinished: finish, moneyLater };
    body = kind === 'job_seeker' ? <JobSeekerSteps {...flow} /> : kind === 'business' ? <AgreementSteps {...flow} /> : <PartnerSteps {...flow} />;
  }

  return (
    <Screen
      testID="j9-verify-live"
      header={
        <Header
          back
          title={TITLE[kind]}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.go('X2Help')} testID="j9-help">
              Need help?
            </Txt>
          }
        />
      }
    >
      {body}
    </Screen>
  );
}
