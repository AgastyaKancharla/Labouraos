import { useState } from 'react';
import { View } from 'react-native';
import type { JobSeekerHome, Journey, JourneyEntry } from '@/api/types';
import { useI18n } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { t2 } from '../i18n';
import { useNav } from '../nav';
import { Between, Btn, Card, Chip, Col, Header, Icon, Li, List, NOTE_FG, Note, Pill, Row, Screen, Seg, Sheet, Tabs, Txt, ic } from '../ui';
import { BigTile, EmptyVisits, FactRows, JourneyCard, RowIcon } from './designVisits';
import { interviewKind, leftWords, newestFirst, noBody, openOffers, replyError, salaryWords, upcomingInterviews, useMyJourney, useOfferAnswer, waitingOf, warningBody, whenIst } from './journeyParts';
import { Matches, seekerTab, useMatches, type VisitTab } from './matchParts';
import { plainError, useMyJobSeeker } from './jobSeekerForm';

/**
 * "Interviews", connected (the remade J5Requests on Laboura's real server), in the design's three parts: New (what waits
 * for the person's answer), Accepted (what both sides said yes to) and Past. Each part holds the real offers of Laboura's
 * team and the real matches of the app, with the server's own counts of them. An offer has a real Yes and No (the old app's
 * rules: a "no" the server counts as a warning is asked again before it is sent) and shows the job, salary, area and time
 * only: the business is named after the interview is booked. No offer, shop, distance or message is made up.
 */

/** Why not, for the team (the server keeps it as words; it is optional). */
export const NO_REASONS = ['Too far', 'Salary too low', 'Timing does not suit', 'Already got a job', 'Other reason'] as const;

type Answer = 'yes' | 'no';

function OfferCard({ profileId, e, now, home, onDone, onGone }: { profileId: string; e: JourneyEntry; now: number; home: JobSeekerHome | null; onDone: (answer: Answer) => void; onGone: () => void }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const { reply, warning, clearWarning, error } = useOfferAnswer(profileId, e.interviewId, {
    onDone: (answer) => {
      setAsking(false);
      onDone(answer);
    },
    onGone,
  });
  const busy = reply.isPending;
  const left = leftWords(e.replyDueAt, now);
  const interview = [e.startsAt ? whenIst(e.startsAt) : null, interviewKind(e)].filter(Boolean).join(' · ');
  const open = asking || warning !== null;
  const back = () => {
    clearWarning();
    setAsking(false);
  };
  const problem = error ? <Note tone="bad">{replyError(t, error)}</Note> : null;

  return (
    <>
      <Card variant="focus" tone="due" gap={12} testID={`j5-offer-${e.id}`}>
        <Between style={{ flexWrap: 'wrap' }}>
          <Pill tone="orange" d={ic.clock}>{left ? t2('Reply {left}', { left }) : 'Waiting for your answer'}</Pill>
          <Txt v="tiny" muted>{t2('Sent {when}', { when: whenIst(e.at) })}</Txt>
        </Between>
        <Row gap={12}>
          <BigTile />
          <Txt v="title" style={{ flex: 1 }}>{e.area ? t2('A business in {area} wants to meet you', { area: e.area }) : 'A business wants to meet you'}</Txt>
        </Row>
        <FactRows
          rows={[
            { k: 'Job', v: e.trade },
            { k: 'Salary', v: salaryWords(e), pay: true },
            { k: 'They suggest', v: interview || null },
            { k: 'Reply before', v: e.replyDueAt ? whenIst(e.replyDueAt) : null },
          ]}
        />
        <Note tone="info">You will see the name and address of the business after you say yes.</Note>
        {open ? null : problem}
        {e.interviewId ? (
          <>
            <Btn size="lg" label={busy && !open ? 'Sending…' : 'Yes, I will go'} disabled={busy} onPress={() => reply.mutate({ answer: 'yes' })} testID={`j5-yes-${e.id}`} />
            <Btn label="Not interested" variant="ghost" disabled={busy} onPress={() => setAsking(true)} testID={`j5-no-${e.id}`} />
          </>
        ) : (
          <Note tone="info">To answer this offer, talk to Laboura from Help.</Note>
        )}
      </Card>
      <Sheet
        visible={open}
        title={warning ? 'Saying no counts as a warning' : 'Why not this job?'}
        onClose={back}
        actions={
          <>
            {warning ? (
              <Btn label={busy ? 'Sending…' : 'Say no anyway'} variant="danger" disabled={busy} onPress={() => reply.mutate(noBody(reason, true))} testID={`j5-no-anyway-${e.id}`} />
            ) : (
              <Btn label={busy ? 'Sending…' : 'Send no'} disabled={busy} onPress={() => reply.mutate(noBody(reason, false))} testID={`j5-send-no-${e.id}`} />
            )}
            <Btn label="Go back" variant="ghost" disabled={busy} onPress={back} testID={`j5-back-${e.id}`} />
          </>
        }
      >
        {warning ? (
          <Note tone="warn">{warningBody(warning, home)}</Note>
        ) : (
          <>
            <Txt v="note">This helps us show you better jobs. You can skip it.</Txt>
            <Col gap={8}>
              {NO_REASONS.map((name) => (
                <Chip key={name} label={name} on={reason === name} onPress={() => setReason(reason === name ? null : name)} block />
              ))}
            </Col>
          </>
        )}
        {problem}
      </Sheet>
    </>
  );
}

