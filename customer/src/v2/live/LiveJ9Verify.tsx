import { useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileKind, SheetPurpose } from '@/api/types';
import { AgreementSteps } from '@/screens/Verify/AgreementSteps';
import { JobSeekerSteps } from '@/screens/Verify/JobSeekerSteps';
import { PartnerSteps } from '@/screens/Verify/PartnerSteps';
import { UpdatedTerms } from '@/screens/UpdatedTerms';
import { tokenFromLink } from '@/verify/stepsApi';
import type { AgreementDetails } from '@/verify/types';
import { rupees } from '@/lib/money';
import { t2 } from '../i18n';
import { useNav, useParams } from '../nav';
import { Btn, C, Card, Header, Screen, Txt } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, OwnerMustSign, isBusinessOwner, useMyProfile } from './accountParts';
import { HOME_SCREEN } from './liveScreens';
import { useMeetingsOn, usePaySwitch } from './payParts';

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
 * Paying switched off (`usePaySwitch`, the server's switch): the job seeker's fee and the first hire are then never opened. Switched on,
 * the job seeker goes on to the server's own terms and UPI payment, and a business gets a button to its fee page
 * after signing. The partner's payout details are never opened here: they need a code.
 *
 * When Laboura's terms have changed since the person accepted them, the new terms come first (the server refuses a
 * payment before that). A business signs its new agreement in its own steps here.
 */

const PURPOSE: Record<ProfileKind, Exclude<SheetPurpose, 'document'>> = { job_seeker: 'registration', business: 'business_agreement', referral_partner: 'referral_registration' };
const TITLE: Record<ProfileKind, string> = { job_seeker: 'Finish your sign-up', business: 'Photos and agreement', referral_partner: 'Your partner checks' };

export function kindOf(raw: string | undefined): ProfileKind {
  return raw === 'business' || raw === 'referral_partner' ? raw : 'job_seeker';
}

const LATER: Record<ProfileKind, { title: string; body: string }> = {
  job_seeker: { title: 'Your ID check is done', body: 'Only the fee is left. Nothing is paid here. Ask for a call and our team will tell you the next step.' },
  business: { title: 'Your agreement is signed', body: 'Nothing is paid here.' },
  referral_partner: { title: 'Your ID check is done', body: 'Only your payout details are left. Ask for a call and our team will tell you how to give them.' },
};

/** What follows the agreement once paying is switched on. */
const BUSINESS_PAY_NEXT = { title: 'Your agreement is signed', body: 'Your first hire fee is on the next page. Nothing is paid until you pay there.' };

/** Paid interviews on: what is free, and when money is asked for. */
const FREE_TILL_MATCH = {
  job_seeker: { title: 'You are ready', body: 'Look at jobs and tap Interested: it is free. You pay the fee only when an interview is waiting for you.' },
  business: { title: 'Your agreement is signed', body: 'Now pick the times for your interview under Hiring. You pay only after you and a person both say yes.' },
} as const;

/** The fee was paid already and is not matched yet (for example on a link Laboura's team sent), while paying here is off. */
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

const FEE_BEING_CHECKED = { title: 'Your ID check is done', body: "Your payment is being checked: our team is looking for it in Laboura's bank. Do not pay again." };

export default function LiveJ9Verify() {
  const nav = useNav();
  const payOn = usePaySwitch() === 'on';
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
  // Paid interviews on: the job seeker's fee opens only from an interview that waits (`pay=1`), and a business pays after a match.
  const meetings = useMeetingsOn();
  const businessPay = payOn && kind === 'business' && !meetings;
  const feeNow = payOn && (!meetings || forFee);
  const beingChecked = home.data?.kind === 'job_seeker' && home.data.payment.status === 'confirming';
  const later = businessPay ? BUSINESS_PAY_NEXT : beingChecked ? FEE_BEING_CHECKED : meetings && kind !== 'referral_partner' ? FREE_TILL_MATCH[kind] : LATER[kind];

  const moneyLater: ReactNode = (
    <>
      <Card variant="focus" tone="good" gap={6} testID="j9-later">
        <Txt v="h2">{later.title}</Txt>
        <Txt v="small" muted>{later.body}</Txt>
      </Card>
      {businessPay ? <Btn label="See my first hire fee" onPress={() => nav.go('P1Pay', { for: 'business' })} testID="j9-first-hire" /> : null}
      {kind === 'business' || (meetings && kind === 'job_seeker') ? null : <AskForCall profileId={profileId} topic={kind === 'job_seeker' ? 'payment' : 'registration'} testID="j9-call" />}
      {meetings && !businessPay && kind === 'business' ? <Btn label="Go to Hiring" onPress={() => nav.go('B5Hiring')} testID="j9-hiring" /> : null}
      {meetings && kind === 'job_seeker' ? <Btn label="See the jobs that suit you" onPress={() => nav.go('J3Jobs')} testID="j9-jobs" /> : null}
      <Btn label="Back to home" variant="line" onPress={finish} testID="j9-home" />
    </>
  );

  let body: ReactNode;
  if (failed) body = <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void link.refetch())} />;
  else if (notOwner) body = <OwnerMustSign profileId={profileId} testID="j9-owner" />;
  else if (legal) body = <UpdatedTerms profileId={profileId} legal={legal} />;
  else if (!token || home.isLoading) body = <LoadingBody />;
  else {
    // The e-Aadhaar PDF is left out here: it opens the web page of the same link, which goes on to the payment.
    // Paying switched on: only the job seeker's own payment step opens (no `moneyLater`), with the server's terms and amount.
    const flow = { token, browserBusy: false, onFinished: finish, moneyLater: feeNow && kind === 'job_seeker' ? undefined : moneyLater };
    body = kind === 'job_seeker' ? <JobSeekerSteps {...flow} idFirst={meetings} /> : kind === 'business' ? <AgreementSteps {...flow} planRows={meetings ? positionRows : undefined} /> : <PartnerSteps {...flow} />;
  }

  return (
    <Screen
      testID="j9-verify-live"
      header={
        <Header
          back
          title={kind === 'business' && meetings ? 'Business agreement' : kind === 'job_seeker' && meetings ? (feeNow ? 'Confirm your interview' : 'Photo and ID check') : TITLE[kind]}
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
