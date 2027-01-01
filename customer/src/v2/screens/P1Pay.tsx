import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveP1Pay from '../live/LiveP1Pay';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { B, Between, Btn, C, Card, Chip, Col, Grid, Header, Icon, Li, List, NOTE_FG, Note, Num, Pill, Row, Screen, Txt, ic } from '../ui';

type Plan = 'pct' | 'flat';

interface PayText {
  title: string;
  sub: string;
  lead: string;
  gets: readonly { n: string; t: string; s: string }[];
  promise: string;
  clockT: string;
  clockS: string;
  checkName: string;
  rules: readonly { t: string; s: string }[];
  free: string;
}

const JS: PayText = {
  title: 'Start your job search',
  sub: 'Pay once · ₹499, GST included',
  lead: 'You pay for Laboura’s placement service: our team works for you until you join a job.',
  gets: [
    { n: '1', t: 'Say Interested on up to 3 jobs', s: 'A job counts only when the business also says yes. If they say no, cancel or do not turn up, it does not count.' },
    { n: '2', t: 'Our team fixes every interview', s: 'We call you and the business, set the time and send you the address.' },
    { n: '3', t: 'Help until you join', s: 'Reminders, time changes and a person to talk to, Monday to Saturday, 9 am – 7 pm.' },
  ],
  promise: 'If your 3 jobs do not work out and it is not your fault, you choose: your ₹499 back, or 3 more jobs. One time.',
  clockT: 'Your 30 days start when both steps are done',
  clockS: 'ID check and payment. If you pay first, the days start only after your ID check.',
  checkName: 'ID check',
  rules: [
    { t: 'Miss an interview without telling us: 1 warning', s: '3 warnings end your plan with no refund. To go on, you pay ₹499 again.' },
    // Owner's call, 25 Dec 2026: saying no to a suitable job, or 48 hours of silence, ends the refund. Shown before payment.
    { t: 'Say no to a job that fits you, or no reply in 48 hours: no money back', s: 'A job fits when it matches the work, area, salary and shift you gave us. This gives no warning, and you can still use your other jobs.' },
    { t: 'Change the time before it starts: no warning', s: 'Tell us before the interview and we set a new time.' },
  ],
  free: 'Looking at jobs stays free.',
};

const BZ: PayText = {
  title: 'Pay once for this vacancy',
  sub: 'Cook · 1 person · top salary ₹20,000',
  lead: 'You pay for Laboura’s placement service: our team brings you ID-checked people and fixes the interviews.',
  gets: [
    { n: '1', t: 'Say Interested in up to 3 people', s: 'For each person you need. A person counts only when they also say yes. If they do not turn up, that one does not count.' },
    { n: '2', t: 'Our team fixes every interview', s: 'We call you and the person, set the time and send them your address.' },
    { n: '3', t: 'Help until they join', s: 'Tell us how each interview went. We show you the next person.' },
  ],
  promise: 'If none of your 3 people work out and it is not your fault, you choose: your money back, or 3 more people. One time. This is the same on both options.',
  clockT: 'Your 30 days start when both steps are done',
  clockS: 'Business check and payment. If you pay first, the days start only after the check.',
  checkName: 'Business check',
  rules: [
    { t: 'Looking at people is free', s: 'You see photo, work, experience and salary before you pay. Names show after you both say yes.' },
    { t: 'Numbers stay hidden', s: 'Laboura’s team connects you with the person.' },
  ],
  free: 'Posting a vacancy stays free.',
};

const PLANS: readonly { id: Plan; n: string; price: string; calc: string; extra: string }[] = [
  { id: 'pct', n: '15% option', price: '₹3,000 + GST', calc: '15% of your top salary ₹20,000 for one month', extra: '2 free replacements for 60 days after joining (terms apply).' },
  { id: 'flat', n: '₹499 option', price: '₹499 + GST', calc: 'Fixed price · any vacancy', extra: 'No replacement after joining.' },
];

const APPS = ['PhonePe', 'Google Pay', 'Paytm', 'Other UPI'] as const;

/** Rupees the Indian way: ₹3,540 and ₹588.82 (two decimals only when there are paise). */
function money(n: number): string {
  const paise = Math.round(n * 100);
  const whole = Math.floor(paise / 100);
  const rest = paise % 100;
  const digits = String(whole);
  const grouped = digits.length <= 3 ? digits : `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${digits.slice(-3)}`;
  return rest ? `₹${grouped}.${String(rest).padStart(2, '0')}` : `₹${grouped}`;
}

/** The connected build shows the real fee; every other build draws the design P1Pay and P1b_PayBusiness (what the fee pays for, the promise, the UPI payment). No hook here. */
export default function P1Pay() {
  return isV2Connected() ? <LiveP1Pay /> : <SampleP1Pay />;
}

