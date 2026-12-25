import { t2 } from '../i18n';
import { useNav } from '../nav';
import { Btn, Card, Header, Icon, Li, List, Pill, Screen, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody } from './accountParts';
import { HelpNote, NEEDS_CODE_TEXT, PAUSED_TEXT, checksDone, checksLeftHere, partnerChecks, usePartner, type PartnerCheck } from './partnerParts';

/**
 * Partner "Before you can be paid", connected to Laboura's server (GET /me/profiles/:id/home `steps`):
 * the partner terms, the photo, the ID check and the payout details, each as the server reports it.
 * The first three are done in the app (J9Verify). The payout details need a 6-digit code that cannot be sent
 * yet, so the screen says so and offers a real call-back request and Help. No UPI field here.
 */

function checkPill(check: PartnerCheck): { words: string; tone: Tone } {
  if (check.state === 'done') return { words: 'Done', tone: 'green' };
  if (check.state === 'in_progress') return { words: 'Not done yet', tone: 'amber' };
  return { words: 'Waiting', tone: 'grey' };
}

export default function LiveR5Ready() {
  const nav = useNav();
  const partner = usePartner();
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
              <HelpNote tone="info" text={NEEDS_CODE_TEXT} testID="r5-needs-code" />
              <AskForCall profileId={partner.profile.id} topic="registration" testID="r5-call" />
            </>
          )}
          <Btn label="See payouts" variant="line" to="R4Payouts" testID="r5-payouts" />
        </>
      ) : null}
    </Screen>
  );
}
