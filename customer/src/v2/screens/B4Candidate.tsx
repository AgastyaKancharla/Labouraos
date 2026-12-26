import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveB4Candidate from '../live/LiveB4Candidate';
import { useParams } from '../nav';
import { useV2 } from '../store';
import { Avatar, Bar, Between, Btn, C, Card, Chip, Col, Fact, Grid, Header, Icon, IconBtn, Note, Num, Pill, Row, Screen, Sec, Sheet, Step, Tile, Txt, ic, soon, tileFg } from '../ui';

/** Design "B4Candidate": a person's profile for a business: "I'm interested", choose how to pay, then waiting for their yes. */

type Plan = 'pct' | 'flat';

const FACTS: readonly { k: string; v: string; i: string }[] = [
  { k: 'Asks', v: '₹16,000 / month', i: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
  { k: 'Cooks', v: 'South + North Indian', i: 'M6 13a6 6 0 1 1 12 0v6H6zM4 19h16' },
  { k: 'Shift', v: 'Day', i: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
  { k: 'Needs', v: 'Food only', i: 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10' },
  { k: 'Languages', v: 'Kannada, Hindi', i: 'M4 5h10M9 3v2M6 5c1 4 4 7 8 8M12 5c-1 4-4 7-8 8' },
  { k: 'Can join', v: 'Within 3 days', i: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4' },
];

const FITS: readonly string[] = ['Asks ₹16,000, inside your ₹15,000 – 20,000', 'Cooks the cuisines you need', 'Day shift, same as yours', 'Speaks Kannada, like your vacancy', 'Lives 2.1 km from your shop'];

const HOW: readonly { n: string; t: string }[] = [
  { n: '1', t: 'You pay the Placement service fee once for this vacancy.' },
  { n: '2', t: 'You tap Interested. They say yes or no within 24 hours.' },
  { n: '3', t: 'Laboura calls you both and fixes the interview at your shop.' },
  { n: '4', t: 'Not suitable? Tell us and see the next person. You get 3 for each person you need.' },
];

const SHARED_POINT = '3 people for each person you need (3 helpers = 9 people, anyone you like). Tell us what happened after each interview. Person did not turn up? That one does not count.';
const LAST_POINT = 'None of the 3 work out? Money back or 3 more, one time';

const PLANS: readonly { id: Plan; n: string; price: string; calc: string; pts: readonly string[]; best: boolean }[] = [
  { id: 'pct', n: '15% option', price: '₹3,000', calc: '15% of your top salary ₹20,000', pts: ['2 free replacements for 60 days after joining (terms apply)', SHARED_POINT, LAST_POINT], best: true },
  { id: 'flat', n: '₹499 option', price: '₹588.82', calc: '₹499 + GST · fixed price · any vacancy', pts: ['No replacement after joining', SHARED_POINT, LAST_POINT], best: false },
];

const APPS: readonly string[] = ['PhonePe', 'Google Pay', 'Paytm', 'Other UPI'];

/** ₹ with Indian commas, and paise only when there are some (₹3,540 and ₹588.82), as the design's `money()`. */
function money(n: number): string {
  const parts = (n % 1 ? n.toFixed(2) : String(n)).split('.');
  const whole = parts[0] ?? '0';
  const paise = parts[1];
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return '₹' + grouped + (paise ? '.' + paise : '');
}

function SampleB4Candidate() {
  const p = useParams();
  const { s, set } = useV2();
  const [stage, setStage] = useState(0);
  const [picked, setPicked] = useState<Plan>(s.bizPaid ? s.bizPlan : 'pct');
  const [app, setApp] = useState('PhonePe');

  const first = !(p.firstVacancy === '0' || p.firstVacancy === 'false');
  const plan: Plan = first ? picked : 'pct';
  const base = plan === 'flat' ? 499 : 3000;
  const g = Math.round(base * 0.18 * 100) / 100;
  const tot = Math.round((base + g) * 100) / 100;
  const total = money(tot);
  const breakLine = 'Placement service fee ' + money(base) + ' + GST ' + money(g);

  const paid = stage === 2;
  const showPay = stage < 2;
  // The design's script fixes these two: the sheet always says that every vacancy has 2 choices.
  const firstNote = true;
  const notFirstNote = !firstNote;

  const lockBg = paid ? C.green100 : C.amber100;
  const lockC = paid ? C.greenText : C.amberText;

  // Someone who has already paid for this vacancy does not see the pay sheet again: this person is one more of their 3.
  const usedAll = s.bizPaid && s.bizUsed >= 3;
  const interested = () => {
    if (s.bizPaid) {
      set({ bizUsed: Math.min(3, s.bizUsed + 1) });
      setStage(2);
    } else {
      setStage(1);
    }
  };
  const pay = () => {
    setStage(2);
    set({ bizPaid: true, bizPlan: plan, bizUsed: s.bizUsed + 1 });
  };

  return (
    <Screen
      testID="b4-candidate"
      header={<Header back backTo="B3People" left={<Txt v="kicker">Cook for your vacancy</Txt>} right={<IconBtn d="M6 3h12v18l-6-4-6 4z" label="Save" onPress={soon} />} />}
      footer={
        showPay ? (
          <>
            <Btn label={usedAll ? 'You have used your 3 people' : "I'm interested"} size="lg" onPress={interested} disabled={usedAll} testID="b4-cta" />
            <Txt v="tiny" muted center testID="b4-cta-note">
              {usedAll ? 'If none worked out, choose your money back or 3 more people in Hiring.' : s.bizPaid ? 'Already paid for this vacancy. Nothing to pay now.' : 'You choose how to pay on the next step'}
            </Txt>
          </>
        ) : undefined
      }
      sheet={
        <Sheet
          visible={stage === 1}
          title="Choose how you pay"
          onClose={() => setStage(0)}
          actions={
            <>
              <Btn label={`Pay ${total}`} size="lg" onPress={pay} testID="b4-pay" />
              <Txt v="tiny" muted center>{`${breakLine} · GST invoice on WhatsApp`}</Txt>
            </>
          }
        >
          {firstNote ? <Txt v="note">Every vacancy has 2 choices. You pay once for this 1 cook. Then you can say Interested in up to 3 people, and Laboura fixes each interview.</Txt> : null}
          {notFirstNote ? <Txt v="note">From your second vacancy, the 15% option applies.</Txt> : null}
          {PLANS.map((pl) => {
            const on = plan === pl.id;
            return (
              <Pressable
                key={pl.id}
                onPress={() => setPicked(pl.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                testID={`b4-plan-${pl.id}`}
                style={[st.opt, { borderColor: on ? C.blue : C.line, backgroundColor: on ? '#F1F6FE' : C.white }]}
              >
                <Between>
                  <Row gap={8} style={{ flexShrink: 1 }}>
                    <View style={[st.radio, { borderColor: on ? C.blue : '#7385A8', backgroundColor: on ? C.blue : C.white }]}>{on ? <Icon d={ic.check} size={14} color={C.white} sw={3.2} /> : null}</View>
                    <Txt v="h2">{pl.n}</Txt>
                  </Row>
                  <Txt v="money" size={19}>{pl.price}</Txt>
                </Between>
                <Txt v="tiny" muted>{pl.calc}</Txt>
                <Col gap={4}>
                  {pl.pts.map((t) => {
                    const no = t.startsWith('No ');
                    return (
                      <Row key={t} gap={8} align="flex-start">
                        <View style={{ width: 14, paddingTop: 4 }}>
                          <Icon d={no ? ic.x : ic.check} size={14} color={no ? C.redText : C.green} sw={3} />
                        </View>
                        <Txt v="small" style={{ flex: 1 }}>{t}</Txt>
                      </Row>
                    );
                  })}
                </Col>
                {pl.best ? <Pill tone="green">Safer for you</Pill> : null}
              </Pressable>
            );
          })}
          <Txt v="lbl">Pay with</Txt>
          <Grid cols={2} gap={8}>
            {APPS.map((n) => (
              <Chip key={n} label={n} on={app === n} onPress={() => setApp(n)} block center />
            ))}
          </Grid>
        </Sheet>
      }
    >
      <Card variant="lift" gap={8} style={{ alignItems: 'center' }}>
        <View>
          <Avatar w={112} h={128} radius={22} bg="#9DBDE8" fg="rgba(255,255,255,0.8)" ring={C.white} />
          <View accessibilityLabel="Verified" style={st.badge}>
            <Icon d="M7 12.5l3.2 3.2L17 9" size={20} color={C.white} sw={2.4} />
          </View>
        </View>
        <Txt v="big" center style={{ marginTop: 4 }}>{paid ? 'Name shows when they say yes' : 'Cook, 26'}</Txt>
        <Txt v="small" muted center>Cook · 4 years · 2.1 km away</Txt>
        <Row wrap gap={6} style={{ justifyContent: 'center' }}>
          <Pill tone="green" d={ic.check}>Aadhaar checked</Pill>
          <Pill tone="green" d={ic.check}>Selfie matched</Pill>
          <Pill tone="blue">Active today</Pill>
        </Row>
        <View style={[st.lock, { backgroundColor: lockBg }]}>
          <Icon d={ic.lock} size={18} color={lockC} sw={2} />
          <Txt v="tiny" color={lockC} w={600} style={{ flex: 1 }}>{paid ? 'Interest sent. The name shows when they say yes.' : 'The name shows after you both say yes. Numbers stay hidden.'}</Txt>
        </View>
      </Card>

      <Grid cols={2}>
        {FACTS.map((f) => (
          <Fact key={f.k} label={f.k} value={f.v} d={f.i} tone="blue" />
        ))}
      </Grid>

      <Between style={{ marginTop: 8, minHeight: 28 }}>
        <Txt v="h2">Why this person fits</Txt>
        <Pill tone="green">5 of 5</Pill>
      </Between>
      <Card gap={10}>
        {FITS.map((w) => (
          <Row key={w} gap={10}>
            <Icon d={ic.check} size={18} color="#1C9A6C" sw={2.6} />
            <Txt v="small" style={{ flex: 1 }}>{w}</Txt>
          </Row>
        ))}
      </Card>

      <Sec title="Work history" />
      <Card gap={0}>
        <Step color={C.blue} title="Cook · Hotel, Jayanagar" sub="2023 – 2026 · 80 plates a day" />
        <Step color="#7385A8" title="Kitchen helper · Mess, BTM" sub="2022 – 2023" last />
      </Card>

      {showPay ? (
        <Card variant="soft" gap={12}>
          <Txt v="h2">How it works</Txt>
          {HOW.map((h) => (
            <Row key={h.n} gap={10} align="flex-start">
              <Num>{h.n}</Num>
              <Txt v="small" style={{ flex: 1 }}>{h.t}</Txt>
            </Row>
          ))}
        </Card>
      ) : null}

      {paid ? (
        <Card variant="focus" gap={12} testID="b4-waiting">
          <Row gap={12}>
            <Tile tone="blue">
              <Icon d={ic.clock} size={22} color={tileFg('blue')} sw={2} />
            </Tile>
            <Col gap={4} grow>
              <Txt w={700}>Waiting for their yes</Txt>
              <Txt v="small" muted>Up to 24 hours · usually under 2</Txt>
            </Col>
          </Row>
          <Bar pct={12} />
          <Txt v="tiny" muted>{`If they don't reply in time, you see "Not available" and this person does not count in your 3.`}</Txt>
          <Note tone="ok">{`Paid ${total} · receipt LB-B-2612-00418 sent on WhatsApp`}</Note>
          <Btn label="Go to Hiring" to="B5Hiring" testID="b4-hiring" />
        </Card>
      ) : null}
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function B4Candidate() {
  return isV2Connected() ? <LiveB4Candidate /> : <SampleB4Candidate />;
}

const st = StyleSheet.create({
  opt: { alignSelf: 'stretch', borderWidth: 2, borderRadius: 18, padding: 14, gap: 8 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: -8, bottom: -6, width: 30, height: 30, borderRadius: 15, backgroundColor: '#1C9A6C', borderWidth: 2, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch', marginTop: 6, padding: 12, borderRadius: 14 },
});
