import { useState } from 'react';
import { Linking } from 'react-native';
import { isV2Connected } from '../connected';
import LiveQ3InterviewIssues from '../live/LiveQ3InterviewIssues';
import { useNav, useParams } from '../nav';
import { Btn, Card, Chip, Header, Note, Pill, Row, Screen, Txt, ic, soon } from '../ui';

const REASONS = ['They asked me for money', 'I feel unsafe here', 'The work is different from the job', 'Something else'] as const;
const NEW_TIMES = ['Tue 22 · 11 am', 'Wed 23 · 4 pm'] as const;

/** Design artboard Q3InterviewIssues: interview day problems (safety button, business cancelled, closed on arrival). */
function SampleQ3InterviewIssues() {
  const nav = useNav();
  const p = useParams();
  const issue = p.issue || 'Safety button';
  const [r, setR] = useState('');
  // The design shows the first offered time picked; here the other one can be picked too.
  const [time, setTime] = useState<string>(NEW_TIMES[0]);

  const safety = issue === 'Safety button';
  const cancelled = issue === 'Business cancelled';
  const closed = issue === 'Closed on arrival';

  return (
    <Screen testID="q3-interview-issues" header={<Header back backTo="J6Interview" title="Interview day" sub="Mon 21 Dec · 11:00 am" />}>
      {safety ? (
        <>
          <Btn label="I feel unsafe · get help now" variant="danger" size="lg" d={ic.warn} style={{ minHeight: 64 }} onPress={() => nav.go('X2Help')} testID="q3-unsafe" />
          <Card gap={10}>
            <Txt v="h2">What happened?</Txt>
            {REASONS.map((n) => (
              <Chip key={n} label={n} on={r === n} onPress={() => setR(n)} block />
            ))}
          </Card>
          <Note tone="info">Laboura calls you within 5 minutes and shares your live location with our team. In danger right now? Call 112.</Note>
          {/* The design links this to tel:112: it opens the phone's dialler with 112 typed in; it does not place the call. */}
          <Btn
            label="Call 112 (police)"
            variant="lineDanger"
            d={ic.phone}
            onPress={() => {
              void Linking.openURL('tel:112');
            }}
            testID="q3-call-112"
          />
        </>
      ) : null}
      {cancelled ? (
        <>
          <Card gap={10}>
            <Pill tone="amber">Business cancelled</Pill>
            <Txt v="title">{"The restaurant cancelled today's interview"}</Txt>
            <Txt v="small" muted>{'Reason given: "Owner out of town". No warning for you.'}</Txt>
          </Card>
          <Txt v="small" w={700}>Pick a new time they offered</Txt>
          <Row wrap gap={8}>
            {NEW_TIMES.map((n) => (
              <Chip key={n} label={n} on={time === n} onPress={() => setTime(n)} />
            ))}
          </Row>
          <Btn label="Confirm new time" onPress={soon} testID="q3-confirm-time" />
          <Btn label="Find another job instead" variant="line" to="J3Jobs" testID="q3-other-job" />
        </>
      ) : null}
      {closed ? (
        <>
          <Card gap={10}>
            <Pill tone="red">Shop closed?</Pill>
            <Txt v="title">You reached, but nobody is there</Txt>
            <Txt v="small" muted>We checked your location: you are at the address. This counts in your favour.</Txt>
          </Card>
          <Btn label="Call Laboura to reach the business" variant="green" d={ic.phone} onPress={() => nav.go('X2Help')} testID="q3-call-laboura" />
          <Btn label="Report: closed on arrival" variant="line" onPress={soon} testID="q3-report-closed" />
          <Note tone="ok">{"If the business doesn't answer in 30 minutes, you get no warning and can go for another interview. We also check this business."}</Note>
        </>
      ) : null}
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function Q3InterviewIssues() {
  return isV2Connected() ? <LiveQ3InterviewIssues /> : <SampleQ3InterviewIssues />;
}
