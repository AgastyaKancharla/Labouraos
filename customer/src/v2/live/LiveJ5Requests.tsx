import { useState } from 'react';
import type { JobSeekerHome, JourneyEntry } from '@/api/types';
import { useI18n } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { asTyped, t2, t2Join } from '../i18n';
import { useNav } from '../nav';
import { Between, Btn, Card, Chip, Col, DL, Header, Li, List, NOTE_FG, Note, Pill, Row, Screen, Sec, Tabs, Txt, ic } from '../ui';
import { businessOf, interviewKind, leftWords, noBody, openOffers, replyError, salaryWords, upcomingInterviews, useMyJourney, useOfferAnswer, waitingOf, warningBody, whenIst } from './journeyParts';
import { Matches, useMatches } from './matchParts';
import { useMeetingsOn, usePaySwitch } from './payParts';
import { plainError, useMyJobSeeker } from './jobSeekerForm';

/**
 * "Interview offers", connected (the remade J5Requests on Laboura's real server): the interview offers
 * that wait for the person's answer, as the server sends them, with a real Yes and No (the old app's
 * rules: a "no" the server counts as a warning is asked again before it is sent). An offer shows the
 * job, salary, area and time only: the business is named after the interview is booked. Nothing is
 * paid here, and no offer, shop or message is made up.
 */

/** Why not, for the team (the server keeps it as words; it is optional). */
export const NO_REASONS = ['Too far', 'Salary too low', 'Timing does not suit', 'Already got a job', 'Other reason'] as const;

type Answer = 'yes' | 'no';

function OfferCard({ profileId, e, now, home, onDone, onGone }: { profileId: string; e: JourneyEntry; now: number; home: JobSeekerHome | null; onDone: (answer: Answer) => void; onGone: () => void }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const { reply, warning, clearWarning, error } = useOfferAnswer(profileId, e.interviewId, { onDone, onGone });
  const busy = reply.isPending;
  const left = leftWords(e.replyDueAt, now);
  const interview = [e.startsAt ? whenIst(e.startsAt) : null, interviewKind(e)].filter(Boolean).join(' · ');
  const facts: [string, string | null][] = [
    ['Job', e.trade],
    ['Salary', salaryWords(e)],
    ['Area', e.area],
    ['Interview', interview || null],
  ];
  const rows = facts.filter((row): row is [string, string] => !!row[1]);
  const back = () => {
    clearWarning();
    setAsking(false);
  };

  return (
    <Card variant="focus" tone="due" gap={12} testID={`j5-offer-${e.id}`}>
      <Between style={{ flexWrap: 'wrap' }}>
        <Pill tone="orange" d={ic.clock}>{left ? t2('Reply {left}', { left }) : 'Waiting for your answer'}</Pill>
        {e.replyDueAt ? <Txt v="tiny" muted>{t2('Reply by {when}', { when: whenIst(e.replyDueAt) })}</Txt> : null}
      </Between>
      <Txt v="title">{e.trade ? t2('Interview offer: {job}', { job: t2(e.trade) }) : 'Interview offer'}</Txt>
      {rows.length > 0 ? (
        <Col>
          {rows.map(([k, v], i) => (
            <DL key={k} k={k} v={v} last={i === rows.length - 1} />
          ))}
        </Col>
      ) : null}
      <Txt v="small" muted>You will see the name and address of the business after you say yes.</Txt>

      {error ? <Note tone="bad">{replyError(t, error)}</Note> : null}

      {warning ? (
        <>
          <Note tone="warn">
            <Txt v="note" w={700} color={NOTE_FG.warn}>Saying no counts as a warning</Txt>
            <Txt v="note" color={NOTE_FG.warn}>{warningBody(warning, home)}</Txt>
          </Note>
          <Row gap={8}>
            <Btn label="Go back" variant="line" flex disabled={busy} onPress={back} testID={`j5-back-${e.id}`} />
            <Btn label={busy ? 'Sending…' : 'Say no anyway'} variant="danger" flex disabled={busy} onPress={() => reply.mutate(noBody(reason, true))} testID={`j5-no-anyway-${e.id}`} />
          </Row>
        </>
      ) : asking ? (
        <>
          <Txt v="lbl">Why not? You can skip this.</Txt>
          <Col gap={8}>
            {NO_REASONS.map((name) => (
              <Chip key={name} label={name} on={reason === name} onPress={() => setReason(reason === name ? null : name)} block />
            ))}
          </Col>
          <Row gap={8}>
            <Btn label="Go back" variant="line" flex disabled={busy} onPress={back} testID={`j5-back-${e.id}`} />
            <Btn label={busy ? 'Sending…' : 'Send no'} flex disabled={busy} onPress={() => reply.mutate(noBody(reason, false))} testID={`j5-send-no-${e.id}`} />
          </Row>
        </>
      ) : e.interviewId ? (
        <>
          <Btn size="lg" label={busy ? 'Sending…' : 'Yes, I will go'} disabled={busy} onPress={() => reply.mutate({ answer: 'yes' })} testID={`j5-yes-${e.id}`} />
          <Btn label="No" variant="line" disabled={busy} onPress={() => setAsking(true)} testID={`j5-no-${e.id}`} />
        </>
      ) : (
        <Note tone="info">To answer this offer, talk to Laboura from Help.</Note>
      )}
    </Card>
  );
}

