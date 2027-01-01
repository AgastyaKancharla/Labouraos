import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveJ9Verify from '../live/LiveJ9Verify';
import { useNav, useParams } from '../nav';
import { useV2 } from '../store';
import { B, BigIcon, Btn, C, Card, Col, Header, Icon, IdCard, Input, Li, List, Note, NOTE_FG, Pill, Row, Screen, Seg, Select, Tag, Tick, Tile, Txt, ic, tileFg } from '../ui';

/**
 * Job seeker ID check (design component J9Verify, artboards J9Verify to J9i_Gate): why, live selfie,
 * Aadhaar QR, the result, and the optional "More about your work". The camera views are placeholder
 * boxes: this sample screen opens no camera and sends nothing.
 */

type Result = 'Verified' | 'Confirm ID details' | 'Team lead check' | 'Selfie not clear';
const RESULTS: readonly Result[] = ['Verified', 'Confirm ID details', 'Team lead check', 'Selfie not clear'];

const KICKERS = ['2 steps · 2 minutes', 'Step 1 of 2', 'Step 2 of 2', 'Done', 'Optional'] as const;
const PROGRESS = [0, 35, 70, 100, 100] as const;
const YES_NO = ['Yes', 'No'] as const;
const JOIN = ['Immediately', 'In 1 week', 'In 15 days', 'In 1 month'] as const;

/** The dark colour of a camera view. */
const CAMERA = '#0B1E4A';

const ID_CARD_ICON = 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 10h4M7 14h6';
const QR_ICON = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2';

function startStep(raw: string | undefined, gate: boolean): number {
  if (raw === undefined) return gate ? 0 : 1;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(4, Math.max(0, Math.round(n))) : gate ? 0 : 1;
}

/** The connected build does the real steps; every other build draws the sample. No hook here. */
export default function J9Verify() {
  return isV2Connected() ? <LiveJ9Verify /> : <SampleJ9Verify />;
}

