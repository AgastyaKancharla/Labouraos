import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ReferralHome } from '@/api/types';
import { useNav } from '../nav';
import { Card, Header, IconBtn, Li, List, Pill, Screen, Txt, ic, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';

/**
 * The referral partner's home, connected to Laboura's server (GET /me/profiles/:id/home): the real name,
 * the real partner code and where the partner's checks stand, in plain words. Sharing, the people referred
 * and earnings are not connected yet, so the screen says so and shows none.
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
  if (home.steps.upi !== 'done') left.push('your UPI ID');
  if (left.length === 0) {
    return { tone: 'green', pill: 'Checks done', title: 'Your checks are done', next: 'Sharing your code and seeing your earnings come in the next version of the app.' };
  }
  return {
    tone: 'amber',
    pill: 'Checks not finished',
    title: 'Your details are with Laboura',
    next: `Before you can be paid, these are still to do: ${left.join(', ')}. They are not in this version of the app yet. Nothing is signed here.`,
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
  const failed = mine.error ?? (home.isError || (home.data && !data) ? (home.error ?? new Error('not a partner home')) : null);

  return (
    <Screen
      testID="r2-home"
      header={<Header kicker="Referral partner" title={name || 'Home'} sub={code ? `Your code ${code}` : undefined} right={<IconBtn d={ic.user} label="Me" onPress={() => nav.go('R6Me')} />} />}
    >
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && !status ? <LoadingBody /> : null}
      {!failed && status && mine.profile ? (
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
            <Li title="Me" sub="Help, privacy and log out" chevron last onPress={() => nav.go('R6Me')} testID="r2-me" />
          </List>
          <Txt v="note" testID="r2-soon">
            Sharing your code, the people you referred and your earnings are coming soon in this app.
          </Txt>
        </>
      ) : null}
    </Screen>
  );
}
