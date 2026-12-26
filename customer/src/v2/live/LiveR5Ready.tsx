import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { rupees } from '@/lib/money';
import { t2 } from '../i18n';
import { useNav } from '../nav';
import { Btn, C, Card, Col, Header, Icon, Li, List, Note, Pill, Screen, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { PartnerCard, usePartnerDetails, waitingPaise } from './designPartner';
import { HelpNote, PAUSED_TEXT, PAYOUT_CALL_TEXT, checksDone, checksLeftHere, partnerChecks, rewardOf, usePartner, type PartnerCheck } from './partnerParts';

/**
 * Partner "Before you can be paid", connected to Laboura's server (GET /me/profiles/:id/home `steps`):
 * the partner terms, the photo, the ID check and the payout details, each as the server reports it.
 * The first three are done in the app (J9Verify). The payout details need a code to the number: with codes on they
 * are typed under Payouts; until then Help is where to ask for the call. No UPI field here.
 * Drawn as the design's R5Ready: the first page with the four checks while one is left, the partner's card when all are done.
 */

function checkPill(check: PartnerCheck): { words: string; tone: Tone } {
  if (check.state === 'done') return { words: 'Done', tone: 'green' };
  if (check.state === 'in_progress') return { words: 'Not done yet', tone: 'amber' };
  return { words: 'Waiting', tone: 'grey' };
}

export default function LiveR5Ready() {
  const nav = useNav();
  const partner = usePartner();
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const payoutHere = config.data?.pinNeedsCode === true;
  const home = partner.home;
  const checks = home ? partnerChecks(home) : [];
  const done = home ? checksDone(home) : 0;
  const allDone = home !== null && done === checks.length;
  const details = usePartnerDetails(partner.profile?.id ?? '');
  const waiting = home ? waitingPaise(home) : 0;

  return (
    <Screen
      testID="r5-ready"
      header={
        <Header
          back
          kicker={home ? t2('{n} of {total} done', { n: done, total: checks.length }) : undefined}
          title={allDone ? 'All set' : 'Before you can be paid'}
          progress={home ? Math.round((done / checks.length) * 100) : undefined}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.go('X2Help')} style={{ paddingVertical: 12 }} testID="r5-help">
              Need help?
            </Txt>
          }
        />
      }
    >
      {partner.error ? <ErrorBody error={partner.error} onRetry={partner.retry} /> : null}
      {!partner.error && !home ? <LoadingBody /> : null}
      {!partner.error && home && partner.profile ? (
        <>
          {home.paused ? <HelpNote tone="warn" text={PAUSED_TEXT} testID="r5-paused" /> : null}
          {allDone ? (
            <>
              <View testID="r5-status">
                <Col gap={4} style={{ alignItems: 'center' }}>
                  <Txt v="big" center>Your four checks are done</Txt>
                  <Txt v="note" center>
                    {waiting > 0
                      ? t2('{amount} is waiting. It reaches you after Laboura approves it.', { amount: rupees(waiting) })
                      : 'Laboura has your partner terms, photo, ID check and payout details.'}
                  </Txt>
                </Col>
              </View>
              <View testID="r5-card">
                <PartnerCard name={details?.name ?? partner.profile.displayName} code={home.code ?? partner.profile.code} role={details?.role} area={details?.area} reward={rewardOf(home)} home={home} />
              </View>
            </>
          ) : (
            <Card variant="focus" gap={8} testID="r5-status">
              <Pill tone="orange">{t2('{n} still waiting', { n: checks.length - done })}</Pill>
              <Txt v="h2">{waiting > 0 ? t2('{amount} is waiting for you', { amount: rupees(waiting) }) : 'Some checks are still waiting'}</Txt>
              <Txt v="small" muted>Laboura needs all four before it can pay you. You can still share your code and link.</Txt>
            </Card>
          )}
          <List>
            {checks.map((check, i) => {
              const pill = checkPill(check);
              const tone: Tone = check.state === 'done' ? 'green' : 'blue';
              return (
                <Li
                  key={check.key}
                  left={
                    <Tile small tone={tone}>
                      {check.state === 'done' ? <Icon d={ic.check} size={18} color={tileFg(tone)} sw={3} /> : String(i + 1)}
                    </Tile>
                  }
                  title={check.title}
                  sub={check.why}
                  right={<Pill tone={pill.tone}>{pill.words}</Pill>}
                  last={i === checks.length - 1}
                  testID={`r5-check-${check.key}`}
                />
              );
            })}
          </List>
          {allDone ? null : (
            <>
              {checksLeftHere(home) ? <Btn label="Do my checks now" onPress={() => nav.go('J9Verify', { for: 'referral_partner' })} testID="r5-do" /> : null}
              {payoutHere ? <Note tone="info">You add your payout details under Payouts.</Note> : <HelpNote tone="info" text={PAYOUT_CALL_TEXT} testID="r5-payout-help" />}
            </>
          )}
          <Txt v="note">Your own code never pays you for yourself.</Txt>
          <Btn label="See payouts" variant={allDone ? 'primary' : 'line'} to="R4Payouts" testID="r5-payouts" />
        </>
      ) : null}
    </Screen>
  );
}