export function SampleJ9Verify() {
  const nav = useNav();
  const p = useParams();
  const { set } = useV2();

  const gate = (p.opened ?? 'Home card') === 'Confirm interview';
  const result: Result = RESULTS.find((r) => r === p.result) ?? 'Verified';

  const [step, setStep] = useState(() => startStep(p.step, gate));
  const [now, setNow] = useState('No');
  const [stay, setStay] = useState('No');
  const [confirmed, setConfirmed] = useState(false);
  const [retaken, setRetaken] = useState(false);
  const [t1, setT1] = useState(false);
  const [t2, setT2] = useState(false);
  const [join, setJoin] = useState<string>(JOIN[0]);
  const [joinOpen, setJoinOpen] = useState(false);
  const [lastPlace, setLastPlace] = useState('Hotel, Jayanagar');
  const [lastRole, setLastRole] = useState('Cook');

  // After "Yes, this is me", or a selfie taken again, the sample result is Verified.
  const res: Result = confirmed || retaken ? 'Verified' : result;
  const okEnd = res === 'Verified' || res === 'Team lead check';
  const wait = res === 'Team lead check';

  const verifiedShown = step === 3 && res === 'Verified';
  useEffect(() => {
    if (verifiedShown) set({ jsVerified: true });
  }, [verifiedShown, set]);

  const titles = [gate ? '2 quick steps first' : 'Complete your profile', 'Live selfie', 'Check your ID', 'Result', 'More about your work'];
  const kicker = step === 3 && gate ? 'Almost there' : KICKERS[step];
  const cta = ['Start with my selfie', 'Take my selfie', 'Scan my Aadhaar', res === 'Confirm ID details' ? 'Yes, this is me' : 'Take it again', 'Save'][step];

  const next = () => {
    if (step === 3 && res === 'Selfie not clear') {
      setRetaken(true);
      setStep(1);
    } else if (step === 3 && res === 'Confirm ID details') {
      setConfirmed(true);
    } else {
      setStep(Math.min(4, step + 1));
    }
  };
  const back = () => {
    const first = gate ? 0 : 1;
    if (step > first) setStep(step - 1);
    else nav.back();
  };

  const showPrimary = step < 3 || (step === 3 && !okEnd);
  const showEnd = step === 3 && okEnd;
  const endCta = wait ? 'Back to Home' : gate ? 'Back to the job' : 'See jobs for me';
  const endTo = wait ? 'J2Home' : gate ? 'J4Job' : 'J3Jobs';

  const footer = (
    <>
      {showPrimary ? <Btn label={cta} onPress={next} testID="j9-next" /> : null}
      {showEnd ? <Btn label={endCta} onPress={() => nav.open(endTo)} testID="j9-end" /> : null}
      {showEnd && res === 'Verified' ? <Btn label="Add more about my work (optional)" variant="line" onPress={() => setStep(4)} testID="j9-more" /> : null}
      {step === 4 ? <Btn label="Save and go to Home" onPress={() => nav.open('J2Home')} testID="j9-save" /> : null}
      {step === 0 ? <Btn label="Do it later" variant="line" onPress={() => nav.open('J2Home')} testID="j9-later" /> : null}
    </>
  );

  return (
    <Screen
      testID="j9-verify"
      header={
        <Header
          back
          onBack={back}
          kicker={kicker}
          title={titles[step]}
          progress={PROGRESS[step]}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.open('X2Help')}>
              Need help?
            </Txt>
          }
        />
      }
      footer={footer}
    >
      {step === 0 ? (
        <>
          <Card variant="focus" gap={10}>
            <Pill tone="orange">{gate ? 'Before you say Interested' : 'So businesses can choose you'}</Pill>
            <Txt v="h2">{gate ? 'We must check you are real before you meet a business. Your 30 days start only when your ID check and your payment are both done.' : 'Take a selfie and check your ID.'}</Txt>
            <Txt v="small" muted>{gate ? 'It takes 2 minutes. After it, you come straight back to the same job.' : 'It takes 2 minutes. You can do both now, or one today and one tomorrow.'}</Txt>
          </Card>
          <List>
            <Li
              left={
                <Tile small tone="blue">
                  <Icon d={ic.user} size={20} color={tileFg('blue')} sw={2} />
                </Tile>
              }
            >
              <Txt v="small" w={700}>1. Take a selfie</Txt>
              <Txt v="tiny" muted>
                <B>Why:</B> the business sees your face before they choose you. People with a photo get chosen more often.
              </Txt>
            </Li>
            <Li
              last
              left={
                <Tile small tone="blue">
                  <Icon d={ID_CARD_ICON} size={20} color={tileFg('blue')} sw={2} />
                </Tile>
              }
            >
              <Txt v="small" w={700}>2. Show your ID</Txt>
              <Txt v="tiny" muted>
                <B>Why:</B> it proves you are a real person and 18 or older. Businesses trust verified people.
              </Txt>
            </Li>
          </List>
          <Note tone="ok">
            <Row gap={10}>
              <Icon d={ic.check} size={20} color={NOTE_FG.ok} sw={2.6} />
              <Txt v="note" color={NOTE_FG.ok} style={{ flex: 1 }}>
                After this you get the green <B>Verified</B> badge.
              </Txt>
            </Row>
          </Note>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <View style={styles.selfie} accessible accessibilityRole="image" accessibilityLabel="Camera view for your selfie. Move closer, keep still">
            <View style={styles.oval}>
              <Icon d={ic.user} size={130} color="rgba(255,255,255,0.35)" sw={1.1} />
            </View>
            <View style={[styles.onCamera, { top: 16 }]}>
              <Pill tone="white">Move closer · keep still</Pill>
            </View>
          </View>
          <Note tone="info" style={{ paddingVertical: 10, paddingHorizontal: 12 }}>
            <Txt v="note" color={NOTE_FG.info}>
              <B>Why a selfie?</B> The business sees your face before they choose you. It goes on your Laboura ID.
            </Txt>
          </Note>
          <Row wrap gap={8}>
            <Tag>Good light</Tag>
            <Tag>No cap</Tag>
            <Tag>No sunglasses</Tag>
            <Tag>Only you</Tag>
          </Row>
          <Tick on={t1} onPress={() => setT1(!t1)}>
            {"Show my photo, first name, work, experience, area and salary to verified businesses. My number and full name stay hidden. Laboura's team connects us."}
          </Tick>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <View style={styles.scan} accessible accessibilityRole="image" accessibilityLabel="Camera view. Point at the QR on your Aadhaar">
            <View style={styles.qrFrame}>
              <Icon d={QR_ICON} size={90} color={C.white} sw={1.5} />
            </View>
            <View style={[styles.onCamera, { bottom: 14 }]}>
              <Pill tone="white">Point at the QR on your Aadhaar</Pill>
            </View>
          </View>
          <List>
            <Li
              left={
                <Tile small tone="green">
                  <Icon d={ic.check} size={18} color={tileFg('green')} sw={2.4} />
                </Tile>
              }
            >
              <Txt v="small">
                <B>Why your ID?</B> It proves you are a real person and 18 or older. We match it with your selfie.
              </Txt>
            </Li>
            <Li
              last
              left={
                <Tile small tone="blue">
                  <Icon d={ic.lock} size={18} color={tileFg('blue')} sw={2} />
                </Tile>
              }
            >
              <Txt v="small">We keep only the last 4 digits of your Aadhaar number.</Txt>
            </Li>
          </List>
          <Tick on={t2} onPress={() => setT2(!t2)}>
            Check my ID to confirm my name, age and photo. Laboura keeps only the last 4 digits, never the full number or a copy of the card.
          </Tick>
          <Txt v="link" center onPress={() => nav.open('J9j_OtherID')} testID="j9-other-id">
            No Aadhaar, or QR not working? Use PAN, driving licence or voter ID
          </Txt>
        </>
      ) : null}

      {step === 3 && res === 'Verified' ? (
        <>
          <Col gap={4}>
            <Txt v="big" center>{"You're verified, Ravi"}</Txt>
            <Txt v="note" center>Businesses can now see your Laboura ID.</Txt>
          </Col>
          <IdCard
            kind="JOB SEEKER ID"
            verified
            name="Ravi Kumar"
            line1="Cook · 4 years"
            line2="JP Nagar, Bengaluru + 2 areas"
            chips={['Wants ₹16,000', 'Day · Full time']}
            foot={['ID LB-20481', 'Kannada, Hindi', 'Aadhaar ••4821']}
          />
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info}>
              <B>What next:</B> look at jobs for free. Pay the Placement service fee of ₹499 once, GST included. Then tap Interested on up to 3 jobs, and our team fixes each interview.
            </Txt>
          </Note>
        </>
      ) : null}

      {step === 3 && res === 'Confirm ID details' ? (
        <>
          <Txt v="big">Is this you?</Txt>
          <Card>
            <Txt v="small" muted>Your ID says</Txt>
            <Txt v="h2">Ravi Kumar S</Txt>
            <Txt v="small">Born 12 May 1998 · Male</Txt>
          </Card>
          <Note tone="info">{'You typed "Ravi Kumar". We will use the name on your ID, so businesses see the right one.'}</Note>
        </>
      ) : null}

      {step === 3 && res === 'Team lead check' ? (
        <>
          <BigIcon bg={C.blue100} d={ic.clock} color={C.blue} />
          <Col gap={8}>
            <Txt v="big" center>{"We're checking your ID"}</Txt>
            <Txt v="note" center>A Laboura team lead looks at your photo. Usually the same day. We will message you on WhatsApp.</Txt>
          </Col>
          <Note tone="info">You can keep looking at jobs while you wait.</Note>
        </>
      ) : null}

      {step === 3 && res === 'Selfie not clear' ? (
        <>
          <BigIcon bg="#FFF1D6" d={ic.warn} color="#B26B00" />
          <Col gap={8}>
            <Txt v="big" center>Your selfie is not clear</Txt>
            <Txt v="note" center>Please take it again in good light, with no cap or sunglasses.</Txt>
          </Col>
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Txt v="note">All optional. It helps businesses choose you.</Txt>
          <Col gap={8}>
            <Txt v="lbl">Are you working now?</Txt>
            <Seg options={YES_NO} value={now} onChange={setNow} />
          </Col>
          <Select label="When can you join?" options={JOIN} value={join} onChange={setJoin} open={joinOpen} onToggle={() => setJoinOpen((cur) => !cur)} />
          <Input label="Last place you worked" value={lastPlace} onChangeText={setLastPlace} testID="j9-last-place" />
          <Input label="Your role there" value={lastRole} onChangeText={setLastRole} testID="j9-last-role" />
          <Col gap={8}>
            <Txt v="lbl">Do you need a place to stay?</Txt>
            <Seg options={YES_NO} value={stay} onChange={setStay} />
          </Col>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  selfie: { height: 290, borderRadius: 26, backgroundColor: CAMERA, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  oval: { width: 170, height: 225, borderRadius: 85, borderWidth: 3, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  scan: { height: 230, borderRadius: 26, backgroundColor: CAMERA, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  qrFrame: { width: 170, height: 170, borderWidth: 3, borderStyle: 'dashed', borderColor: C.cyan, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  onCamera: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', justifyContent: 'center' },
});
