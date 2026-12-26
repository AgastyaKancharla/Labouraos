import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { useI18n } from '@/i18n';
import { t2 } from '../i18n';
import { formatDayIst } from '../i18n/format';
import { useNav } from '../nav';
import { Btn, C, Card, Chip, Col, Header, Input, Note, Row, Screen, Step, Txt, ic } from '../ui';
import { LoadingBody } from './accountParts';
import { BigTile } from './designVisits';
import { WARNING_WORDS, jobLine, useMyJourney, whenIst } from './journeyParts';
import { plainError } from './jobSeekerForm';

/**
 * "Think a warning is wrong?", connected: which warning, why, and a real request to Laboura's team, who call back and
 * decide. The app has no photo or voice note for this and no date for the decision, so it promises neither.
 */
const WHY: readonly { words: string; note: string }[] = [
  { words: 'The shop was closed', note: 'the shop was closed' },
  { words: 'I told Laboura before', note: 'told Laboura before' },
  { words: 'The business cancelled', note: 'the business cancelled' },
  { words: 'I was ill or had an emergency', note: 'ill or had an emergency' },
  { words: 'I was there', note: 'was there' },
];
/** The server keeps 200 characters of a note, and no numbers in it. */
const MORE_MAX = 100;

export default function LiveQ4Appeal() {
  const api = useCustomerApi();
  const nav = useNav();
  const { t } = useI18n();
  const mine = useMyJourney();
  const [which, setWhich] = useState<string | null>(null);
  const [why, setWhy] = useState<(typeof WHY)[number] | null>(null);
  const [more, setMore] = useState('');
  const hits = (mine.data?.hits ?? []).filter((h) => !h.reversed);
  const picked = hits.find((h) => h.id === which) ?? (hits.length === 1 ? hits[0]! : null);
  /** The interview a warning is about, when the journey holds it: "Cook · Test Tiffins", and its time. */
  const about = (interviewId: string | null) => {
    const e = interviewId ? mine.data?.entries.find((x) => x.interviewId === interviewId) : undefined;
    return e ? { title: jobLine(e), when: e.startsAt ? whenIst(e.startsAt) : null } : null;
  };
  const send = useMutation({
    mutationFn: () => {
      const words = more.replace(/\d/g, '').trim();
      const note = [`Says a warning is wrong${picked ? ` (${picked.reason.replace(/_/g, ' ')})` : ''}`, why?.note, words].filter(Boolean).join(': ').slice(0, 200);
      return api.requestCallback({ profileId: mine.profileId || null, topic: 'interview', when: 'now', from: null, to: null, note });
    },
  });
  return (
    <Screen testID="q4-live" header={<Header back title="Question a warning" sub={picked ? t2('Warning on {date}', { date: formatDayIst(picked.at) }) : 'Our team checks it again'} />}>
      {mine.loading ? <LoadingBody /> : null}
      {mine.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, mine.error)}</Note>
          <Btn label="Try again" variant="line" onPress={mine.retry} testID="q4-retry" />
        </>
      ) : null}
      {mine.data && send.isSuccess ? (
        <>
          <Card gap={0} testID="q4-sent">
            <Step color={C.green} title="Sent" sub="Our team has your message." />
            <Step color={C.orange} title="Our team checks it" sub="They ask both sides and call you." />
            <Step color={C.inputLine} title="Decision" sub="If you are right, the warning is removed." last />
          </Card>
          <Btn label="Back to My jobs" onPress={() => nav.replace('J7MyJobs')} testID="q4-back" />
        </>
      ) : null}
      {mine.data && !send.isSuccess ? (
        hits.length === 0 ? (
          <Card row testID="q4-none">
            <BigTile tone="green" d={ic.check} />
            <Txt v="title" style={{ flex: 1 }}>You have no warnings</Txt>
          </Card>
        ) : (
          <>
            {hits.length > 1 ? <Txt v="lbl">Which warning?</Txt> : null}
            {hits.map((h) => {
              const visit = about(h.interviewId);
              const on = picked?.id === h.id;
              return (
                <Card key={h.id} variant={on ? 'focus' : 'plain'} onPress={hits.length > 1 ? () => setWhich(h.id) : undefined} testID={`q4-hit-${h.id}`}>
                  <Row gap={12} align="flex-start">
                    <BigTile tone={on ? 'orange' : 'grey'} d={ic.warn} />
                    <Col grow gap={4}>
                      <Txt v="h2">{WARNING_WORDS[h.reason]}</Txt>
                      {visit ? <Txt v="small">{visit.title}</Txt> : null}
                      <Txt v="small" muted>{visit?.when ?? formatDayIst(h.at)}</Txt>
                    </Col>
                  </Row>
                </Card>
              );
            })}
            <Txt v="lbl">Why was it wrong?</Txt>
            {WHY.map((x) => <Chip key={x.words} label={x.words} on={why === x} onPress={() => setWhy(x)} block />)}
            <Input label="Tell us more (you can leave this empty)" value={more} onChangeText={setMore} maxLength={MORE_MAX} multiline testID="q4-more" />
            {send.isError ? <Note tone="bad">{plainError(t, send.error)}</Note> : null}
            <Btn label={send.isPending ? 'Sending…' : 'Ask us to check'} disabled={!picked || !why || send.isPending} onPress={() => send.mutate()} testID="q4-send" />
            <Txt v="tiny" muted center>You can keep using Laboura meanwhile.</Txt>
          </>
        )
      ) : null}
    </Screen>
  );
}
