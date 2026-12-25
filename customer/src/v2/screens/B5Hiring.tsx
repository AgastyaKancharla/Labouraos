import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Avatar, Bar, Between, Btn, C, Card, Chip, Col, Grid, Header, Icon, Input, Note, Panel, Pill, Row, Screen, Seg, Select, Sheet, Tabs, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveB5Hiring from '../live/LiveB5Hiring';

/** Design "B5Hiring": the Hiring tab of a business (Open / Interviews / Done, "Tell us how it went", interview times). */

type Tab = 'Open' | 'Interviews' | 'Done';
type Out = '' | 'hired' | 'ns' | 'prob';

interface HiringRow {
  name: string;
  first: string;
  status: string;
  tone: Tone;
  sub: string;
  c1: string;
  c2: string;
  op: number;
  hasNote: boolean;
  noteTone: 'ok' | 'warn';
  note: string;
  canCall: boolean;
  needsOutcome: boolean;
}

const OPEN: readonly HiringRow[] = [
  { name: 'Rahul S.', first: 'Rahul', status: 'Said yes', tone: 'green', sub: 'Cook · 6 yrs · asks ₹18,000', c1: '#E8C29D', c2: '#C4875E', op: 1, hasNote: true, noteTone: 'ok', note: 'Said yes 20 min ago. Laboura calls you both today to fix the interview.', canCall: true, needsOutcome: false },
  { name: 'Sunil M.', first: 'Sunil', status: 'Your reply needed', tone: 'amber', sub: 'Cook · 4 yrs · asks ₹16,000 · interview yesterday', c1: '#9DBDE8', c2: '#5E87C4', op: 1, hasNote: true, noteTone: 'warn', note: 'Tell us how it went so we can show the next person.', canCall: false, needsOutcome: true },
  { name: 'Cook, 24', first: '', status: 'Waiting · 18h left', tone: 'blue', sub: '2 yrs · asks ₹15,000 · name shows when they say yes', c1: '#A9D8BF', c2: '#5EA584', op: 1, hasNote: false, noteTone: 'ok', note: '', canCall: false, needsOutcome: false },
];

const DONE: readonly HiringRow[] = [
  { name: 'Cook, 30', first: '', status: 'Not available', tone: 'grey', sub: "Didn't reply in 24 hours · does not count in your 3", c1: '#C9B5E6', c2: '#8A6CC0', op: 0.5, hasNote: false, noteTone: 'ok', note: '', canCall: false, needsOutcome: false },
  { name: 'Manoj P.', first: '', status: 'Not suitable', tone: 'grey', sub: 'You said: salary too high · 17 Dec', c1: '#EAB0B0', c2: '#C46B6B', op: 0.5, hasNote: false, noteTone: 'ok', note: '', canCall: false, needsOutcome: false },
];

const TABS: readonly { id: Tab; n: string }[] = [
  { id: 'Open', n: 'Open · 3' },
  { id: 'Interviews', n: 'Interviews · 1' },
  { id: 'Done', n: 'Done · 2' },
];

const OUTS: readonly { id: Exclude<Out, ''>; n: string; s: string; tone: Tone; i: string }[] = [
  { id: 'hired', n: 'Hired', s: 'They are joining. Your cover starts.', tone: 'green', i: 'M5 12l5 5 9-10' },
  { id: 'ns', n: 'Not suitable', s: 'See the next person.', tone: 'blue', i: 'M6 6l12 12M18 6L6 18' },
  { id: 'prob', n: 'Problem', s: 'Did not come, rude, asked for money...', tone: 'red', i: 'M12 8v5M12 16h.01M12 3l9 16H3z' },
];

const REASONS_PROBLEM: readonly string[] = ['Did not come', 'Asked for money', 'Rude', 'Fake profile', 'Other'];
const REASONS_NOT_SUITABLE: readonly string[] = ['Salary too high', 'Not enough experience', "Can't join soon", 'Language', 'Other'];

