import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { rupees } from '@/lib/money';
import { asTyped, t2 } from '../i18n';
import { useNav } from '../nav';
import { Btn, Card, Header, IconBtn, Li, List, Pill, Screen, Sec, Tabs, Txt, ic } from '../ui';
import { DeletionCard, ErrorBody, LoadingBody, TermsChangedCard, useMyProfile } from './accountParts';
import { checksDone, rewardOf } from './partnerParts';

/**
 * The referral partner's home, connected to Laboura's server (GET /me/profiles/:id/home): the normal home with its
 * tabs, from the first minute after sign-up (owner, 25 Dec 2026: no status card in the way, and no call button; the
 * call-back is under Help). Referring someone comes first; the partner's checks are one line. The reward for one
 * person who joins a job is the server's own figure, or it is not shown. A paused partner is told so at the top.
 */
export default function LiveR2Home() {
  const nav = useNav();
  const api = useCustomerApi();
  const mine = useMyProfile('referral_partner');
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const data = home.data?.kind === 'referral_partner' ? home.data : null;

  const name = data?.name || mine.profile?.displayName || '';
  const code = data?.code ?? mine.profile?.code ?? null;
  const reward = rewardOf(data);
  const failed = mine.error ?? (home.isError || (home.data && !data) ? (home.error ?? new Error('not a partner home')) : null);

  return (
    <Screen
      testID="r2-home"
      tabs={<Tabs kind="ref" active="home" plain />}
      header={
        <Header
          kicker="Referral partner"
          title={name ? asTyped(name) : 'Home'}
          sub={code ? t2('Your code {code}', { code }) : undefined}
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
      {!failed && !data ? <LoadingBody /> : null}
      {!failed && data ? (
        <>
          <DeletionCard />
          <TermsChangedCard kind="referral_partner" needed={data.legal?.needsReconsent === true} />
          {data.paused ? (
            <Card variant="focus" tone="due" gap={8} testID="r2-paused">
              <Pill tone="amber">Paused</Pill>
              <Txt v="title">Your partner account is paused</Txt>
              <Txt v="small" muted>Talk to Laboura to start again.</Txt>
            </Card>
          ) : null}

          <Card variant="focus" gap={8}>
            <Txt v="title">Refer someone</Txt>
            <Txt v="small" muted testID="r2-reward">
              {reward !== null ? t2('You earn {amount} when a person you referred joins a job.', { amount: rupees(reward) }) : 'You earn when a person you referred joins a job.'}
            </Txt>
            <Btn label="Share your code" onPress={() => nav.go('R3Refer')} testID="r2-refer" />
          </Card>

          <Sec title="Your money" />
          <List>
            <Li title="Payouts and your people" sub="What Laboura paid you and what is coming" chevron onPress={() => nav.go('R4Payouts')} testID="r2-payouts" />
            <Li title="Before you can be paid" sub={t2('{n} of {total} checks done', { n: checksDone(data), total: 4 })} chevron last onPress={() => nav.go('R5Ready')} testID="r2-ready" />
          </List>

          <List>
            <Li title="Talk to Laboura" sub="Help, phone and email" chevron last onPress={() => nav.go('X2Help')} testID="r2-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
