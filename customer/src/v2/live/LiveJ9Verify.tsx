import { useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileKind, SheetPurpose } from '@/api/types';
import { AgreementSteps } from '@/screens/Verify/AgreementSteps';
import { PartnerSteps } from '@/screens/Verify/PartnerSteps';
import { UpdatedTerms } from '@/screens/UpdatedTerms';
import { tokenFromLink } from '@/verify/stepsApi';
import type { AgreementDetails } from '@/verify/types';
import { rupees } from '@/lib/money';
import { t2 } from '../i18n';
import { useNav, useParams } from '../nav';
import { Btn, C, Card, Header, Screen, Txt } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, OwnerMustSign, isBusinessOwner, useMyProfile } from './accountParts';
import { SeekerSteps } from './designForms';
import { HOME_SCREEN } from './liveScreens';
import { useMeetingsOn, usePaySwitch } from './payParts';

/**
 * "Photo and ID check", connected: the person's own steps on Laboura's real server, in the app.
 * - Job seeker: permission, live selfie, ID check (Aadhaar QR, or another ID a Team Lead checks), on the design's own
 *   pages (`SeekerSteps` in designForms).
 * - Business (`?for=business`): the owner's live selfie and shop photo, then the agreement.
 * - Partner (`?for=referral_partner`): the partner terms, live selfie, ID check.
 *
 * The server issues the person's own link (POST …/links) and every step calls that link's endpoints, the
 * same ones the link pages use, so each check stays on the server. When the server opens the link without
 * a code there is no code step; when it asks for one, the code step shows as before.
 *
 * The job seeker's fee opens only for an interview that waits (`?pay=1`, from "Confirm your interview") and only while
 * paying is switched on (`usePaySwitch`, the server's switch). On every other visit the steps end with the ID check, and
 * no page says a word about a fee. A business pays after a match, under Hiring. The partner's payout details are never
 * opened here: they need a code.
 *
 * When Laboura's terms have changed since the person accepted them, the new terms come first (the server refuses a
 * payment before that). A business signs its new agreement in its own steps here.
 */

const PURPOSE: Record<ProfileKind, Exclude<SheetPurpose, 'document'>> = { job_seeker: 'registration', business: 'business_agreement', referral_partner: 'referral_registration' };
const TITLE: Record<ProfileKind, string> = { job_seeker: 'Photo and ID check', business: 'Photos and agreement', referral_partner: 'Your partner checks' };

export function kindOf(raw: string | undefined): ProfileKind {
  return raw === 'business' || raw === 'referral_partner' ? raw : 'job_seeker';
}

const LATER: Record<ProfileKind, { title: string; body: string }> = {
  job_seeker: { title: 'Your ID check is done', body: 'Nothing more is needed from you now. When Laboura finds an interview for you, it shows in the app.' },
  business: { title: 'Your agreement is signed', body: 'Nothing is paid here.' },
  referral_partner: { title: 'Your ID check is done', body: 'Only your payout details are left. Ask for a call and our team will tell you how to give them.' },
};

/** Paid interviews on: what is free, and when money is asked for. */
const FREE_TILL_MATCH = {
  job_seeker: { title: 'You are ready', body: 'Look at jobs and tap Interested: it is free. You pay the fee only when an interview is waiting for you.' },
  business: { title: 'Your agreement is signed', body: 'Now pick the times for your interview under Interviews. You pay only after you and a person both say yes.' },
} as const;

/** What a business pays with paid interviews on: one of two plans for a position, before the interview. The full text under it says the same. */
function positionRows(d: AgreementDetails): [string, string][] {
  const fee = d.terms.feePercent;
  const gst = d.terms.gstPercent;
  const one = d.firstHire ? rupees(d.firstHire.feePaise) : null;
  return [
    [t2('Free'), t2('Posting jobs, looking at people and tapping Interested. You pay for a position only after you and a person both say yes.')],
    [
      one === null ? t2('One interview') : gst > 0 ? t2('One interview: {amount} + {gst}% GST', { amount: one, gst }) : t2('One interview: {amount}', { amount: one }),
      t2('For one person and one interview, with no replacement. The next person is a new payment.'),
    ],
    [
      gst > 0 ? t2("With replacement: {fee}% of one month's salary + {gst}% GST", { fee, gst }) : t2("With replacement: {fee}% of one month's salary", { fee }),
      t2('Paid in full before the first interview. If the first person does not fit, you meet the next one for the same position and do not pay again.'),
    ],
  ];
}

