import { View } from 'react-native';
import type { Journey, JourneyEntry } from '@/api/types';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { t2 } from '../i18n';
import { formatDayIst } from '../i18n/format';
import { useNav } from '../nav';
import { Bar, Between, Btn, C, Card, Col, Header, Hero, Li, List, Note, Pill, Row, Screen, Sec, Stat, Txt } from '../ui';
import { WARNING_WORDS, addressOf, interviewKind, newestFirst, openOffers, salaryWords, statusOf, titleOf, useMyJourney, waitingOf, whenIst } from './journeyParts';
import { useMeetingsOn, usePaySwitch } from './payParts';
import { plainError } from './jobSeekerForm';

/**
 * "My jobs", connected (the remade J7MyJobs on Laboura's real server): the whole journey as the
 * server keeps it, newest first (profile sent, offers, interviews, results), the server's own counts,
 * its day count while the guarantee runs, and the warnings with their dates. Nothing here is the new
 * "3 jobs" promise: the server does not run it yet. The reasons a business or the team wrote for a
 * result or a cancelled interview are staff words and are left out.
 */

/** The lines under a step: only what the server sent for it. `running` = the guarantee, only while it runs. */
export function detailsOf(e: JourneyEntry, running: Journey['guarantee']): string[] {
  const out: string[] = [];
  const meet = (iso: string) => [whenIst(iso), interviewKind(e)].filter(Boolean).join(' · ');
  if (e.kind === 'offer') {
    const salary = salaryWords(e);
    if (salary) out.push(salary);
    if (e.startsAt) out.push(t2('Interview: {when}', { when: meet(e.startsAt) }));
    if (e.canReply && e.replyDueAt) out.push(t2('Reply by {when}', { when: whenIst(e.replyDueAt) }));
  }
  if (e.kind === 'interview_booked') {
    if (e.startsAt) out.push(meet(e.startsAt));
    const address = addressOf(e);
    if (address) out.push(address);
  }
  if (e.kind === 'interview_done' && e.result === 'selected') {
    if (e.selectedSalaryPaise) out.push(t2('Salary {amount}', { amount: rupees(e.selectedSalaryPaise) }));
    if (e.joiningDate) out.push(t2('Joining on {date}', { date: formatDayIst(e.joiningDate) }));
  }
  if (e.kind === 'interview_done' && e.result === 'not_selected') {
    out.push(running ? t2('Not selected this time. This is not a warning, and your {n} days continue.', { n: running.of }) : 'Not selected this time. This is not a warning.');
  }
  if (e.kind === 'interview_rescheduled' && e.newStartsAt) out.push(t2('New time: {when}', { when: whenIst(e.newStartsAt) }));
  return out;
}