const DAYS: readonly { w: string; n: string }[] = [
  { w: 'MON', n: '21' },
  { w: 'TUE', n: '22' },
  { w: 'WED', n: '23' },
  { w: 'THU', n: '24' },
];
const TIMES: readonly string[] = ['10:00 am', '11:00 am', '12:00 pm', '3:00 pm', '5:00 pm'];
const TYPES: readonly string[] = ['Cooking trial at the shop', 'Face-to-face talk'];

const COUNTS: readonly { big: string; small: string }[] = [
  { big: '4 / 6', small: 'people seen' },
  { big: '2 / 3', small: 'of your 3 used' },
  { big: 'Day 3', small: 'of 30' },
];

function SampleB5Hiring() {
  const [tab, setTab] = useState<Tab>('Open');
  const [sheet, setSheet] = useState<'' | 'out' | 'book'>('');
  const [out, setOut] = useState<Out>('');
  const [reason, setReason] = useState('');
  const [day, setDay] = useState(1);
  const [time, setTime] = useState('11:00 am');
  const [joining, setJoining] = useState('Tue 22 Dec');
  const [salary, setSalary] = useState('₹16,000');
  const [type, setType] = useState('Cooking trial at the shop');
  const [typeOpen, setTypeOpen] = useState(false);

  const rows: readonly HiringRow[] = tab === 'Open' ? OPEN : tab === 'Done' ? DONE : OPEN.slice(0, 1);
  const tabLabel = TABS.find((t) => t.id === tab)?.n ?? 'Open · 3';
  const pickTab = (label: string) => {
    const next = TABS.find((t) => t.n === label);
    if (next) setTab(next.id);
  };
  const close = () => {
    setSheet('');
    setOut('');
  };
  const reasons = out === 'prob' ? REASONS_PROBLEM : REASONS_NOT_SUITABLE;
  const showReasons = out === 'ns' || out === 'prob';
  const showHired = out === 'hired';
  const saveText = out === 'hired' ? 'Confirm hire' : out ? 'Save and see the next person' : 'Choose one above';

  return (
    <Screen
      testID="b5-hiring"
      header={<Header title="Hiring" sub="Cook · 1 person · 15% option" />}
      tabs={<Tabs kind="biz" active="hiring" />}
      sheet={
        <>
          <Sheet visible={sheet === 'out'} title="How did it go with Sunil?" onClose={close} actions={<Btn label={saveText} disabled={!out} onPress={close} testID="b5-save" />}>
            {OUTS.map((o) => {
              const on = out === o.id;
              return (
                <Pressable
                  key={o.id}
                  onPress={() => {
                    setOut(o.id);
                    setReason('');
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  testID={`b5-out-${o.id}`}
                  style={[st.opt, { borderColor: on ? C.blue : C.line, backgroundColor: on ? '#F1F6FE' : C.white }]}
                >
                  <Tile small tone={o.tone}>
                    <Icon d={o.i} size={20} color={tileFg(o.tone)} sw={2.2} />
                  </Tile>
                  <Col gap={4} grow>
                    <Txt v="small" w={700}>{o.n}</Txt>
                    <Txt v="tiny" muted>{o.s}</Txt>
                  </Col>
                </Pressable>
              );
            })}
            {showReasons ? (
              <>
                <Txt v="lbl">Reason</Txt>
                <Row wrap gap={8}>
                  {reasons.map((n) => (
                    <Chip key={n} label={n} on={reason === n} onPress={() => setReason(n)} />
                  ))}
                </Row>
              </>
            ) : null}
            {showHired ? (
              <>
                <Grid cols={2}>
                  <Input label="Joining date" value={joining} onChangeText={setJoining} />
                  <Input label="Final salary" value={salary} onChangeText={setSalary} />
                </Grid>
                <Note tone="info">{"Your 60-day replacement cover starts on the joining date. We'll also ask Sunil to confirm."}</Note>
              </>
            ) : null}
          </Sheet>

          <Sheet visible={sheet === 'book'} title="Interview with Rahul" onClose={close} actions={<Btn label="Send to Laboura" onPress={close} testID="b5-send" />}>
            <Txt v="lbl">Day</Txt>
            <Row gap={8}>
              {DAYS.map((d, i) => {
                const on = day === i;
                return (
                  <Pressable
                    key={d.n}
                    onPress={() => setDay(i)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${d.w} ${d.n}`}
                    style={[st.day, { borderColor: on ? C.blue : C.line, backgroundColor: on ? C.blue100 : C.white }]}
                  >
                    <Txt v="cap" w={700} color={on ? C.blue : C.navy}>{d.w}</Txt>
                    <Txt v="big" size={18} color={on ? C.blue : C.navy}>{d.n}</Txt>
                  </Pressable>
                );
              })}
            </Row>
            <Txt v="lbl">Time</Txt>
            <Row wrap gap={8}>
              {TIMES.map((n) => (
                <Chip key={n} label={n} on={time === n} onPress={() => setTime(n)} />
              ))}
            </Row>
            <Select label="Type" options={TYPES} value={type} onChange={setType} open={typeOpen} onToggle={() => setTypeOpen((o) => !o)} />
            <Note tone="info">Laboura confirms this time with Rahul. Then Rahul gets your shop address and directions on WhatsApp.</Note>
          </Sheet>
        </>
      }
    >
      <Card gap={14}>
        <Row gap={10}>
          {COUNTS.map((c) => (
            <Panel key={c.small} style={st.count}>
              <Txt v="big" size={20} center>{c.big}</Txt>
              <Txt v="tiny" muted center>{c.small}</Txt>
            </Panel>
          ))}
        </Row>
        <Col gap={6}>
          <Between>
            <Txt v="tiny" muted w={600} style={{ flex: 1 }}>Money back or 3 more if none work out · till 17 Jan</Txt>
            <Txt v="tiny" muted w={600}>27 days left</Txt>
          </Between>
          <Bar pct={10} />
        </Col>
        <Btn label="See 1 more person now" size="sm" variant="sec2" to="B3People" testID="b5-more" />
      </Card>

      <Seg options={TABS.map((t) => t.n)} value={tabLabel} onChange={pickTab} />

      {rows.map((r) => (
        <Card key={r.name} variant={r.canCall ? 'focus' : 'plain'} tone={r.canCall ? 'good' : undefined} gap={12}>
          <Row gap={12}>
            <Avatar w={52} h={58} radius={14} bg={r.c1} fg="rgba(255,255,255,0.8)" style={{ opacity: r.op }} />
            <Col gap={4} grow>
              <Between>
                <Txt v="h2" style={{ flexShrink: 1 }}>{r.name}</Txt>
                <Pill tone={r.tone}>{r.status}</Pill>
              </Between>
              <Txt v="tiny" muted>{r.sub}</Txt>
            </Col>
          </Row>
          {r.hasNote ? <Note tone={r.noteTone}>{r.note}</Note> : null}
          {r.canCall ? (
            <>
              <Btn label="Call Laboura" variant="green" d={ic.phone} to="X2Help" testID="b5-call" />
              <Btn label="Times that suit me" variant="line" onPress={() => setSheet('book')} testID="b5-times" />
              <Txt v="tiny" muted center>{`Our team fixes the time with ${r.first}. Numbers stay hidden.`}</Txt>
            </>
          ) : null}
          {r.needsOutcome ? <Btn label="Tell us how it went" variant="sec2" onPress={() => setSheet('out')} testID="b5-outcome" /> : null}
        </Card>
      ))}
    </Screen>
  );
}

const st = StyleSheet.create({
  opt: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderRadius: 18, padding: 14 },
  day: { flex: 1, minHeight: 64, borderWidth: 2, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 4 },
  count: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, paddingHorizontal: 4 },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function B5Hiring() {
  return isV2Connected() ? <LiveB5Hiring /> : <SampleB5Hiring />;
}
