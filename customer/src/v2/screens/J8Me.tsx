import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNav } from '../nav';
import { useV2 } from '../store';
import { Avatar, Bar, Between, Btn, C, Card, Col, Header, Icon, Li, List, Note, Pill, Row, Screen, Sec, Stepper, Tabs, Tile, Toggle, Txt, ic, soon, tileFg, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveJ8Me from '../live/LiveJ8Me';

/** What the six jobs near him pay (sample data of the design). */
const NEAR_PAY = [18000, 20000, 16000, 22000, 15000, 14000] as const;

/** Rupees with Indian commas: 16000 is "₹16,000", 120000 is "₹1,20,000". */
function inr(n: number): string {
  const digits = String(Math.round(n));
  if (digits.length <= 3) return `₹${digits}`;
  const last = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest},${last}`;
}

const PREFS: readonly { k: string; v: string; tone: Tone; i: string }[] = [
  { k: 'Name', v: 'Ravi Kumar S · from your ID', tone: 'green', i: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c1-4 4-6 8-6s7 2 8 6' },
  { k: 'Date of birth', v: '12 May 1998 · from your ID', tone: 'green', i: 'M5 5h14v14H5zM5 9h14M9 3v4M15 3v4' },
  { k: 'Gender', v: 'Male · from your ID', tone: 'green', i: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12v8M9 17h6' },
  { k: 'Photo', v: 'Live selfie · taken 15 Dec', tone: 'green', i: 'M4 8h3l2-3h6l2 3h3v11H4zM12 11a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z' },
  { k: 'Work and experience', v: 'Cook · 4 years', tone: 'blue', i: 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16' },
  { k: 'Last job', v: 'Hotel, Jayanagar · Cook', tone: 'blue', i: 'M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19l1-5.8L3.5 9.2l5.9-.8z' },
  { k: 'Area and distance', v: 'JP Nagar 8th Phase · within 5 km', tone: 'blue', i: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z' },
  { k: 'Shift and kind of job', v: 'Day · Full time', tone: 'blue', i: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
  { k: 'Needs', v: 'Food', tone: 'blue', i: 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10' },
  { k: 'Languages', v: 'Kannada, Hindi', tone: 'blue', i: 'M4 5h10M9 3v2M6 5c1 4 4 7 8 8M12 5c-1 4-4 7-8 8' },
];

const TOGGLES: readonly { n: string; s: string }[] = [
  { n: 'Fingerprint login', s: 'Open the app with your fingerprint' },
  { n: 'WhatsApp updates', s: 'Interview times, replies, receipts' },
  { n: 'Offers and news', s: 'Optional' },
];

/** Settings rows that lead nowhere in the design (`href="#"`): they say "Not in this sample yet". */
const SETTING_LINKS: readonly { n: string; s: string }[] = [
  { n: 'App language', s: 'English' },
  { n: 'Change PIN', s: 'Last changed 15 Dec' },
  { n: 'Change mobile number', s: '+91 83284 44057' },
];

// Icons of the design that are a shape plus a path, written as one path.
const I_REFUND = 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5';
const I_CARD = 'M5 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM3 10h18';
const I_CASE = 'M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 7V5h6v2';
const I_HEADSET = 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z';
const I_ADD_PERSON = 'M9 4.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM3 20c.6-3.5 3-5.5 6-5.500M16 11v6M13 14h6';
const I_SHIELD = 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z';
const I_TRASH = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13';

function RowIcon({ tone, d, sw = 2 }: { tone: Tone; d: string; sw?: number }) {
  return (
    <Tile small tone={tone}>
      <Icon d={d} size={18} color={tileFg(tone)} sw={sw} />
    </Tile>
  );
}

/** Design artboard J8Me: the Me tab, where every detail can be changed. */
function SampleJ8Me() {
  const nav = useNav();
  const { reset } = useV2();
  const [sal, setSal] = useState(16000);
  const [t, setT] = useState<boolean[]>([true, true, false]);

  const fits = NEAR_PAY.filter((x) => x >= sal).length;
  const nudge = `${fits} jobs near you pay this much. ${fits >= 3 ? 'Good range.' : 'Lowering it shows you more jobs.'}`;
  const flip = (i: number) => setT((old) => old.map((on, at) => (at === i ? !on : on)));

  return (
    <Screen testID="j8-me" header={<Header title="Me" />} tabs={<Tabs kind="js" active="me" />}>
      <Card variant="lift" gap={8} style={{ alignItems: 'center' }}>
        <View>
          <Avatar w={92} h={92} radius={46} ring={C.white} />
          <View style={styles.verified} accessible accessibilityLabel="Verified">
            <Icon d="M7 12.5l3.2 3.2L17 9" size={20} color={C.white} sw={2.4} />
          </View>
        </View>
        <Txt v="big" center>Ravi Kumar</Txt>
        <Txt v="small" muted center>+91 83284 44057 · ID LB-20481</Txt>
        <Row wrap gap={6} style={{ justifyContent: 'center' }}>
          <Pill tone="green" d={ic.check}>Aadhaar ••••4821</Pill>
          <Pill tone="green" d={ic.check}>Selfie matched</Pill>
        </Row>
        <Col gap={6} style={styles.strength}>
          <Between>
            <Txt v="tiny" muted w={600}>Profile strength</Txt>
            <Txt v="tiny" muted w={600}>80%</Txt>
          </Between>
          <Bar pct={80} color={C.green} />
          <Txt v="link" onPress={() => nav.open('J9e_MoreWork')} testID="j8-more-work">Add where you last worked to reach 100% ›</Txt>
        </Col>
      </Card>

      <Between style={styles.sec}>
        <Txt v="h2">My details</Txt>
        <Txt v="tiny" muted>Change any time</Txt>
      </Between>
      <Card>
        <Txt v="small" muted w={600}>Salary you want</Txt>
        <Stepper value={inr(sal)} unit="per month" onDown={() => setSal((old) => Math.max(8000, old - 1000))} onUp={() => setSal((old) => old + 1000)} downLabel="Lower" upLabel="Raise" />
        <Note tone={fits >= 3 ? 'ok' : 'warn'}>{nudge}</Note>
      </Card>
      <List>
        {PREFS.map((pref, i) => (
          <Li key={pref.k} left={<RowIcon tone={pref.tone} d={pref.i} />} right={<Txt v="link">Change</Txt>} onPress={soon} last={i === PREFS.length - 1}>
            <Txt v="tiny" muted>{pref.k}</Txt>
            <Txt v="small" w={700}>{pref.v}</Txt>
          </Li>
        ))}
      </List>
      <Note tone="info">
        You can change everything. Work, area, salary, shift and languages change at once. Name, date of birth and gender must match your ID, so we check your ID again. A new photo needs a new live selfie that matches your ID. Your old details stay until the check passes. We ask your PIN first.
      </Note>

      <Sec title="Payments" link="All" onLink={soon} />
      <List>
        <Li
          left={<RowIcon tone="green" d={ic.check} sw={2.4} />}
          title="Placement service"
          sub="15 Dec · UPI · LB-R-2612-00123"
          right={
            <Col style={{ alignItems: 'flex-end' }}>
              <Txt v="small" w={700}>₹499</Txt>
              <Txt v="link" size={14} onPress={soon} testID="j8-receipt">Receipt</Txt>
            </Col>
          }
        />
        <Li left={<RowIcon tone="grey" d={I_REFUND} />} title="Refund, if your 3 jobs do not work out" sub="Your choice: ₹499 back or 3 more jobs · goes to ravi@okaxis" right={<Pill tone="grey">Not due</Pill>} />
        <Li left={<RowIcon tone="blue" d={I_CARD} />} title="Refund UPI ID" sub="ravi@okaxis · checked" right={<Txt v="link">Change</Txt>} onPress={soon} last testID="j8-upi" />
      </List>

      <Sec title="Settings" />
      <List>
        {TOGGLES.map((x, i) => (
          <Li key={x.n} title={x.n} sub={x.s} right={<Toggle on={t[i] === true} onChange={() => flip(i)} label={x.n} />} />
        ))}
        {SETTING_LINKS.map((x, i) => (
          <Li key={x.n} title={x.n} sub={x.s} chevron onPress={soon} last={i === SETTING_LINKS.length - 1} />
        ))}
      </List>

      <Sec title="More" />
      <List>
        <Li left={<RowIcon tone="blue" d={I_CASE} />} title="My jobs and Placement service" sub="Cover, refund date, warnings" chevron onPress={() => nav.open('J7MyJobs')} testID="j8-my-jobs" />
        <Li left={<RowIcon tone="grey" d={I_HEADSET} />} title="Help and talk to Laboura" chevron onPress={() => nav.open('X2Help')} testID="j8-help" />
        <Li left={<RowIcon tone="blue" d={I_ADD_PERSON} />} title="I also need staff" sub="Add a business profile" chevron onPress={() => nav.open('B1Register')} testID="j8-need-staff" />
        <Li left={<RowIcon tone="blue" d={I_ADD_PERSON} />} title="Refer people · earn ₹150" sub="Become a referral partner" chevron onPress={() => nav.open('R1Register')} testID="j8-refer" />
        <Li left={<RowIcon tone="blue" d={I_SHIELD} />} title="Privacy, terms and my data" chevron onPress={() => nav.open('X4Privacy')} testID="j8-privacy" />
        <Li left={<RowIcon tone="red" d={I_TRASH} />} chevron last onPress={() => nav.open('X3Delete')} testID="j8-delete">
          <Txt v="small" w={700} color={C.redText}>Delete my account</Txt>
        </Li>
      </List>
      <Btn
        label="Log out"
        variant="line"
        onPress={() => {
          reset();
          nav.open('S1Welcome');
        }}
        testID="j8-logout"
      />
      <Txt v="tiny" muted center>Laboura · version 2.0</Txt>
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J8Me() {
  return isV2Connected() ? <LiveJ8Me /> : <SampleJ8Me />;
}

const styles = StyleSheet.create({
  verified: {
    position: 'absolute',
    right: -2,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#1C9A6C',
    borderWidth: 2,
    borderColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  strength: { alignSelf: 'stretch', marginTop: 6 },
  sec: { marginTop: 8, minHeight: 28 },
});