/** The fee was paid already and is not matched yet (for example on a link Laboura's team sent). */
const FEE_BEING_CHECKED = { title: 'Your ID check is done', body: "Your payment is being checked: our team is looking for it in Laboura's bank. Do not pay again." };

export default function LiveJ9Verify() {
  const nav = useNav();
  const paySwitch = usePaySwitch();
  const api = useCustomerApi();
  const client = useQueryClient();
  const params = useParams();
  const kind = kindOf(params.for);
  const forFee = params.pay === '1';
  const mine = useMyProfile(kind);
  const profileId = mine.profile?.id ?? '';
  const purpose = PURPOSE[kind];

  // The server lets only the owner sign for a business: nobody else is sent into steps that end in a refusal.
  const notOwner = kind === 'business' && mine.profile !== null && !isBusinessOwner(mine.profile);

  // New terms since the person said yes: they are read and accepted first (a business signs its new agreement below).
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' && kind !== 'business' });
  const legal = kind !== 'business' && home.data?.legal?.needsReconsent ? home.data.legal : null;

  const link = useQuery({
    queryKey: ['verify', 'link', profileId, purpose],
    queryFn: () => api.sheetLink(profileId, purpose),
    enabled: profileId !== '' && !notOwner,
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
  const meetings = useMeetingsOn();
  // Nobody is asked to pay before an interview waits, whatever the switches say.
  const feeNow = paySwitch === 'on' && forFee && kind === 'job_seeker';
  const waitSwitch = forFee && paySwitch === 'loading';
  const beingChecked = home.data?.kind === 'job_seeker' && home.data.payment.status === 'confirming';
  const later = beingChecked ? FEE_BEING_CHECKED : meetings && kind !== 'referral_partner' ? FREE_TILL_MATCH[kind] : LATER[kind];

  if (kind === 'job_seeker' && !failed && !legal && token && !home.isLoading && !waitSwitch) {
    const toHome = <Btn label="Back to home" variant={meetings ? 'line' : 'primary'} onPress={finish} testID="j9-home" />;
    return (
      <SeekerSteps
        token={token}
        profileId={profileId}
        onFinished={finish}
        idFirst={meetings}
        after={
          feeNow
            ? undefined
            : {
                ...later,
                footer: (
                  <>
                    {meetings ? <Btn label="See the jobs that suit you" onPress={() => nav.go('J3Jobs')} testID="j9-jobs" /> : null}
                    {toHome}
                  </>
                ),
              }
        }
      />
    );
  }

  const moneyLater: ReactNode = (
    <>
      <Card variant="focus" tone="good" gap={6} testID="j9-later">
        <Txt v="h2">{later.title}</Txt>
        <Txt v="small" muted>{later.body}</Txt>
      </Card>
      {kind === 'referral_partner' ? <AskForCall profileId={profileId} topic="registration" testID="j9-call" /> : null}
      {meetings && kind === 'business' ? <Btn label="Go to Interviews" onPress={() => nav.go('B5Hiring')} testID="j9-hiring" /> : null}
      <Btn label="Back to home" variant="line" onPress={finish} testID="j9-home" />
    </>
  );

  let body: ReactNode;
  if (failed) body = <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void link.refetch())} />;
  else if (notOwner) body = <OwnerMustSign profileId={profileId} testID="j9-owner" />;
  else if (legal) body = <UpdatedTerms profileId={profileId} legal={legal} />;
  else if (!token || home.isLoading || kind === 'job_seeker') body = <LoadingBody />;
  else {
    const flow = { token, browserBusy: false, onFinished: finish, moneyLater };
    body = kind === 'business' ? <AgreementSteps {...flow} planRows={meetings ? positionRows : undefined} /> : <PartnerSteps {...flow} />;
  }

  return (
    <Screen
      testID="j9-verify-live"
      header={
        <Header
          back
          title={kind === 'business' && meetings ? 'Business agreement' : feeNow ? 'Confirm your interview' : TITLE[kind]}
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