/** The journey in the parts of this page. `fixed`: the times of interviews that a match already shows, so they are not listed twice. */
export function sortVisits(journey: Journey | null, home: JobSeekerHome | null, now: number, fixed: ReadonlySet<number>): { offers: JourneyEntry[]; accepted: JourneyEntry[]; past: JourneyEntry[] } {
  if (!journey) return { offers: [], accepted: [], past: [] };
  const rest = newestFirst(journey.entries).filter((e) => e.kind !== 'shared' && e.kind !== 'joined' && !(e.kind === 'offer' && e.canReply) && !(e.startsAt && fixed.has(Date.parse(e.startsAt))));
  const ahead = upcomingInterviews(journey, now).filter((e) => rest.includes(e));
  const agreed = (e: JourneyEntry) => (e.kind === 'interview_booked' && !ahead.includes(e)) || (e.kind === 'interview_done' && e.result !== 'not_selected') || saidYes(e, home);
  return { offers: openOffers(journey), accepted: [...ahead, ...rest.filter(agreed)], past: rest.filter((e) => !ahead.includes(e) && !agreed(e)) };
}

/** The offer that Home says the person accepted: its business details have not come yet. */
export function saidYes(e: JourneyEntry, home: JobSeekerHome | null): boolean {
  const yes = home?.interviewAccepted?.startsAt;
  return e.kind === 'offer' && !e.canReply && !!yes && e.startsAt !== null && Date.parse(yes) === Date.parse(e.startsAt);
}

