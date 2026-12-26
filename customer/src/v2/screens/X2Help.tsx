import { useState } from 'react';
import { Linking, Pressable, StyleSheet } from 'react-native';
import { isV2Connected } from '../connected';
import LiveX2Help from '../live/LiveX2Help';
import { useNav, useParams } from '../nav';
import { Between, Btn, C, Card, Chip, Header, Icon, Li, List, Panel, Pill, Row, Screen, Sec, Seg, Sheet, Tile, Txt, ic, soon, tileFg, type Tone } from '../ui';

const QA: readonly { q: string; a: string }[] = [
  { q: 'When do I pay ₹499?', a: 'Once, before you say Interested in a job or say yes to a business. ₹499, GST included. Looking at jobs is free.' },
  { q: 'When do I get my refund?', a: 'If your 3 jobs do not work out and you missed no interview, you choose: ₹499 back, or 3 more jobs, one time. A refund reaches your UPI within 3 working days after our check.' },
  { q: 'What is a warning?', a: 'You get one only if you miss an interview without telling us. 3 warnings end your plan, and you pay ₹499 again to go on. You can appeal any warning.' },
  { q: 'Why can’t I see the shop name?', a: 'It shows after you and the business both say yes and Laboura fixes the interview.' },
  { q: 'Is my number shared?', a: 'No. Laboura’s team connects you with the business. Your number stays hidden.' },
  { q: 'I joined and the job ended early', a: 'Tell us within 60 days of joining. Your next job is free.' },
];