export function SampleP1Pay() {
  const nav = useNav();
  const p = useParams();
  const { s, set } = useV2();
  // A business starts from the option it picked before (the sample store remembers it).
  const [plan, setPlan] = useState<Plan>(s.bizPlan);
  const [app, setApp] = useState<string>('PhonePe');

  const biz = p.who === 'Business';
  const who = biz ? 'Business' : 'Job seeker';
  const text = biz ? BZ : JS;
  const base = biz ? (plan === 'flat' ? 499 : 3000) : 499;
  const g = Math.round(base * 0.18 * 100) / 100;
  const fee = biz ? money(base) : '₹499';
  const gst = money(g);
  const total = biz ? money(Math.round((base + g) * 100) / 100) : '₹499';
  const feeNote = biz ? (plan === 'flat' ? '₹499 option · GST is added' : '15% of one month’s top salary · GST is added') : 'Paid once · GST included';

  const pay = () => {
    if (biz) set({ bizPlan: plan });
    nav.go('Q1Payment', { who });
  };

  return (
    <Screen testID="p1-pay" header={<Header back backTo={biz ? 'B4Candidate' : 'J4Job'} title={text.title} sub={text.sub} />}>
      {biz ? (
        <>
          <Txt v="lbl">Choose one for this vacancy</Txt>
          <Col gap={8}>
            {PLANS.map((option) => {
              const on = plan === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setPlan(option.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, checked: on }}
                  accessibilityLabel={`${option.n}, ${option.price}`}
                  testID={`p1-plan-${option.id}`}
                  style={[styles.plan, on ? styles.planOn : null]}
                >
                  <View style={[styles.box, on ? styles.boxOn : null]}>{on ? <Icon d={ic.check} size={16} color={C.white} sw={3.2} /> : null}</View>
                  <Col grow gap={4}>
                    <Between>
                      <Txt v="tiny" w={700} style={{ flexShrink: 1 }}>
                        {option.n}
                      </Txt>
                      <Txt v="money">{option.price}</Txt>
                    </Between>
                    <Txt v="tiny" muted>
                      {option.calc}
                    </Txt>
                    <Txt v="tiny">{option.extra}</Txt>
                  </Col>
                </Pressable>
              );
            })}
          </Col>
        </>
      ) : null}

      <Card variant="soft">
        <Txt v="h2">What the fee pays for</Txt>
        <Txt v="small" muted>
          {text.lead}
        </Txt>
        {text.gets.map((get) => (
          <Row key={get.n} gap={12} align="flex-start">
            <Num>{get.n}</Num>
            <Col grow gap={4}>
              <Txt v="small" w={700}>
                {get.t}
              </Txt>
              <Txt v="tiny" muted>
                {get.s}
              </Txt>
            </Col>
          </Row>
        ))}
      </Card>

      <Note tone="ok">
        <Txt v="note" color={NOTE_FG.ok}>
          <B>Our promise.</B> {text.promise}
        </Txt>
      </Note>

      <Card>
        <Txt v="h2">Good to know before you pay</Txt>
        <List>
          <Li title={text.clockT} sub={text.clockS} />
          <Li title={text.checkName} sub="Step 1 of 2" right={<Pill tone="green">Done</Pill>} />
          <Li title="Payment" sub="Step 2 of 2" right={<Pill tone="amber">Not yet</Pill>} />
          {text.rules.map((rule, i) => (
            <Li key={rule.t} title={rule.t} sub={rule.s} last={i === text.rules.length - 1} />
          ))}
        </List>
      </Card>

      <Card gap={10}>
        <Between>
          <Txt v="small" muted>
            Paying to
          </Txt>
          <Pill tone="green">Registered company</Pill>
        </Between>
        <Txt v="h2">LABOURA PRIVATE LIMITED</Txt>
        <Txt v="tiny" muted>
          CIN U78100KA2026PTC232414 · FFK Tower, Tilak Nagar, Jayanagar, Bengaluru
        </Txt>
        <List>
          <Li
            title="Placement service fee"
            sub={feeNote}
            last={!biz}
            right={
              <Txt v="money" size={20} testID="p1-fee">
                {fee}
              </Txt>
            }
          />
          {biz ? <Li title="GST 18%" last right={<Txt v="money">{gst}</Txt>} /> : null}
        </List>
        <Txt v="lbl">Pay with UPI</Txt>
        <Grid cols={2} gap={8}>
          {APPS.map((name) => (
            <Chip key={name} label={name} on={app === name} onPress={() => setApp(name)} block center />
          ))}
        </Grid>
        <Btn size="lg" label={`Pay ${total}`} onPress={pay} testID="p1-pay-btn" />
        <Txt v="tiny" muted center>
          GST invoice on WhatsApp.{' '}
          <Txt v="link" size={14} onPress={() => nav.open('X4Privacy')}>
            Refund and cancellation terms
          </Txt>
        </Txt>
      </Card>

      <Note tone="info">{`${text.free} Laboura never asks for money outside this screen. Not by phone, not to a person's UPI.`}</Note>
    </Screen>
  );
}

const styles = StyleSheet.create({
  plan: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 12, borderRadius: 14, borderWidth: 2, borderColor: C.line, backgroundColor: C.white },
  planOn: { borderColor: C.blue, backgroundColor: '#F2F7FF' },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#9FB0CC', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: C.blue, backgroundColor: C.blue },
});
