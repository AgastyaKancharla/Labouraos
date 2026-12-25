import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { useNav } from '../nav';
import { Card, Header, IconBtn, Li, List, Pill, Screen, Txt, ic, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, useMyProfile } from './accountParts';
import { useJobsAndPeople } from './interestParts';

/**
 * The business home, connected to Laboura's server (GET /me/profiles/:id/home): the real name, the real
 * Business ID and where the business check stands, in plain words, and the way to the connected set-up and
 * vacancies, People for your vacancies, Hiring and Your staff screens. No person, vacancy or amount is drawn on this screen itself, and
 * payment is not connected yet, so the screen says so.
 */

export interface HomeStatus {
  tone: Tone;
  pill: string;
  title: string;
  next: string;
}

/** Where the business stands, from the server's own tracker. */
export function businessStatus(home: BusinessHome): HomeStatus {
  if (home.suspension) return { tone: 'red', pill: 'On hold', title: 'Your business account is on hold', next: 'Talk to Laboura to know why and what to do next.' };
  const tracker = home.tracker;
  if (tracker.approval === 'approved') {
    return { tone: 'green', pill: 'Checked', title: 'Your business is checked', next: "Add your vacancies below. Laboura's team picks people who fit and fixes the interviews with you." };
  }
  if (tracker.approval === 'paused') return { tone: 'amber', pill: 'Paused', title: 'Your business is paused', next: 'Talk to Laboura to start again.' };
  if (tracker.visit === 'booked') return { tone: 'blue', pill: 'Visit booked', title: 'A Laboura visit to your shop is booked', next: 'After the visit, Laboura checks your business.' };
  if (tracker.agreement === 'signed') return { tone: 'blue', pill: 'Being checked', title: 'Laboura is checking your business', next: "The agreement is signed. The check is with Laboura's team." };
  return {
    tone: 'amber',
    pill: 'Not checked yet',
    title: 'Your details are with Laboura',
    next: 'Next come your photos and the business agreement. Do them under Set up and vacancies. Nothing is paid in this app.',
  };
}

export default function LiveB2Home() {
  const nav = useNav();
  const api = useCustomerApi();
  const mine = useMyProfile('business');
  const people = useJobsAndPeople();
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const data = home.data?.kind === 'business' ? home.data : null;

  const name = data?.name || mine.profile?.displayName || '';
  const code = data?.code ?? mine.profile?.code ?? null;
  const status = data ? businessStatus(data) : null;
  const failed = mine.error ?? (home.isError || (home.data && !data) ? (home.error ?? new Error('not a business home')) : null);

  return (
    <Screen
      testID="b2-home"
      header={<Header kicker="Business" title={name || 'Home'} sub={code ? `Business ID ${code}` : undefined} right={<IconBtn d={ic.user} label="Account" onPress={() => nav.go('B7Account')} />} />}
    >
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && !status ? <LoadingBody /> : null}
      {!failed && status && mine.profile ? (
        <>
          <Card variant="focus" tone={status.tone === 'green' ? 'good' : 'due'} gap={8} testID="b2-status">
            <Pill tone={status.tone}>{status.pill}</Pill>
            <Txt v="title">{status.title}</Txt>
            <Txt v="small" muted>
              {status.next}
            </Txt>
          </Card>
          <AskForCall profileId={mine.profile.id} topic={data?.tracker.approval === 'approved' ? 'business' : 'registration'} testID="b2-call" />
          <List>
            <Li title="Set up and vacancies" sub="Your business check, and add a vacancy" chevron onPress={() => nav.go('B8Setup')} testID="b2-setup" />
            <Li title="People for your vacancies" sub={people === 'off' ? 'Coming soon in the app' : 'People who suit your open vacancies'} chevron onPress={() => nav.go('B3People')} testID="b2-people" />
            <Li title="Hiring" sub="Your vacancies, the people shown and interviews" chevron onPress={() => nav.go('B5Hiring')} testID="b2-hiring" />
            <Li title="Your staff" sub="People you hired through Laboura" chevron onPress={() => nav.go('B6Staff')} testID="b2-staff" />
            <Li title="Account" sub="Help, privacy and log out" chevron last onPress={() => nav.go('B7Account')} testID="b2-account" />
          </List>
          <Txt v="note" testID="b2-soon">
            Payment in this app is coming soon.
          </Txt>
        </>
      ) : null}
    </Screen>
  );
}