const REPORTS: readonly { n: string; tone: Tone; i: string }[] = [
  { n: 'Someone asked me for money', tone: 'red', i: 'M12 8v5M12 16h.01M12 3l9 16H3z' },
  { n: 'Fake job or fake person', tone: 'blue', i: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 9l6 6M15 9l-6 6' },
  { n: 'Payment or refund problem', tone: 'blue', i: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
  { n: 'App not working', tone: 'blue', i: 'M7 3h10v18H7zM11 18h2' },
];

/** Call opens the phone's dialler and Email opens the mail app; Chat waits for the connected app. */
const callLaboura = () => {
  void Linking.openURL('tel:08048318000');
};
const emailLaboura = () => {
  void Linking.openURL('mailto:hello@laboura.com');
};

const CONTACTS: readonly { title: string; sub: string; tone: Tone; i: string; btn: string; press: () => void }[] = [
  { title: 'WhatsApp +91 91803 12719', sub: 'Message any time · we reply in office hours', tone: 'green', i: 'M4 20l1.3-3.8A8 8 0 1 1 8 19z', btn: 'Chat', press: soon },
  { title: 'Call 080-4831 8000', sub: 'Mon–Sat, 9 am – 7 pm', tone: 'blue', i: ic.phone, btn: 'Call', press: callLaboura },
  { title: 'hello@laboura.com', sub: 'For documents and complaints · reply in 1 working day', tone: 'blue', i: ic.mail, btn: 'Email', press: emailLaboura },
];

const TOPICS = ['Payment', 'Refund', 'Interview', 'A warning', 'Other'] as const;
const WHEN_OPEN = ['Within 1 hour', 'This evening', 'Tomorrow'] as const;
const WHEN_CLOSED = ['Tomorrow 9 am', 'Tomorrow noon', 'Tomorrow 4 pm'] as const;

/** Help: the sample page, or in the connected build Laboura's real contact details and call-back requests. */
export default function X2Help() {
  return isV2Connected() ? <LiveX2Help /> : <SampleX2Help />;
}

/** Design artboard X2Help: help, talk to Laboura, common questions, report a problem. */
function SampleX2Help() {
  const nav = useNav();
  const p = useParams();
  // The office is open unless the screen is opened with open=0 or open=false.
  const open = !(p.open === '0' || p.open === 'false');
  const [f, setF] = useState(0);
  const [cb, setCb] = useState(false);
  const [topic, setTopic] = useState<string>('Payment');
  const [when, setWhen] = useState<string>('Within 1 hour');

  const closeCb = () => setCb(false);

  return (
    <Screen
      testID="x2-help"
      header={<Header back backTo="J2Home" title="Help" />}
      sheet={
        <Sheet visible={cb} title={"We'll call you back"} onClose={closeCb} actions={<Btn label="Request call back" onPress={closeCb} testID="x2-request-callback" />}>
          <Txt v="lbl">About</Txt>
          <Row wrap gap={8}>
            {TOPICS.map((n) => (
              <Chip key={n} label={n} on={topic === n} onPress={() => setTopic(n)} />
            ))}
          </Row>
          <Txt v="lbl">When</Txt>
          <Seg options={open ? WHEN_OPEN : WHEN_CLOSED} value={when} onChange={setWhen} />
        </Sheet>
      }
    >
      <Card variant="lift" gap={12}>
        <Between>
          <Txt v="title">Talk to Laboura</Txt>
          <Pill tone={open ? 'green' : 'grey'}>{open ? 'Open now' : 'Closed · opens 9 am'}</Pill>
        </Between>
        <Txt v="small" muted>Monday to Saturday, 9 am – 7 pm</Txt>
        <Panel style={styles.idRow}>
          <Txt v="tiny" muted>Keep your Laboura ID ready</Txt>
          <Txt v="h2" style={{ letterSpacing: 1 }}>LB-20481</Txt>
        </Panel>
        <List>
          {CONTACTS.map((c, i) => (
            <Li
              key={c.btn}
              left={
                <Tile tone={c.tone} size={40}>
                  <Icon d={c.i} size={20} color={tileFg(c.tone)} sw={2} />
                </Tile>
              }
              title={c.title}
              sub={c.sub}
              right={<Btn label={c.btn} variant="line" size="sm" style={styles.contactBtn} onPress={c.press} testID={`x2-${c.btn.toLowerCase()}`} />}
              last={i === CONTACTS.length - 1}
            />
          ))}
        </List>
        <Btn label="Ask us to call you back" variant="line" onPress={() => setCb(true)} testID="x2-callback" />
      </Card>

      <Sec title="Common questions" />
      <List>
        {QA.map((x, i) => {
          const isOpen = f === i;
          return (
            <Pressable
              key={x.q}
              onPress={() => setF(isOpen ? -1 : i)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              style={[styles.faq, i === QA.length - 1 ? { borderBottomWidth: 0 } : null]}
              testID={`x2-faq-${i}`}
            >
              <Between>
                <Txt v="small" w={700} style={styles.faqQ}>{x.q}</Txt>
                <Txt v="small" w={600} size={22} color={C.blue}>{isOpen ? '−' : '+'}</Txt>
              </Between>
              {isOpen ? <Txt v="small" muted style={styles.faqA}>{x.a}</Txt> : null}
            </Pressable>
          );
        })}
      </List>

      <Sec title="Report a problem" />
      <List>
        {REPORTS.map((r, i) => (
          <Li
            key={r.n}
            left={
              <Tile small tone={r.tone}>
                <Icon d={r.i} size={18} color={tileFg(r.tone)} sw={2} />
              </Tile>
            }
            title={r.n}
            chevron
            onPress={soon}
            last={i === REPORTS.length - 1}
          />
        ))}
      </List>
      <Txt v="tiny" muted center>Laboura never asks for money outside the app. If anyone does, report it here.</Txt>
      <Card variant="soft" gap={4}>
        <Txt v="small" w={700}>LABOURA PRIVATE LIMITED</Txt>
        <Txt v="tiny" muted>
          {'CIN U78100KA2026PTC232414 · FFK Tower, Tilak Nagar, Jayanagar, Bengaluru\nGrievance Officer: Kancharla Agastya Chowdary · hello@laboura.com'}
        </Txt>
        <Txt v="link" onPress={() => nav.open('X4Privacy')} testID="x2-privacy">Privacy, terms and refunds ›</Txt>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  idRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  faq: { paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.lineSoft, minHeight: 58, justifyContent: 'center', backgroundColor: C.white },
  contactBtn: { alignSelf: 'center' },
  faqQ: { flex: 1, paddingRight: 10 },
  faqA: { lineHeight: 23, marginTop: 8 },
});
