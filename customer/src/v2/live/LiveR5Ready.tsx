import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { t2 } from '../i18n';
import { useNav } from '../nav';
import { Btn, Card, Header, Icon, Li, List, Note, Pill, Screen, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody } from './accountParts';
import { HelpNote, PAUSED_TEXT, PAYOUT_CALL_TEXT, checksDone, checksLeftHere, partnerChecks, usePartner, type PartnerCheck } from './partnerParts';

/**
 * Partner "Before you can be paid", connected to Laboura's server (GET /me/profiles/:id/home `steps`):
 * the partner terms, the photo, the ID check and the payout details, each as the server reports it.
 * The first three are done in the app (J9Verify). The payout details need a code to the number: with codes on they
 * are typed under Payouts; until then the screen offers a real call-back request and Help. No UPI field here.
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

  return (
    <Screen testID="r5-ready" header={<Header back kicker={home ? t2('{n} of {total} done', { n: done, total: checks.length }) : undefined} title="Before you can be paid" />}>
      {partner.error ? <ErrorBody error={partner.error} onRetry={partner.retry} /> : null}
      {!partner.error && !home ? <LoadingBody /> : null}
      {!partner.error && home && partner.profile ? (
        <>
          {home.paused ? <HelpNote tone="warn" text={PAUSED_TEXT} testID="r5-paused" /> : null}
          <Card variant="focus" tone={allDone ? 'good' : 'due'} gap={8} testID="r5-status">
            <Pill tone={allDone ? 'green' : 'amber'}>{allDone ? 'All done' : t2('{n} still waiting', { n: checks.length - done })}</Pill>
            <Txt v="title">{allDone ? 'Your four checks are done' : 'Some checks are still waiting'}</Txt>
            <Txt v="small" muted>
              {allDone ? 'Laboura has your partner terms, photo, ID check and payout details.' : 'Laboura needs all four before it can pay you. You can still share your code and link.'}
            </Txt>
          </Card>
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
              {payoutHere ? (
                <Note tone="info">You add your payout details under Payouts.</Note>
              ) : (
                <>
                  <HelpNote tone="info" text={PAYOUT_CALL_TEXT} testID="r5-payout-help" />
                  <AskForCall profileId={partner.profile.id} topic="registration" testID="r5-call" />
                </>
              )}
            </>
          )}
          <Btn label="See payouts" variant="line" to="R4Payouts" testID="r5-payouts" />
        </>
      ) : null}
    </Screen>
  );
}
