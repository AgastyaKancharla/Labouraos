import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome } from '@/api/types';
import { asTyped, t2 } from '../i18n';
import { useNav } from '../nav';
import { Btn, Card, Header, IconBtn, Li, List, Pill, Screen, Sec, Tabs, Txt, ic, type Tone } from '../ui';
import { DeletionCard, ErrorBody, LoadingBody, TermsChangedCard, useMyProfile } from './accountParts';
import { useJobsAndPeople } from './interestParts';
import { MatchNews } from './matchParts';
import { useMeetingsOn } from './payParts';
import { ShopNews } from './shopParts';

/**
 * The business home, connected to Laboura's server (GET /me/profiles/:id/home): the normal home with its tabs, from
 * the first minute after sign-up (owner, 25 Dec 2026: no status card in the way, and no call button; the call-back is
 * under Help). People, vacancies and interviews first; where the business check stands is one line. A business on
 * hold or paused is told so at the top. No person, vacancy or amount is drawn on this screen itself.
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
  if (tracker.approval === 'paused') return { tone: 'amber', pill: 'Paused', title: 'Your business is paused', next: 'Talk to Laboura to start again.' };
  if (tracker.approval === 'approved') {
    return { tone: 'green', pill: 'Checked', title: 'Your business is checked', next: 'Add your vacancies below. People who fit show under People.' };
  }
  if (tracker.visit === 'booked') return { tone: 'blue', pill: 'Visit booked', title: 'A Laboura visit to your shop is booked', next: 'After the visit, Laboura checks your business.' };
  if (tracker.agreement === 'signed') return { tone: 'blue', pill: 'Signed', title: 'Your agreement is signed', next: 'Laboura calls you if anything else is needed.' };
  return {
    tone: 'amber',
    pill: 'Not checked yet',
    title: 'Your photos and agreement are still to do',
    next: 'Do them under Set up and vacancies. Nothing is paid in these steps.',
  };
}

export default function LiveB2Home() {
  const nav = useNav();
  const api = useCustomerApi();
  const mine = useMyProfile('business');
  const people = useJobsAndPeople();
  const meetings = useMeetingsOn();
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const data = home.data?.kind === 'business' ? home.data : null;

  const name = data?.name || mine.profile?.displayName || '';
  const code = data?.code ?? mine.profile?.code ?? null;
  const status = data ? businessStatus(data) : null;
  const failed = mine.error ?? (home.isError || (home.data && !data) ? (home.error ?? new Error('not a business home')) : null);

  const stopped = data !== null && (Boolean(data.suspension) || data.tracker.approval === 'paused');

  // Kept as a draft with the sign-up: nobody sees it before the business opens it.
  const drafts = meetings && !stopped ? (data?.vacancies ?? []).filter((v) => v.status === 'draft') : [];

  return (
    <Screen
      testID="b2-home"
      tabs={<Tabs kind="biz" active="home" plain />}
      header={
        <Header
          kicker="Business"
          title={name ? asTyped(name) : 'Home'}
          sub={code ? t2('Business ID {code}', { code }) : undefined}
          right={
            <>
              <IconBtn d={ic.help} label="Help" onPress={() => nav.go('X2Help')} />
              <IconBtn d={ic.bell} label="Alerts" onPress={() => nav.go('X1Alerts')} />
            </>
          }
        />
      }
    >
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && !status ? <LoadingBody /> : null}
      {!failed && status ? (
        <>
          <DeletionCard />
          <TermsChangedCard kind="business" needed={data?.legal?.needsReconsent === true} />
          {stopped ? (
            <Card variant="focus" tone="due" gap={8} testID="b2-stopped">
              <Pill tone={status.tone}>{status.pill}</Pill>
              <Txt v="title">{status.title}</Txt>
              <Txt v="small" muted>
                {status.next}
              </Txt>
            </Card>
          ) : null}

          <MatchNews side="business" profileId={profileId} testID="b2-match" />
          {drafts.length > 0 ? (
            <Card variant="focus" tone="due" gap={6} testID="b2-draft">
              <Txt v="h2">{drafts.length === 1 && drafts[0]?.trade ? t2('Your {work} vacancy is not open yet', { work: t2(drafts[0].trade) }) : 'Your vacancies are not open yet'}</Txt>
              <Txt v="small" muted>Open it with your PIN. Then you see the people who suit it.</Txt>
              <Btn label="Open my vacancy" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('B8Setup', { open: '1' })} testID="b2-draft-go" />
            </Card>
          ) : null}
          {stopped ? null : <ShopNews profileId={profileId} />}

          <Sec title="People for your vacancies" />
          {people === 'off' ? (
            <Card gap={6} testID="b2-people-off">
              <Txt v="lbl">No people to look through yet</Txt>
              <Txt v="small" muted>
                People who suit your vacancies will show here. Your interviews are under Hiring.
              </Txt>
            </Card>
          ) : (
            <List>
              <Li title="See people" sub="People who suit your open vacancies" chevron last onPress={() => nav.replace('B3People')} testID="b2-people" />
            </List>
          )}

          <Sec title="Your hiring" />
          <List>
            <Li title="Add a vacancy" sub="Tell us who you need" chevron onPress={() => nav.go('B8Setup', { add: '1' })} testID="b2-add" />
            <Li title="Hiring" sub="Your vacancies, the people shown and interviews" chevron onPress={() => nav.go('B5Hiring')} testID="b2-hiring" />
            <Li title="Your staff" sub="People you hired through Laboura" chevron last onPress={() => nav.go('B6Staff')} testID="b2-staff" />
          </List>

          <List>
            <Li title="Set up and vacancies" sub={meetings ? 'Your vacancies, your shop and the agreement' : status.title} chevron onPress={() => nav.go('B8Setup')} testID="b2-setup" />
            <Li title="Talk to Laboura" sub="Help, phone and email" chevron last onPress={() => nav.go('X2Help')} testID="b2-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
