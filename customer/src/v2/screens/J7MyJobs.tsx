import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveJ7MyJobs from '../live/LiveJ7MyJobs';
import { useNav } from '../nav';
import { B, Bar, Between, Btn, C, Card, Col, Glass, Grid, Header, Hero, Icon, Pill, Row, Screen, Seg, Slots, Tabs, Tile, Txt, ic, tileFg, type Tone } from '../ui';

type TabKey = 'Active' | 'Joined' | 'Closed';

interface StepBar {
  n: string;
  c: string;
  tc: string;
}

interface JobApp {
  status: string;
  tone: Tone;
  when: string;
  title: string;
  sub: string;
  steps: StepBar[];
  note: string;
}

/** The four-step progress of one job: done steps are blue, the current one is light blue. */
function steps(done: number): StepBar[] {
  return ['Interested', 'Both yes', 'Interview', 'Result'].map((n, i) => ({
    n,
    c: i < done ? C.blue : i === done ? '#8FB2E3' : '#E2E7F3',
    tc: i <= done ? C.blue : C.grey,
  }));
}

const ALL: Record<TabKey, JobApp[]> = {
  Active: [
    { status: 'Interview tomorrow · 11:00 am', tone: 'blue', when: 'Confirmed 19 Dec', title: 'Cook · [Shop name]', sub: 'JP Nagar · ₹15,000–18,000 · cooking trial', steps: steps(2), note: 'Reach by 10:50 am · directions inside' },
    { status: 'Laboura is fixing the time', tone: 'amber', when: 'Accepted 18 Dec', title: 'Cook · Mess, Puttenahalli', sub: '₹16,000–20,000 · food + stay', steps: steps(1), note: 'If the time is not fixed in 48 hours, this job does not count in your 3.' },
  ],
  Joined: [{ status: 'Not joined yet', tone: 'grey', when: '', title: 'Nothing here yet', sub: 'When you join a job, it shows here with your 60-day cover.', steps: steps(0), note: '' }],
  Closed: [
    { status: 'Not selected · no warning', tone: 'grey', when: '17 Dec', title: 'Cook · Hotel, Jayanagar', sub: 'You can go for another interview.', steps: steps(4), note: '' },
    { status: 'Hired someone else', tone: 'grey', when: '14 Dec', title: 'Cook · Canteen, Bannerghatta Rd', sub: 'You can go for another interview.', steps: steps(1), note: '' },
  ],
};

const TABS: readonly { key: TabKey; label: string }[] = [
  { key: 'Active', label: 'Active · 2' },
  { key: 'Joined', label: 'Joined' },
  { key: 'Closed', label: 'Closed · 2' },
];
const TAB_LABELS = TABS.map((t) => t.label);

