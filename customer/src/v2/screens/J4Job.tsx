import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fonts } from '@/theme';
import { isV2Connected } from '../connected';
import LiveJ4Job from '../live/LiveJ4Job';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { B, Between, Btn, C, Card, Chip, Col, Fact, Grid, Header, Icon, IconBtn, Li, List, NOTE_FG, Note, Num, Pill, Row, Screen, Sheet, Tile, Txt, ic, soon } from '../ui';

const GLANCE: readonly { label: string; value: string; sub: string; bg: string; fg: string }[] = [
  { label: 'TIMING', value: '9 am – 9 pm', sub: 'Day shift · Tuesday off', bg: '#E3EDFB', fg: '#0055C0' },
  { label: 'YOU GET', value: 'Food given', sub: '2 meals a day', bg: '#FFF1E6', fg: '#B94E12' },
  { label: 'DISTANCE', value: '2.1 km', sub: '9 min by bike', bg: '#E1F5EC', fg: '#146B4B' },
  { label: 'THEY NEED', value: '1 cook', sub: 'Join this week', bg: '#FFF7D6', fg: '#8A6A00' },
];

const FACTS: readonly { k: string; v: string; i: string }[] = [
  { k: 'Shift', v: 'Day', i: 'M12 3v2M12 19v2M5 12H3M21 12h-2M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z' },
  { k: 'Timings', v: '9am – 9pm', i: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
  { k: 'Weekly off', v: '1 day', i: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4' },
  { k: 'Food', v: 'Given', i: 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 0-3 2-3 5s1 4 3 4v9' },
  { k: 'Stay', v: 'Not given', i: 'M3 11l9-7 9 7M5 10v10h14V10' },
  { k: 'Experience', v: '2+ years', i: 'M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19l1-5.8L3.5 9.2l5.9-.8z' },
  { k: 'Language', v: 'Kannada / Hindi', i: 'M4 5h10M9 3v2M6 5c1 4 4 7 8 8M12 5c-1 4-4 7-8 8M14 21l4-9 4 9M15.5 18h5' },
  { k: 'Needs', v: '1 person', i: 'M9 8a3.5 3.5 0 1 0 0-.1M3 20c.6-3.5 3-5.5 6-5.5s5.4 2 6 5.5' },
];

const SLOTS: readonly { d: string; h: string }[] = [
  { d: 'Tomorrow', h: '11:00 am' },
  { d: 'Tomorrow', h: '3:00 pm' },
  { d: 'Tue 22', h: '11:00 am' },
  { d: 'Tue 22', h: '3:00 pm' },
  { d: 'Wed 23', h: '11:00 am' },
  { d: 'Wed 23', h: '4:00 pm' },
];

const WORK = [
  'Cook South Indian breakfast and North Indian lunch for about 80 plates a day.',
  'Keep the kitchen clean and manage 1 helper.',
  'Salary on the 5th of every month. 1 day off a week.',
] as const;

const FITS = ['You cook South and North Indian', 'Pays above your ₹16,000', '2.1 km from home · day shift', 'You speak Kannada and Hindi'] as const;

const HOW: readonly { n: string; t: string; s: string }[] = [
  { n: '1', t: 'Pay once: ₹499, GST included', s: 'Say Interested on up to 3 jobs. If a business says no, cancels or does not turn up, that one does not count. If you miss an interview without telling us, it counts and you get a warning.' },
  { n: '2', t: 'Our team fixes the interview', s: 'When you and the business both say yes, we call you both and set the time.' },
  { n: '3', t: '3 jobs did not work out? You choose', s: '₹499 back, or 3 more jobs, one time. Not if you missed an interview without telling us, said no to a job that fits you, or did not reply in 48 hours.' },
];

const SHEET_GETS = ['Say Interested on up to 3 jobs', 'Our team fixes each interview for you', '3 did not work out? ₹499 back or 3 more jobs'] as const;

const APPS = ['PhonePe', 'Google Pay', 'Paytm', 'Other UPI'] as const;

const NEXT_STEPS = [
  '1. The business says yes or no within 24 hours.',
  '2. If yes, Laboura calls you both and fixes the interview.',
  '3. Then the shop name, address and time show here.',
  'It counts as 1 of your 3 jobs only if the business also says yes.',
].join('\n');

const BOOKMARK = 'M6 3h12v18l-6-4-6 4z';

type Stage = 'locked' | 'sheet' | 'done';

/** Job details, Interested and the pay sheet (design J4Job). */
function SampleJ4Job() {
  const nav = useNav();
  const p = useParams();
  const { s, set } = useV2();
  const [stage, setStage] = useState<Stage>('locked');
  const [app, setApp] = useState<string>('PhonePe');
  const [slot, setSlot] = useState(0);

  const pass = p.alreadyPaid === '1' || p.alreadyPaid === 'true' || s.jsPaid;
  const locked = stage !== 'done';
  const done = stage === 'done';
  // All 3 jobs used and paid: nothing more to say Interested on. Only the sample store brings this state, no artboard does.
  const usedUp = pass && s.jsUsed >= 3;
  const cta = usedUp ? 'You have used your 3 jobs' : pass ? "I'm interested" : "I'm interested · pay ₹499 once";

  /** One more of the 3 jobs is used (never more than 3). */
  const oneMore = Math.min(3, s.jsUsed + 1);
  const open = () => {
    if (pass) {
      setStage('done');
      set({ jsUsed: oneMore });
    } else {
      setStage('sheet');
    }
  };
  const close = () => setStage('locked');
  const pay = () => {
    setStage('done');
    set({ jsPaid: true, jsUsed: oneMore });
  };

  return (
    <Screen
      testID="j4-job"
      header={
        <Header
          back
          backTo="J3Jobs"
          right={
            <>
              <IconBtn d={ic.share} label="Share" onPress={soon} />
              <IconBtn d={BOOKMARK} label="Save job" onPress={soon} />
            </>
          }
        >
          <Row wrap gap={6} style={{ marginTop: 16 }}>
            <Pill tone="white">Best match</Pill>
            <Pill tone="white" d={ic.check}>
              Verified business
            </Pill>
            <Pill tone="white">2.1 km</Pill>
          </Row>
          <Text accessibilityRole="header" style={styles.h1}>
            Cook
          </Text>
          <Txt v="tiny" color={C.onHeader} style={{ marginTop: 4 }}>
            Restaurant · JP Nagar 8th Phase · 2.1 km from you · posted today
          </Txt>
          <View style={styles.salary}>
            <Col style={{ flexShrink: 1 }}>
              <Text style={styles.salaryLabel}>Salary every month</Text>
              <Text style={styles.salaryValue}>₹15,000 – 18,000</Text>
            </Col>
            <Col gap={4} style={{ alignItems: 'flex-end', flexShrink: 1 }}>
              <View style={styles.asked}>
                <Text style={styles.askedText}>Pays what you asked</Text>
              </View>
              <Text style={styles.salaryNote}>Day shift · Food given</Text>
            </Col>
          </View>
        </Header>
      }
      footer={
        locked ? (
          <>
            <Btn size="lg" label={cta} onPress={open} disabled={usedUp} testID="j4-cta" />
            {usedUp ? (
              <Txt v="tiny" muted center testID="j4-used-up">
                If they did not work out, choose your ₹499 back or 3 more jobs in My jobs.
              </Txt>
            ) : null}
          </>
        ) : undefined
      }
      sheet={
        <Sheet
          visible={stage === 'sheet'}
          title="Pay once, then say Interested"
          onClose={close}
          actions={
            <>
              <Btn size="lg" label="Pay ₹499" onPress={pay} testID="j4-pay" />
              <Txt v="tiny" muted center>
                Secure UPI payment to LABOURA PRIVATE LIMITED · GST receipt on WhatsApp
              </Txt>
            </>
          }
        >
          <List>
            <Li
              title="Placement service fee"
              sub="Paid once · GST included"
              last
              right={
                <Txt v="money" size={20}>
                  ₹499
                </Txt>
              }
            />
          </List>
          <Col gap={8}>
            {SHEET_GETS.map((line) => (
              <Row key={line} gap={10}>
                <Icon d={ic.check} size={18} color={C.green} sw={2.6} />
                <Txt v="small" style={{ flex: 1 }}>
                  {line}
                </Txt>
              </Row>
            ))}
          </Col>
          <Txt v="lbl">Pay with</Txt>
          <Grid cols={2} gap={8}>
            {APPS.map((name) => (
              <Chip key={name} label={name} on={app === name} onPress={() => setApp(name)} block center />
            ))}
          </Grid>
        </Sheet>
      }
    >
      <Grid cols={2} gap={8}>
        {GLANCE.map((g) => (
          <View key={g.label} style={[styles.glance, { backgroundColor: g.bg }]}>
            <Txt v="tiny" w={700} color={g.fg}>
              {g.label}
            </Txt>
            <Txt v="h2">{g.value}</Txt>
            <Txt v="tiny" muted>
              {g.sub}
            </Txt>
          </View>
        ))}
      </Grid>

      {done ? (
        <>
          <Card variant="focus" tone="good" style={{ alignItems: 'center' }}>
            <View style={styles.doneIcon}>
              <Icon d={ic.check} size={38} color="#1C9A6C" sw={2.6} />
            </View>
            <Txt v="big" center>
              Interest sent to the business
            </Txt>
            <Txt v="note" center>
              They say yes or no within 24 hours. We tell you on WhatsApp.
            </Txt>
          </Card>
          <Card>
            <Between>
              <Txt v="h2" style={{ flexShrink: 1 }}>
                What happens next
              </Txt>
              <Pill tone="amber">Waiting for their yes</Pill>
            </Between>
            <Txt v="small" muted>
              {NEXT_STEPS}
            </Txt>
            <Txt v="lbl">Which time suits you? Our team fixes it with the shop.</Txt>
            <Grid cols={3}>
              {SLOTS.map((t, i) => {
                const on = slot === i;
                return (
                  <Chip key={`${t.d} ${t.h}`} label={`${t.d} ${t.h}`} on={on} onPress={() => setSlot(i)} block center style={styles.slot}>
                    <Txt v="cap" w={600} color={on ? C.blue : C.navy}>
                      {t.d}
                    </Txt>
                    <Txt v="small" w={on ? 700 : 600} color={on ? C.blue : C.navy}>
                      {t.h}
                    </Txt>
                  </Chip>
                );
              })}
            </Grid>
            <Btn label="See my interviews" to="J5Requests" testID="j4-interviews" />
            <Btn variant="green" d={ic.phone} label="Call Laboura" onPress={() => nav.go('X2Help')} testID="j4-call" />
            <Txt v="tiny" muted center>
              Laboura connects you with the shop · numbers stay hidden
            </Txt>
          </Card>
        </>
      ) : null}

      <Grid cols={2}>
        {FACTS.map((f) => (
          <Fact key={f.k} label={f.k} value={f.v} d={f.i} tone="blue" />
        ))}
      </Grid>

      <Card>
        <Txt v="h2">About the work</Txt>
        <Col gap={8}>
          {WORK.map((line) => (
            <Row key={line} gap={10} align="flex-start">
              <View style={styles.bullet} />
              <Txt v="small" style={{ flex: 1 }}>
                {line}
              </Txt>
            </Row>
          ))}
        </Col>
      </Card>

      <Card>
        <Txt v="h2">Why it fits you</Txt>
        {FITS.map((line) => (
          <Row key={line} gap={10}>
            <Icon d={ic.check} size={18} color="#1C9A6C" sw={2.6} />
            <Txt v="small" style={{ flex: 1 }}>
              {line}
            </Txt>
          </Row>
        ))}
      </Card>

      {locked ? (
        <>
          <Card variant="dash">
            <Row gap={12}>
              <Tile style={{ backgroundColor: C.navy }}>
                <Icon d={ic.lock} size={22} color={C.white} sw={2} />
              </Tile>
              <Col grow gap={4}>
                <Txt w={700}>You see this after you both say yes</Txt>
                <Txt v="tiny" muted>
                  Shop name · address and map · interview time
                </Txt>
              </Col>
            </Row>
          </Card>
          <Card variant="soft">
            <Txt v="h2">How the ₹499 fee works</Txt>
            {HOW.map((h) => (
              <Row key={h.n} gap={12} align="flex-start">
                <Num>{h.n}</Num>
                <Col grow gap={4}>
                  <Txt v="small" w={700}>
                    {h.t}
                  </Txt>
                  <Txt v="tiny" muted>
                    {h.s}
                  </Txt>
                </Col>
              </Row>
            ))}
          </Card>
          {pass && !usedUp ? (
            <Note tone="ok">
              <Txt v="note" color={NOTE_FG.ok}>
                <B>You already paid the Placement service fee.</B> Nothing to pay now. You have 1 of your 3 jobs left after this one.
              </Txt>
            </Note>
          ) : null}
          <Txt v="note" center>
            Your 30 days start when your payment and your ID check are both done.{' '}
            <Txt v="link" onPress={() => nav.open('P1Pay')}>
              See all you get
            </Txt>
          </Txt>
        </>
      ) : null}
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J4Job() {
  return isV2Connected() ? <LiveJ4Job /> : <SampleJ4Job />;
}

const styles = StyleSheet.create({
  h1: { fontFamily: fonts.display700, fontSize: 26, lineHeight: 32, color: C.white, marginTop: 10 },
  salary: { marginTop: 14, backgroundColor: C.white, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  salaryLabel: { fontFamily: fonts.body600, fontSize: 12.5, color: '#55678C' },
  salaryValue: { fontFamily: fonts.display700, fontSize: 25, lineHeight: 32, color: C.green },
  asked: { backgroundColor: C.green100, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10 },
  askedText: { fontFamily: fonts.body700, fontSize: 12.5, color: C.greenText },
  salaryNote: { fontFamily: fonts.body400, fontSize: 12.5, color: '#55678C', textAlign: 'right' },
  glance: { borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
  doneIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: C.green100, alignItems: 'center', justifyContent: 'center' },
  slot: { flexDirection: 'column', gap: 0, minHeight: 56, paddingVertical: 6, paddingHorizontal: 4 },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.blue, marginTop: 8 },
});
