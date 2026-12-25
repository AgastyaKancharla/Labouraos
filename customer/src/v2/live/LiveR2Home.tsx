import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ReferralHome } from '@/api/types';
import { rupees } from '@/lib/money';
import { useNav } from '../nav';
import { Card, Header, IconBtn, Li, List, Pill, Screen, Txt, ic, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { checksDone, checksLeftHere, rewardOf } from './partnerParts';

/**
 * The referral partner's home, connected to Laboura's server (GET /me/profiles/:id/home): the real name,
 * the real partner code and where the partner's checks stand, in plain words, with the way to the partner's
 * other connected screens (refer someone, payouts and people, what is left before being paid). The reward for
 * one person who joins a job is the server's own figure, or it is not shown.
 */

export interface PartnerStatus {
  tone: Tone;
  pill: string;
  title: string;
  next: string;
}

/** Where the partner stands, from the server's own steps. */
export function partnerStatus(home: ReferralHome): PartnerStatus {
  if (home.paused) return { tone: 'amber', pill: 'Paused', title: 'Your partner account is paused', next: 'Talk to Laboura to start again.' };
  const left: string[] = [];
  if (home.steps.terms !== 'done') left.push('the partner terms');
  if (home.steps.selfie !== 'done') left.push('your photo');
  if (home.steps.idCheck !== 'done') left.push('the ID check');
  if (home.steps.upi !== 'done') left.push('your payout details');
  if (left.length === 0) {
    return { tone: 'green', pill: 'Checks done', title: 'Your checks are done', next: 'Share your code and see your payouts below.' };
  }
  return {
    tone: 'amber',
    pill: 'Checks not finished',
    title: 'Your details are with Laboura',
    next: `Before you can be paid, these are still to do: ${left.join(', ')}. ${checksLeftHere(home) ? 'Do them under Before you can be paid.' : 'They need a 6-digit code that this app cannot send yet.'}`,
  };
}

export default function LiveR2Home() {
  const nav = useNav();
  const api = useCustomerApi();
  const mine = useMyProfile('referral_partner');
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const data = home.data?.kind === 'referral_partner' ? home.data : null;

  const name = data?.name || mine.profile?.displayName || '';
  const code = data?.code ?? mine.profile?.code ?? null;
  const status = data ? partnerStatus(data) : null;
  const reward = rewardOf(data);
  const failed = mine.error ?? (home.isError || (home.data && !data) ? (home.error ?? new Error('not a partner home')) : null);

  return (
    <Screen
      testID="r2-home"
      header={<Header kicker="Referral partner" title={name || 'Home'} sub={code ? `Your code ${code}` : undefined} right={<IconBtn d={ic.user} label="Me" onPress={() => nav.go('R6Me')} />} />}
    >
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && !status ? <LoadingBody /> : null}
      {!failed && status && data && mine.profile ? (
        <>
          <Card variant="focus" tone={status.tone === 'green' ? 'good' : 'due'} gap={8} testID="r2-status">
            <Pill tone={status.tone}>{status.pill}</Pill>
            <Txt v="title">{status.title}</Txt>
            <Txt v="small" muted>
              {status.next}
            </Txt>
          </Card>
          <AskForCall profileId={mine.profile.id} topic={status.tone === 'green' ? 'referral' : 'registration'} testID="r2-call" />
          <List>
            <Li title="Refer someone" sub="Your code, your link, or send us their number" chevron onPress={() => nav.go('R3Refer')} testID="r2-refer" />
            <Li title="Payouts and your people" sub="What Laboura paid you and what is coming" chevron onPress={() => nav.go('R4Payouts')} testID="r2-payouts" />
            <Li title="Before you can be paid" sub={`${checksDone(data)} of 4 checks done`} chevron onPress={() => nav.go('R5Ready')} testID="r2-ready" />
            <Li title="Me" sub="Help, privacy and log out" chevron last onPress={() => nav.go('R6Me')} testID="r2-me" />
          </List>
          {reward !== null ? (
            <Txt v="note" testID="r2-reward">
              {`You earn ${rupees(reward)} when a person you referred joins a job.`}
            </Txt>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