export default function LiveJ5Requests() {
  const nav = useNav();
  const { t } = useI18n();
  const mine = useMyJourney();
  const me = useMyJobSeeker();
  const now = useNow();
  const [said, setSaid] = useState<Answer | 'gone' | null>(null);
  // Null: the page opens where something waits. After an answer it does so again, so the interview just accepted is seen.
  const [picked, setPicked] = useState<VisitTab | null>(null);

  const matches = useMatches(mine.profileId);
  const data = matches.list.isLoading ? null : mine.data;
  const fixed = new Set(matches.matches.flatMap((m) => (m.meeting?.startsAt ? [Date.parse(m.meeting.startsAt)] : [])));
  const { offers, accepted, past } = sortVisits(data, mine.home, now, fixed);
  const matched = (tab: VisitTab) => matches.matches.filter((m) => seekerTab(m) === tab).length;
  const counts: Record<VisitTab, number> = { new: offers.length + matched('new'), accepted: accepted.length + matched('accepted'), past: past.length + matched('past') };
  const tab: VisitTab = picked ?? (counts.new === 0 && counts.accepted > 0 ? 'accepted' : 'new');
  const labels: Record<VisitTab, string> = { new: t2('New · {n}', { n: counts.new }), accepted: t2('Accepted · {n}', { n: counts.accepted }), past: t2('Past · {n}', { n: counts.past }) };
  const waiting = waitingOf(mine.home, matches.on);
  const failed = matches.list.isError && !matches.list.data;

  const pick = (label: string) => {
    const next = (Object.keys(labels) as VisitTab[]).find((key) => labels[key] === label);
    if (next) setPicked(next);
  };
  const answered = (what: Answer | 'gone') => {
    setSaid(what);
    setPicked(null);
  };
  const rows = tab === 'accepted' ? accepted : tab === 'past' ? past : [];

  return (
    <Screen
      testID="j5-requests"
      page={tab}
      header={
        <Header title="Interviews" sub="Businesses that want to meet you">
          {data ? (
            <View style={{ marginTop: 14 }}>
              <Seg options={[labels.new, labels.accepted, labels.past]} value={labels[tab]} onChange={pick} onDark />
            </View>
          ) : null}
        </Header>
      }
      tabs={<Tabs kind="js" active="interviews" plain />}
    >
      {mine.error === null && !data ? <Txt v="note" testID="j5-loading">Loading…</Txt> : null}

      {mine.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, mine.error)}</Note>
          <Btn label="Try again" variant="line" onPress={mine.retry} testID="j5-retry" />
        </>
      ) : null}

      {data ? (
        <>
          {said === 'yes' ? <Note tone="ok">You said yes. Laboura has your answer.</Note> : null}
          {said === 'no' ? <Note tone="info">You said no to this offer. Laboura has your answer.</Note> : null}
          {said === 'gone' ? <Note tone="warn">That offer is no longer waiting for an answer. Your answer was not saved.</Note> : null}

          <Matches side="job_seeker" profile={me.profile} now={now} show={(m) => seekerTab(m) === tab} />

          {tab === 'new' ? (
            <>
              {offers.map((e) => (
                <OfferCard key={e.id} profileId={mine.profileId} e={e} now={now} home={mine.home} onDone={answered} onGone={() => setSaid('gone')} />
              ))}
              {offers.length > 0 ? (
                <Note tone="warn">
                  <Row gap={12} align="flex-start">
                    <Icon d={ic.warn} size={22} color={NOTE_FG.warn} sw={2} />
                    <Txt v="note" color={NOTE_FG.warn} style={{ flex: 1 }}>Reply before the time ends. No reply in time can count as a warning.</Txt>
                  </Row>
                </Note>
              ) : null}
            </>
          ) : null}

          {rows.map((e) => {
            const interviewId = e.kind === 'interview_booked' || e.kind === 'interview_done' ? e.interviewId : null;
            return (
              <JourneyCard
                key={e.id}
                e={e}
                now={now}
                accepted={saidYes(e, mine.home)}
                quiet={tab === 'past'}
                onPress={interviewId ? () => nav.go('J6Interview', { interviewId }) : undefined}
                testID={`j5-${tab === 'past' ? 'past' : 'booked'}-${e.id}`}
              />
            );
          })}

          {counts[tab] === 0 && !failed && mine.homeSettled ? (
            tab === 'new' ? (
              <EmptyVisits waiting={waiting} title={counts.accepted > 0 ? 'Nothing waits for your answer' : undefined} testID="j5-empty" />
            ) : (
              <Card variant="flat" row testID={`j5-${tab}-empty`}>
                <BigTile tone="grey" d={ic.cal} />
                <Col grow gap={4}>
                  <Txt v="h2">Nothing here yet</Txt>
                  <Txt v="small" muted>{tab === 'accepted' ? 'Interviews you say yes to show here, with the time and the place.' : 'Interviews that are over show here, with what came of them.'}</Txt>
                </Col>
              </Card>
            )
          ) : null}

          <List>
            <Li left={<RowIcon tone="blue" d={ic.briefcase} />} title="My jobs" sub="Your offers, interviews and results" chevron onPress={() => nav.go('J7MyJobs')} testID="j5-my-jobs" />
            <Li left={<RowIcon tone="grey" d={ic.help} />} title="Help" sub="Talk to Laboura" chevron last onPress={() => nav.go('X2Help')} testID="j5-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