/** Design artboard J7MyJobs: my jobs, the Placement service and warnings. */
function SampleJ7MyJobs() {
  const nav = useNav();
  const [tab, setTab] = useState<TabKey>('Active');
  const tabLabel = TABS.find((t) => t.key === tab)?.label ?? 'Active · 2';
  const pickTab = (label: string) => {
    const next = TABS.find((t) => t.label === label);
    if (next) setTab(next.key);
  };

  return (
    <Screen testID="j7-my-jobs" header={<Header title="My jobs" sub="Your interviews and results" />} tabs={<Tabs kind="js" active="" />}>
      <Grid cols={3} gap={8}>
        <View style={[styles.count, { backgroundColor: C.blue }]}>
          <Txt v="title" size={26} color={C.white}>2</Txt>
          <Txt v="tiny" w={600} color={C.white}>Interviews now</Txt>
        </View>
        <View style={[styles.count, { backgroundColor: '#FFF1E6' }]}>
          <Txt v="title" size={26} color="#B94E12">1</Txt>
          <Txt v="tiny" w={600} color="#B94E12">Waiting for result</Txt>
        </View>
        <View style={[styles.count, { backgroundColor: C.green100 }]}>
          <Txt v="title" size={26} color={C.greenText}>0</Txt>
          <Txt v="tiny" w={600} color={C.greenText}>Jobs got</Txt>
        </View>
      </Grid>

      <Hero gap={12}>
        <Between>
          <Txt v="title" size={18} color={C.white}>Placement service</Txt>
          <Pill tone="white">Active</Pill>
        </Between>
        <Row gap={10} align="stretch">
          <Glass label="Started" value="15 Dec" />
          <Glass label="Ends on" value="15 Jan" />
          <Glass label="Paid" value="₹499" />
        </Row>
        <Col gap={6}>
          <Between>
            <Txt v="hs" w={600}>Day 6 of 30</Txt>
            <Txt v="hs" w={600}>24 days left</Txt>
          </Between>
          <Bar pct={20} on="hero" />
        </Col>
        <Col gap={6}>
          <Between>
            <Txt v="hs" w={600}>Your 3 jobs</Txt>
            <Txt v="hs" w={600}>2 used · 1 left</Txt>
          </Between>
          <Slots used={2} />
        </Col>
        <Btn label="See receipt" variant="white" size="sm" to="J8Me" testID="j7-receipt" />
      </Hero>

      <Seg options={TAB_LABELS} value={tabLabel} onChange={pickTab} />

      {ALL[tab].map((a) => (
        <Card key={a.title} onPress={() => nav.open('J6Interview')} style={styles.job}>
          <Between style={{ flexWrap: 'wrap' }}>
            <Pill tone={a.tone}>{a.status}</Pill>
            {a.when ? <Txt v="tiny" muted>{a.when}</Txt> : null}
          </Between>
          <Col gap={4}>
            <Txt v="title" size={20}>{a.title}</Txt>
            <Txt v="small" muted>{a.sub}</Txt>
          </Col>
          <Row gap={4} align="flex-start">
            {a.steps.map((s) => (
              <Col key={s.n} grow gap={4}>
                <View style={[styles.stepBar, { backgroundColor: s.c }]} />
                <Txt v="cap" w={600} color={s.tc}>{s.n}</Txt>
              </Col>
            ))}
          </Row>
          {a.note ? <Txt v="tiny" w={600} color="#24345A">{a.note}</Txt> : null}
        </Card>
      ))}

      <Between style={{ marginTop: 8, minHeight: 28 }}>
        <Txt v="h2">Warnings</Txt>
        <Txt v="tiny" muted w={600}>0 of 3</Txt>
      </Between>
      <Card style={styles.clear}>
        <Row gap={12}>
          <View style={styles.clearIcon}>
            <Icon d={ic.check} size={22} color={C.white} sw={3} />
          </View>
          <Col grow>
            <Txt v="title" color="#0B4F37">No warnings. All clear.</Txt>
            <Txt v="small" color={C.greenText}>3 warnings end your plan with no refund. To go on, you pay ₹499 again.</Txt>
          </Col>
        </Row>
        <Txt v="small" style={{ lineHeight: 23 }}>
          <B>A warning comes only if you</B> miss an interview without telling us. Changing the time before it starts gives no warning. Saying no to a job gives no warning, but saying no to a job that fits you, or not replying in 48 hours, ends your money-back choice.
        </Txt>
        <Txt v="link" onPress={() => nav.open('Q4Appeal')} testID="j7-appeal">Think a warning is wrong? Appeal ›</Txt>
      </Card>

      <Card variant="soft" row style={{ alignItems: 'flex-start' }}>
        <Tile tone="green">
          <Icon d={ic.shield} size={22} color={tileFg('green')} sw={2} />
        </Tile>
        <Col grow gap={4}>
          <Txt v="small" w={700}>Your money is protected</Txt>
          <Txt v="small" muted>
            If your 3 jobs do not work out and you missed no interview, you choose: ₹499 back, or 3 more jobs, one time. We check and refund within 3 working days. Got a job and it ended within 60 days? Your next job is free.
          </Txt>
        </Col>
      </Card>
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J7MyJobs() {
  return isV2Connected() ? <LiveJ7MyJobs /> : <SampleJ7MyJobs />;
}

const styles = StyleSheet.create({
  count: { borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
  job: { borderLeftWidth: 6, borderLeftColor: C.blue },
  stepBar: { height: 6, borderRadius: 3 },
  clear: { backgroundColor: C.green100, borderColor: '#A9DFC6' },
  clearIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' },
});
