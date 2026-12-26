import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { Btn, C, Card, Col, Header, Icon, IdCard, Input, Li, List, Note, Pill, Row, Screen, Tag, Tile, Txt, ic, soon, tileFg } from '../ui';
import { isV2Connected } from '../connected';
import LiveR5Ready from '../live/LiveR5Ready';

const TITLES = ['Get ready to be paid', 'Live selfie', 'Check your ID', 'Your UPI', 'All set'] as const;
const PCT = [0, 33, 66, 90, 100] as const;
const CTA = ['Start with my selfie', 'Take my selfie', 'Scan my Aadhaar', 'Save my UPI'] as const;

const STEPS: readonly { n: string; s: string; at: number }[] = [
  { n: 'Live selfie', s: 'Why: it goes on your Partner ID, so people trust you', at: 1 },
  { n: 'Check your ID', s: 'Why: so we pay the right person, and nobody refers himself', at: 2 },
  { n: 'Your UPI ID', s: 'Why: the money goes straight to your own account', at: 3 },
];

/** A drawing that stands for a QR (the camera view of the sample build is a picture, not a camera). */
const QR = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2';

function startStep(text: string | undefined): number {
  const n = Number(text ?? 0);
  return Number.isFinite(n) ? Math.min(4, Math.max(0, Math.round(n))) : 0;
}

/** Partner: selfie, ID and UPI, the three steps before Laboura can pay. */
function SampleR5Ready() {
  const nav = useNav();
  const p = useParams();
  const { set } = useV2();
  const [step, setStep] = useState(() => startStep(p.step));
  const [upi, setUpi] = useState('ramesh@ybl');

  useEffect(() => {
    if (step === 4) set({ refReady: true });
  }, [step, set]);

  const kicker = step === 0 ? '3 steps' : step < 4 ? `Step ${step} of 3` : 'Done';
  const back = () => {
    if (step > 0) setStep(step - 1);
    else nav.back();
  };

  return (
    <Screen
      testID="r5-ready"
      header={
        <Header
          back
          onBack={back}
          kicker={kicker}
          title={TITLES[step]}
          progress={PCT[step]}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.open('X2Help')}>
              Need help?
            </Txt>
          }
        />
      }
    >
      {step === 0 ? (
        <>
          <Card variant="focus" gap={8}>
            <Pill tone="orange">3 steps to receive money</Pill>
            <Txt v="h2">₹150 is waiting for you</Txt>
            <Txt v="small" muted>Kiran joined a job. To receive it, finish these 3 steps.</Txt>
          </Card>
          <List>
            {STEPS.map((t, i) => {
              const isDone = step > t.at;
              const tone = isDone ? 'green' : 'blue';
              return (
                <Li
                  key={t.n}
                  left={<Tile small tone={tone}>{isDone ? <Icon d={ic.check} size={18} color={tileFg(tone)} sw={3} /> : String(t.at)}</Tile>}
                  title={t.n}
                  sub={t.s}
                  right={<Pill tone={isDone ? 'green' : 'grey'}>{isDone ? 'Done' : step === 0 && t.at === 1 ? 'Next' : 'To do'}</Pill>}
                  last={i === STEPS.length - 1}
                />
              );
            })}
          </List>
          <Note tone="info">We check that you did not refer yourself. If the checks fail, the waiting money is cancelled.</Note>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <View style={[styles.cam, { height: 300 }]}>
            <View style={styles.oval} />
            <View style={[styles.camLabel, { top: 14 }]}>
              <Row>
                <Pill tone="white">Move closer · keep still</Pill>
              </Row>
            </View>
          </View>
          <Row wrap gap={8}>
            <Tag>Good light</Tag>
            <Tag>No cap</Tag>
            <Tag>Only you</Tag>
          </Row>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <View style={[styles.cam, { height: 280 }]}>
            <View style={styles.frame}>
              <Icon d={QR} size={86} color={C.white} sw={1.5} />
            </View>
            <View style={[styles.camLabel, { bottom: 14 }]}>
              <Row>
                <Pill tone="white">Point at the QR on your Aadhaar</Pill>
              </Row>
            </View>
          </View>
          <Txt v="note">We keep only the last 4 digits of your Aadhaar number.</Txt>
          <Txt v="link" center onPress={soon} testID="r5-other-id">QR not readable? Use another ID</Txt>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Input label="Your UPI ID" value={upi} onChangeText={setUpi} testID="r5-upi" />
          <Note tone="ok">Name on this UPI matches your ID: Ramesh Reddy.</Note>
          <Note tone="info">Money is sent only to a UPI in your own name. Changing it later keeps a 48-hour wait.</Note>
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Col gap={4} style={{ alignItems: 'center' }}>
            <Txt v="big" center>You can now be paid</Txt>
            <Txt v="note" center>₹150 for Kiran reaches your UPI after approval, usually by tomorrow.</Txt>
          </Col>
          <IdCard
            kind="PARTNER ID"
            verified
            name="Ramesh Reddy"
            line1="Auto or cab driver"
            line2="JP Nagar 8th Phase, Bengaluru"
            chips={['RF-00482', '₹150 per joining']}
            foot={['5 referred', 'earned ₹450', 'Can be paid']}
          />
        </>
      ) : null}
      {step < 4 ? (
        <Btn label={CTA[step] ?? CTA[3]} onPress={() => setStep(Math.min(4, step + 1))} testID="r5-cta" />
      ) : (
        <Btn label="See payouts" to="R4Payouts" testID="r5-payouts" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  cam: { borderRadius: 26, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  oval: { width: 190, height: 250, borderRadius: 125, borderWidth: 3, borderColor: C.white },
  frame: { width: 190, height: 190, borderWidth: 3, borderStyle: 'dashed', borderColor: C.cyan, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  camLabel: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function R5Ready() {
  return isV2Connected() ? <LiveR5Ready /> : <SampleR5Ready />;
}
