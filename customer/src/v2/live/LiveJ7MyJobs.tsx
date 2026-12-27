import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Journey, JourneyEntry } from '@/api/types';
import type { Match } from '@/api/meetings';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { t2 } from '../i18n';
import { formatDayIst } from '../i18n/format';
import { useNav } from '../nav';
import { Bar, Between, Btn, C, Card, Col, Glass, Grid, Header, Hero, Icon, Li, List, Note, Pill, Row, Screen, Sec, Seg, Tabs, Txt, ic } from '../ui';
import { BigTile, EmptyVisits, JourneyCard, RowIcon } from './designVisits';
import { WARNING_WORDS, newestFirst, openOffers, resultDue, titleOf, upcomingInterviews, useMyJourney, waitingOf } from './journeyParts';
import { MatchVisit, seekerTab, useMatches } from './matchParts';
import { plainError } from './jobSeekerForm';

/**
 * "My jobs", connected (the remade J7MyJobs on Laboura's real server): the design's page drawn from the server's journey.
 * The three numbers are counted from its steps, the blue card is its day count while one runs, and each interview is a card
 * with how far it got, under Active, Joined or Closed. Matches of the app that have no fixed interview yet are among them.
 * Then the warnings with their dates. The reasons a business or the team wrote for a result or a cancelled interview are
 * staff words and are left out, and nothing is promised that the server does not run.
 */

type JobsTab = 'active' | 'joined' | 'closed';

/** Under which part of My jobs a step stands; null for "profile sent", which has its own list. */
export function jobsTab(e: JourneyEntry): JobsTab | null {
  switch (e.kind) {
    case 'shared':
      return null;
    case 'joined':
      return 'joined';
    case 'offer':
      return e.canReply ? 'active' : 'closed';
    case 'interview_booked':
      return 'active';
    case 'interview_done':
      return e.result === 'not_selected' ? 'closed' : 'active';
    default:
      return 'closed';
  }
}

/** The matches that the journey does not hold: an interview that is fixed is in the journey itself, with the same time. */
export function looseMatches(matches: readonly Match[], journey: Journey): Match[] {
  const times = new Set(journey.entries.flatMap((e) => (e.startsAt ? [Date.parse(e.startsAt)] : [])));
  return matches.filter((m) => !m.meeting?.startsAt || !times.has(Date.parse(m.meeting.startsAt)));
}

/** How many "profile sent" rows show before "See all". */
const SENT_SHOWN = 3;

function Count({ value, label, bg, fg }: { value: number; label: string; bg: string; fg: string }) {
  return (
    <View style={[styles.count, { backgroundColor: bg }]}>
      <Txt v="title" size={26} color={fg}>{String(value)}</Txt>
      <Txt v="tiny" w={600} color={fg}>{label}</Txt>
    </View>
  );
}