export default function LiveJ7MyJobs() {
  const nav = useNav();
  const { t } = useI18n();
  const mine = useMyJourney();
  const now = useNow();

  const data = mine.data;
  const guarantee = data?.guarantee ?? null;
  const entries = data ? newestFirst(data.entries) : [];
  const waitingOffers = data ? openOffers(data).length : 0;
  const hits = data ? [...data.hits].sort((a, b) => b.at.localeCompare(a.at)) : [];
  const payOn = usePaySwitch() === 'on';
  const meetings = useMeetingsOn();
  const waiting = waitingOf(mine.home, payOn, meetings);
  // After the last warning the server stops offers: said even when there are earlier steps to show.
  const paused = mine.home?.guarantee.status === 'deactivated';

  // Paid interviews on: the promise is the fee back when nobody selects the person in 30 days. Selected, it has done its work.
  const selected = meetings && entries.some((e) => e.kind === 'interview_done' && e.result === 'selected');

  const open = (e: JourneyEntry): (() => void) | undefined => {
    if (e.kind === 'offer' && e.canReply) return () => nav.go('J5Requests');
    const interviewId = e.interviewId;
    if (e.kind === 'interview_booked' && interviewId) return () => nav.go('J6Interview', { interviewId });
    return undefined;
  };

  return (
    <Screen testID="j7-my-jobs" header={<Header back title="My jobs" sub="Your offers, interviews and results" />}>
      {mine.loading ? <Txt v="note" testID="j7-loading">Loading…</Txt> : null}

      {mine.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, mine.error)}</Note>
          <Btn label="Try again" variant="line" onPress={mine.retry} testID="j7-retry" />
        </>
      ) : null}

      {data ? (
        <>
          {guarantee && !paused && !selected ? (
            <View testID="j7-guarantee">
              <Hero gap={10}>
                <Txt v="title" size={18} color={C.white}>{t2('Your {n}-day guarantee', { n: guarantee.of })}</Txt>
                <Between>
                  <Txt v="hs" w={600}>{t2('Day {n} of {total}', { n: guarantee.day, total: guarantee.of })}</Txt>
                  <Txt v="hs" w={600}>{t2(Date.parse(guarantee.endsAt) > now ? 'Ends {date}' : 'Ended {date}', { date: formatDayIst(guarantee.endsAt) })}</Txt>
                </Between>
                <Bar pct={guarantee.of > 0 ? (guarantee.day / guarantee.of) * 100 : 0} on="hero" />
              </Hero>
            </View>
          ) : null}

          <View testID="j7-counts">
            <Row gap={8} align="stretch">
              <Stat value={String(data.counts.shared)} label="Profile sent" />
              <Stat value={String(data.counts.offers)} label="Offers" />
              <Stat value={String(data.counts.interviews)} label="Interviews" />
            </Row>
          </View>

          {waitingOffers > 0 ? (
            <Card variant="focus" tone="due" gap={4} onPress={() => nav.go('J5Requests')} testID="j7-answer">
              <Txt v="h2">{waitingOffers === 1 ? '1 offer is waiting for your answer' : t2('{n} offers are waiting for your answer', { n: waitingOffers })}</Txt>
              <Txt v="small" muted>Tap to say yes or no.</Txt>
            </Card>
          ) : null}

          {waiting && (entries.length === 0 || paused) ? (
            <Card variant="focus" gap={6} testID="j7-waiting">
              <Txt v="h2">{waiting.title}</Txt>
              <Txt v="small" muted>{waiting.body}</Txt>
            </Card>
          ) : null}

          {entries.length === 0 ? (
            waiting || !mine.homeSettled ? null : (
              <Card gap={6} testID="j7-empty">
                <Txt v="h2">Nothing here yet</Txt>
                <Txt v="small" muted>
                  {'Every step of your job search will show here.'}
                </Txt>
              </Card>
            )
          ) : (
            <>
              <Sec title="Everything so far" />
              {entries.map((e) => {
                const status = statusOf(e);
                return (
                  <Card key={e.id} variant="flat" gap={6} onPress={open(e)} testID={`j7-entry-${e.id}`}>
                    <Between style={{ flexWrap: 'wrap' }}>
                      <Pill tone={status.tone}>{status.label}</Pill>
                      <Txt v="tiny" muted>{formatDayIst(e.at)}</Txt>
                    </Between>
                    <Txt v="small" w={700}>{titleOf(e)}</Txt>
                    {detailsOf(e, mine.running ? guarantee : null).map((line) => (
                      <Txt key={line} v="small" muted>{line}</Txt>
                    ))}
                    {e.hit ? <Txt v="small" w={600} color={C.redText}>This counted as a warning.</Txt> : null}
                  </Card>
                );
              })}
            </>
          )}

          <Between style={{ marginTop: 8, minHeight: 28 }}>
            <Txt v="h2">Warnings</Txt>
            <Txt v="tiny" muted w={600} testID="j7-warning-count">{t2('{n} of {total}', { n: data.counts.hits, total: data.counts.hitsMax })}</Txt>
          </Between>
          <Card gap={10} testID="j7-warnings">
            {hits.length === 0 ? (
              <Txt v="small" w={700}>{data.counts.hits === 0 ? 'No warnings.' : 'The details of your warnings are not here. Talk to Laboura from Help.'}</Txt>
            ) : (
              <Col gap={10}>
                {hits.map((h) => (
                  <Col key={h.id} gap={2}>
                    <Txt v="small" w={700} muted={h.reversed}>{WARNING_WORDS[h.reason]}</Txt>
                    <Txt v="tiny" muted>{h.reversed ? t2('{date} · Removed by our team', { date: formatDayIst(h.at) }) : formatDayIst(h.at)}</Txt>
                  </Col>
                ))}
              </Col>
            )}
            <Txt v="small" muted>
              {t2('{max} warnings pause your profile, with no refund. You have {left} left.', { max: data.counts.hitsMax, left: Math.max(0, data.counts.hitsMax - data.counts.hits) })}
            </Txt>
            <Txt v="link" onPress={() => nav.go(hits.some((h) => !h.reversed) ? 'Q4Appeal' : 'X2Help')} testID="j7-warning-help">Think a warning is wrong? Ask us to check</Txt>
          </Card>

          <List>
            <Li title="Interviews" sub="Your matches and interviews" chevron onPress={() => nav.go('J5Requests')} testID="j7-offers" />
            <Li title="Help" sub="Talk to Laboura" chevron last onPress={() => nav.go('X2Help')} testID="j7-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