export default function LiveJ5Requests() {
  const nav = useNav();
  const { t } = useI18n();
  const mine = useMyJourney();
  const me = useMyJobSeeker();
  const now = useNow();
  const [said, setSaid] = useState<Answer | 'gone' | null>(null);

  const data = mine.data;
  const offers = data ? openOffers(data) : [];
  const matches = useMatches(mine.profileId);
  // An interview fixed from a match has its own card above: it is not listed twice.
  const fixed = new Set(matches.matches.flatMap((m) => m.meeting?.startsAt ? [Date.parse(m.meeting.startsAt)] : []));
  const booked = data ? upcomingInterviews(data, now).filter((e) => !e.startsAt || !fixed.has(Date.parse(e.startsAt))) : [];
  const payOn = usePaySwitch() === 'on';
  const meetings = useMeetingsOn();
  const waiting = waitingOf(mine.home, payOn, meetings);

  return (
    <Screen testID="j5-requests" header={<Header title="Interviews" sub="Your matches and interviews" />} tabs={<Tabs kind="js" active="interviews" plain />}>
      {mine.loading ? <Txt v="note" testID="j5-loading">Loading…</Txt> : null}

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

          <Matches side="job_seeker" profile={me.profile} now={now} />

          {offers.map((e) => (
            <OfferCard key={e.id} profileId={mine.profileId} e={e} now={now} home={mine.home} onDone={setSaid} onGone={() => setSaid('gone')} />
          ))}

          {offers.length === 0 && matches.matches.length === 0 && mine.homeSettled ? (
            waiting && !matches.on ? (
              <Card variant="focus" gap={6} testID="j5-waiting">
                <Txt v="h2">{waiting.title}</Txt>
                <Txt v="small" muted>{waiting.body}</Txt>
              </Card>
            ) : (
              <Card gap={6} testID="j5-empty">
                <Txt v="h2">{matches.on ? 'No interview yet' : 'No offer is waiting for your answer'}</Txt>
                <Txt v="small" muted>
                  {matches.on ? 'Say Interested in jobs you like. When the business says yes too, the next step shows here.' : 'A new interview offer will show here.'}
                </Txt>
              </Card>
            )
          ) : null}

          {booked.length > 0 ? (
            <>
              <Sec title="Booked interviews" />
              {booked.map((e) => (
                <Card key={e.id} gap={6} onPress={() => nav.go('J6Interview', e.interviewId ? { interviewId: e.interviewId } : undefined)} testID={`j5-booked-${e.id}`}>
                  {e.startsAt ? <Pill tone="blue">{whenIst(e.startsAt)}</Pill> : null}
                  <Txt v="h2">{businessOf(e) !== null ? asTyped(businessOf(e) ?? '') : (e.trade ?? 'Interview')}</Txt>
                  <Txt v="small" muted>{t2Join([businessOf(e) ? e.trade : null, interviewKind(e), 'Tap to see the details'], ' · ')}</Txt>
                </Card>
              ))}
            </>
          ) : null}

          <List>
            <Li title="My jobs" sub="Your offers, interviews and results" chevron onPress={() => nav.go('J7MyJobs')} testID="j5-my-jobs" />
            <Li title="Help" sub="Talk to Laboura" chevron last onPress={() => nav.go('X2Help')} testID="j5-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
