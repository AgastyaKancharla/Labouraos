import { useState } from 'react';
import { View } from 'react-native';
import { useNav, useParams } from '../nav';
import { B, Btn, C, Card, Chip, Col, Grid, Header, Hero, Icon, IdCard, Input, Li, List, Note, NOTE_FG, Row, Screen, Select, Tick, Tile, Txt, soon, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveR1Register from '../live/LiveR1Register';

const TITLES = ['How you earn', 'About you', 'Your area', 'Rules and permission', 'Welcome'] as const;

const HOW: readonly { n: string; a: string; b: string; tone: Tone }[] = [
  { n: '1', a: 'Share your code or QR', b: 'On WhatsApp, or show it on your phone', tone: 'blue' },
  { n: '2', a: 'They register on Laboura', b: 'It takes them 2 minutes', tone: 'blue' },
  { n: '3', a: 'One of them joins a paid job', b: 'Laboura confirms it', tone: 'blue' },
  { n: '₹', a: '₹150 comes to your UPI', b: 'Usually the next day', tone: 'green' },
];

const RULES: readonly { i: string; tone: Tone; x: string }[] = [
  { i: '!', tone: 'red', x: 'Never take money from anyone. Laboura never asks for it.' },
  { i: '1', tone: 'blue', x: 'Your own code never pays you for yourself.' },
  { i: '2', tone: 'blue', x: 'Nothing is paid for referring businesses.' },
  { i: '3', tone: 'blue', x: 'You see only first names, never their number.' },
  { i: '4', tone: 'blue', x: 'Fake or repeated sign-ups cancel your money.' },
];

const PERMISSIONS = ['I agree to the partner terms.', 'My calls with Laboura may be recorded.', 'Laboura may check my ID before paying me.', 'Send me updates on WhatsApp (optional).'] as const;

const KINDS = ['Shop owner', 'Auto or cab driver', 'Security guard', 'Worker', 'A business', 'Other'] as const;

const DAYS = ['4', '1'] as const;
const MONTHS = ['August', 'May'] as const;
const YEARS = ['1988', '1995'] as const;

/** The design's "Use my location" icon: a small circle with four marks around it. */
const LOCATE = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4';
/** The design's WhatsApp bubble. */
const BUBBLE = 'M4 20l1.300-3.800A8 8 0 1 1 8 19z';
/** A drawing that stands for the QR (the sample build has no QR library). */
const QR = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2';

function startStep(text: string | undefined): number {
  const n = Number(text ?? 0);
  return Number.isFinite(n) ? Math.min(4, Math.max(0, Math.round(n))) : 0;
}

/** The square that stands for the partner's QR, with the code under it. */
function QrBox() {
  return (
    <Col gap={4} style={{ alignItems: 'center' }}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel="Your QR"
        style={{ width: 92, height: 92, borderRadius: 12, backgroundColor: C.white, borderWidth: 1.5, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon d={QR} size={64} color={C.navy} sw={1.5} />
      </View>
      <Txt v="cap" w={700}>RF-00482</Txt>
    </Col>
  );
}

/** Partner sign-up: how you earn, about you, your area, the rules and permission, and the Partner ID. */
function SampleR1Register() {
  const nav = useNav();
  const p = useParams();
  const [step, setStep] = useState(() => startStep(p.step));
  const [name, setName] = useState('Ramesh Reddy');
  const [day, setDay] = useState<string>(DAYS[0]);
  const [month, setMonth] = useState<string>(MONTHS[0]);
  const [year, setYear] = useState<string>(YEARS[0]);
  const [openSel, setOpenSel] = useState<'' | 'day' | 'month' | 'year'>('');
  const [kind, setKind] = useState<string>('Auto or cab driver');
  const [area, setArea] = useState('JP Nagar 8th Phase, Bengaluru');
  const [ticks, setTicks] = useState<readonly boolean[]>([false, false, false, false]);
  const [tried, setTried] = useState(false);

  const ready = ticks.slice(0, 3).every(Boolean);
  const canNext = step < 3 || (step === 3 && ready);
  const blocked = step === 3 && !ready;
  const done = step === 4;
  const kicker = step < 4 ? `${step + 1} of 4` : 'You are in';
  const pct = Math.round((Math.min(step + 1, 4) / 4) * 100);

  const next = () => setStep(Math.min(4, step + 1));
  const back = () => {
    if (step > 0) setStep(step - 1);
    else nav.back();
  };
  const toggleTick = (i: number) => setTicks(ticks.map((on, at) => (at === i ? !on : on)));
  const toggleSel = (which: 'day' | 'month' | 'year') => setOpenSel(openSel === which ? '' : which);

  return (
    <Screen
      testID="r1-register"
      header={
        <Header
          back
          onBack={back}
          kicker={kicker}
          title={TITLES[step]}
          progress={pct}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.open('X2Help')}>
              {"Need help? We'll call you"}
            </Txt>
          }
        />
      }
    >
      {step === 0 ? (
        <>
          <List>
            {HOW.map((h, i) => (
              <Li key={h.n} left={<Tile tone={h.tone}>{h.n}</Tile>} title={h.a} sub={h.b} last={i === HOW.length - 1} />
            ))}
          </List>
          <Hero gap={8}>
            <Txt v="money" size={30} color={C.white}>₹150</Txt>
            <Txt v="hs">for each person you refer who joins a paid job.</Txt>
          </Hero>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Input label="Your name" value={name} onChangeText={setName} testID="r1-name" />
          <Grid cols={3} gap={10}>
            <Select label="Day" options={DAYS} value={day} onChange={setDay} open={openSel === 'day'} onToggle={() => toggleSel('day')} />
            <Select label="Month" options={MONTHS} value={month} onChange={setMonth} open={openSel === 'month'} onToggle={() => toggleSel('month')} />
            <Select label="Year" options={YEARS} value={year} onChange={setYear} open={openSel === 'year'} onToggle={() => toggleSel('year')} />
          </Grid>
          <Txt v="tiny" muted>You must be 18 or older.</Txt>
          <Txt v="lbl">You are a</Txt>
          <Row wrap gap={8}>
            {KINDS.map((n) => (
              <Chip key={n} label={n} on={kind === n} onPress={() => setKind(n)} />
            ))}
          </Row>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Btn label="Use my location" variant="line" d={LOCATE} onPress={soon} />
          <Input label="Or type your area" value={area} onChangeText={setArea} testID="r1-area" />
          <Note tone="info">We use your area to show you where people near you need work.</Note>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <List>
            {RULES.map((r, i) => (
              <Li key={r.i} left={<Tile small tone={r.tone}>{r.i}</Tile>} last={i === RULES.length - 1}>
                <Txt v="small">{r.x}</Txt>
              </Li>
            ))}
          </List>
          <Txt v="lbl">
            Your permission <Txt v="lbl" muted w={400}>· the first 3 are needed</Txt>
          </Txt>
          {PERMISSIONS.map((text, i) => (
            <Tick key={text} on={ticks[i] === true} onPress={() => toggleTick(i)} warn={ticks[i] !== true && tried && i < 3}>
              {text}
            </Tick>
          ))}
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Col gap={4} style={{ alignItems: 'center' }}>
            <Txt v="big" center>Your Partner ID is ready</Txt>
            <Txt v="note" center>Share your code now. People can register straight away.</Txt>
          </Col>
          <IdCard
            kind="PARTNER ID"
            verified={false}
            name="Ramesh Reddy"
            line1="Auto or cab driver"
            line2="JP Nagar 8th Phase, Bengaluru"
            chips={['RF-00482', '₹150 per joining']}
            foot={['0 referred', 'earned ₹0', 'Since Dec 2026']}
          />
          <Card row style={{ padding: 12, gap: 14 }}>
            <QrBox />
            <Col grow gap={4}>
              <Txt v="small" w={700}>Your QR</Txt>
              <Txt v="tiny" muted>They scan it with their phone camera and your code fills by itself.</Txt>
            </Col>
          </Card>
          <Btn label="Share on WhatsApp" variant="green" d={BUBBLE} onPress={soon} />
          <Note tone="warn" style={{ paddingVertical: 10, paddingHorizontal: 12 }}>
            <Txt v="note" color={NOTE_FG.warn}>
              <B>To receive money:</B> add your photo, ID and UPI. Until then your code works for your first 10 people.
            </Txt>
          </Note>
        </>
      ) : null}
      {canNext ? <Btn label={step === 3 ? 'Become a partner' : 'Continue'} onPress={next} testID="r1-cta" /> : null}
      {blocked ? <Btn label="Become a partner" variant="dis" onPress={() => setTried(true)} testID="r1-cta" /> : null}
      {done ? (
        <>
          <Btn label="Get ready to be paid" to="R5Ready" testID="r1-ready" />
          <Btn label="Go to Home" variant="line" to="R2Home" testID="r1-home" />
        </>
      ) : null}
    </Screen>
  );
}

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function R1Register() {
  return isV2Connected() ? <LiveR1Register /> : <SampleR1Register />;
}