export default function LiveJ7MyJobs() {
  const nav = useNav();
  const { t } = useI18n();
  const mine = useMyJourney();
  const { on: meetings, list, matches } = useMatches(mine.profileId);
  const now = useNow();
  const [picked, setPicked] = useState<JobsTab | null>(null);
  const [allSent, setAllSent] = useState(false);

  const data = list.isLoading ? null : mine.data;
  const guarantee = data?.guarantee ?? null;
  const entries = data ? newestFirst(data.entries) : [];
  const loose = data ? looseMatches(matches, data) : [];
  const waitingOffers = data ? openOffers(data).length : 0;
  const hits = data ? [...data.hits].sort((a, b) => b.at.localeCompare(a.at)) : [];
  const waiting = waitingOf(mine.home, meetings);
  const paid = mine.home?.payment.status === 'paid' ? mine.home.payment.amountPaise : 0;

  // Paid interviews on: the promise is the fee back when nobody selects the person in 30 days. Selected, it has done its work.
  const selected = meetings && entries.some((e) => e.kind === 'interview_done' && e.result === 'selected');

  const matchIn = (tab: JobsTab) => (tab === 'joined' ? [] : loose.filter((m) => (seekerTab(m) === 'past') === (tab === 'closed')));
  const rowsIn = (tab: JobsTab) => entries.filter((e) => jobsTab(e) === tab);
  // Selected is a job got, also before the first day at work. Joining adds a second step to the same job, never a second job.
  const got = Math.max(rowsIn('joined').length, entries.filter((e) => e.kind === 'interview_done' && e.result === 'selected').length);
  const count = (tab: JobsTab) => rowsIn(tab).length + matchIn(tab).length;
  const tab: JobsTab = picked ?? (['active', 'joined', 'closed'] as const).find((key) => count(key) > 0) ?? 'active';
  const labels: Record<JobsTab, string> = { active: t2('Active · {n}', { n: count('active') }), joined: t2('Joined · {n}', { n: count('joined') }), closed: t2('Closed · {n}', { n: count('closed') }) };
  const pick = (label: string) => {
    const next = (Object.keys(labels) as JobsTab[]).find((key) => labels[key] === label);
    if (next) setPicked(next);
  };
  const sent = entries.filter((e) => e.kind === 'shared');
  const sentShown = allSent ? sent : sent.slice(0, SENT_SHOWN);

  const open = (e: JourneyEntry): (() => void) | undefined => {
    if (e.kind === 'offer' && e.canReply) return () => nav.go('J5Requests');
    const interviewId = e.interviewId;
    if ((e.kind === 'interview_booked' || e.kind === 'interview_done') && interviewId) return () => nav.go('J6Interview', { interviewId });
    return undefined;
  };

  return (
    <Screen testID="j7-my-jobs" header={<Header back title="My jobs" sub="Your interviews and results" />} tabs={<Tabs kind="js" active="" plain />}>
      {mine.error === null && !data ? <Txt v="note" testID="j7-loading">Loading…</Txt> : null}

      {mine.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, mine.error)}</Note>
          <Btn label="Try again" variant="line" onPress={mine.retry} testID="j7-retry" />
        </>
      ) : null}

      {data ? (
        <>
          <View testID="j7-counts">
            <Grid cols={3} gap={8}>
              <Count value={upcomingInterviews(data, now).length + loose.filter((m) => m.meeting?.state === 'booked').length} label="Interviews now" bg={C.blue} fg={C.white} />
              <Count value={entries.filter((e) => resultDue(e, now)).length} label="Waiting for result" bg="#FFF1E6" fg="#B94E12" />
              <Count value={got} label="Jobs got" bg={C.green100} fg={C.greenText} />
            </Grid>
          </View>

          {guarantee && !waiting.paused && !selected ? <GuaranteeCard guarantee={guarantee} running={mine.running} paid={paid} now={now} /> : null}

          {waiting.paused ? <EmptyVisits waiting={waiting} testID="j7-waiting" /> : null}

          {waitingOffers > 0 ? (
            <Card variant="focus" tone="due" row onPress={() => nav.go('J5Requests')} testID="j7-answer">
              <BigTile tone="orange" d={ic.clock} />
              <Col grow gap={4}>
                <Txt v="h2">{waitingOffers === 1 ? '1 offer is waiting for your answer' : t2('{n} offers are waiting for your answer', { n: waitingOffers })}</Txt>
                <Txt v="small" muted>Tap to say yes or no.</Txt>
              </Col>
            </Card>
          ) : null}

          <Seg options={[labels.active, labels.joined, labels.closed]} value={labels[tab]} onChange={pick} />

          {matchIn(tab).map((m) => (
            <MatchVisit key={m.key} match={m} now={now} onPress={() => nav.go('J5Requests')} testID={`j7-match-${m.key}`} />
          ))}
          {rowsIn(tab).map((e) => (
            <JourneyCard key={e.id} e={e} now={now} running={mine.running ? guarantee : null} quiet={tab === 'closed'} onPress={open(e)} testID={`j7-entry-${e.id}`} />
          ))}

          {count(tab) === 0 && mine.homeSettled ? (
            tab === 'active' && !waiting.paused ? (
              <EmptyVisits waiting={waiting} testID="j7-empty" />
            ) : (
              <Card variant="flat" row testID={`j7-${tab}-none`}>
                <BigTile tone="grey" d={tab === 'joined' ? ic.briefcase : ic.cal} />
                <Col grow gap={4}>
                  <Txt v="h2">Nothing here yet</Txt>
                  <Txt v="small" muted>{tab === 'joined' ? 'When you join a job, it shows here.' : tab === 'closed' ? 'Interviews that are over show here, with what came of them.' : 'We keep every step of your job search here for you.'}</Txt>
                </Col>
              </Card>
            )
          ) : null}

          {tab === 'active' && sent.length > 0 ? (
            <>
              <Sec title="Where your profile was sent" link={sent.length > SENT_SHOWN && !allSent ? t2('See all {n}', { n: sent.length }) : undefined} onLink={() => setAllSent(true)} />
              <List>
                {sentShown.map((e, i) => (
                  <Li key={e.id} left={<RowIcon tone="blue" d={ic.share} />} title={titleOf(e)} sub={formatDayIst(e.at)} last={i === sentShown.length - 1} testID={`j7-entry-${e.id}`} />
                ))}
              </List>
            </>
          ) : null}

          <Warnings data={data} hits={hits} paid={mine.home !== null && mine.home.payment.status !== 'not_paid'} />

          <List>
            <Li left={<RowIcon tone="blue" d={ic.cal} />} title="Interviews" sub="Your matches and interviews" chevron onPress={() => nav.go('J5Requests')} testID="j7-offers" />
            <Li left={<RowIcon tone="grey" d={ic.help} />} title="Help" sub="Talk to Laboura" chevron last onPress={() => nav.go('X2Help')} testID="j7-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}

/** The server's own day count, from its start to its end. The amount shows only when Home says that it was paid. */
function GuaranteeCard({ guarantee, running, paid, now }: { guarantee: NonNullable<Journey['guarantee']>; running: boolean; paid: number; now: number }) {
  const nav = useNav();
  const over = Date.parse(guarantee.endsAt) <= now;
  const left = Math.max(0, guarantee.of - guarantee.day);
  return (
    <View testID="j7-guarantee">
      <Hero gap={12}>
        <Between style={{ flexWrap: 'wrap' }}>
          <Txt v="title" size={18} color={C.white}>{t2('Your {n}-day guarantee', { n: guarantee.of })}</Txt>
          {over ? <Pill tone="white">Over</Pill> : running ? <Pill tone="white">Running</Pill> : null}
        </Between>
        <Row gap={10} align="stretch">
          <Glass label="Started" value={formatDayIst(guarantee.startsAt)} />
          <Glass label={over ? 'Ended' : 'Ends on'} value={formatDayIst(guarantee.endsAt)} />
          {paid > 0 ? <Glass label="Paid" value={rupees(paid)} /> : null}
        </Row>
        <Col gap={6}>
          <Between>
            <Txt v="hs" w={600}>{t2('Day {n} of {total}', { n: guarantee.day, total: guarantee.of })}</Txt>
            {over ? null : <Txt v="hs" w={600}>{t2(left === 1 ? '1 day left' : '{n} days left', { n: left })}</Txt>}
          </Between>
          <Bar pct={guarantee.of > 0 ? (guarantee.day / guarantee.of) * 100 : 0} on="hero" />
        </Col>
        {paid > 0 ? <Btn label="My payments" variant="white" size="sm" onPress={() => nav.go('Q1Payment')} testID="j7-payments" /> : null}
      </Hero>
    </View>
  );
}

function Warnings({ data, hits, paid }: { data: Journey; hits: Journey['hits']; paid: boolean }) {
  const nav = useNav();
  const { hits: now, hitsMax: max } = data.counts;
  const clear = now === 0;
  const left = Math.max(0, max - now);
  return (
    <>
      <Between style={{ marginTop: 8, minHeight: 28 }}>
        <Txt v="h2">Warnings</Txt>
        <Txt v="tiny" muted w={600} testID="j7-warning-count">{t2('{n} of {total}', { n: now, total: max })}</Txt>
      </Between>
      <Card style={clear ? styles.clear : undefined} testID="j7-warnings">
        <Row gap={12} align="flex-start">
          <View style={[styles.round, { backgroundColor: clear ? C.green : C.orange }]}>
            <Icon d={clear ? ic.check : ic.warn} size={22} color={C.white} sw={clear ? 3 : 2.2} />
          </View>
          <Col grow gap={4}>
            {clear ? <Txt v="title" color="#0B4F37">No warnings. All clear.</Txt> : null}
            {hits.map((h) => (
              <Col key={h.id} gap={2}>
                <Txt v="small" w={700} muted={h.reversed}>{WARNING_WORDS[h.reason]}</Txt>
                <Txt v="tiny" muted>{h.reversed ? t2('{date} · Removed by our team', { date: formatDayIst(h.at) }) : formatDayIst(h.at)}</Txt>
              </Col>
            ))}
            {!clear && hits.length === 0 ? <Txt v="small" w={700}>The details of your warnings are not here. Talk to Laboura from Help.</Txt> : null}
            <Txt v="small" muted={!clear} color={clear ? C.greenText : undefined}>
              {t2(paid ? '{max} warnings pause your profile, with no refund. You have {left} left.' : '{max} warnings pause your profile. You have {left} left.', { max, left })}
            </Txt>
          </Col>
        </Row>
        <Txt v="small">If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.</Txt>
        <Txt v="link" onPress={() => nav.go(hits.some((h) => !h.reversed) ? 'Q4Appeal' : 'X2Help')} testID="j7-warning-help">Think a warning is wrong? Ask us to check</Txt>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  count: { flexGrow: 1, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 8 },
  clear: { backgroundColor: C.green100, borderColor: '#A9DFC6' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
