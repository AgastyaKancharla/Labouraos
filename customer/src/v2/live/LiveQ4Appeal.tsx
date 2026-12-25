import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { useI18n } from '@/i18n';
import { t2 } from '../i18n';
import { formatDayIst } from '../i18n/format';
import { useNav } from '../nav';
import { Btn, Card, Chip, Header, Input, NOTE_FG, Note, Screen, Txt } from '../ui';
import { LoadingBody } from './accountParts';
import { WARNING_WORDS, useMyJourney } from './journeyParts';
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
  const send = useMutation({
    mutationFn: () => {
      const words = more.replace(/\d/g, '').trim();
      const note = [`Says a warning is wrong${picked ? ` (${picked.reason.replace(/_/g, ' ')})` : ''}`, why?.note, words].filter(Boolean).join(': ').slice(0, 200);
      return api.requestCallback({ profileId: mine.profileId || null, topic: 'interview', when: 'now', from: null, to: null, note });
    },
  });
  return (
    <Screen testID="q4-live" header={<Header back title="Question a warning" sub="Our team checks it again" />}>
      {mine.loading ? <LoadingBody /> : null}
      {mine.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, mine.error)}</Note>
          <Btn label="Try again" variant="line" onPress={mine.retry} testID="q4-retry" />
        </>
      ) : null}
      {mine.data && send.isSuccess ? (
        <>
          <Note tone="ok"><Txt v="note" color={NOTE_FG.ok} testID="q4-sent">Our team has your message. They check with both sides and call you. If you are right, the warning is removed.</Txt></Note>
          <Btn label="Back to My jobs" onPress={() => nav.replace('J7MyJobs')} testID="q4-back" />
        </>
      ) : null}
      {mine.data && !send.isSuccess ? (
        hits.length === 0 ? (
          <Card gap={6} testID="q4-none"><Txt v="h2">You have no warnings</Txt></Card>
        ) : (
          <>
            <Txt v="lbl">Which warning?</Txt>
            {hits.map((h) => <Chip key={h.id} label={t2('{what}, {date}', { what: t2(WARNING_WORDS[h.reason]), date: formatDayIst(h.at) })} on={picked?.id === h.id} onPress={() => setWhich(h.id)} block />)}
            <Txt v="lbl">Why was it wrong?</Txt>
            {WHY.map((x) => <Chip key={x.words} label={x.words} on={why === x} onPress={() => setWhy(x)} block />)}
            <Input label="Tell us more (you can leave this empty)" value={more} onChangeText={setMore} maxLength={MORE_MAX} multiline testID="q4-more" />
            {send.isError ? <Note tone="bad">{plainError(t, send.error)}</Note> : null}
            <Btn label={send.isPending ? 'Sending…' : 'Ask us to check'} disabled={!picked || !why || send.isPending} onPress={() => send.mutate()} testID="q4-send" />
          </>
        )
      ) : null}
    </Screen>
  );
}
