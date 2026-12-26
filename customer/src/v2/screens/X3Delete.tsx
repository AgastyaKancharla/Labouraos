import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveX3Delete from '../live/LiveX3Delete';
import { useNav, useParams, type V2Route } from '../nav';
import { BigIcon, Btn, C, Card, Chip, Col, Header, Icon, Input, Li, List, Note, Screen, Tile, Txt, ic, soon } from '../ui';

type Who = 'Job seeker' | 'Business' | 'Referral partner';

const OK_LINE: Record<Who, string> = {
  'Job seeker': 'I understand my Placement service ends now, and I give up any refund I have not asked for.',
  Business: 'I understand my vacancies close now, and I give up any refund I have not asked for.',
  'Referral partner': 'I understand I give up any money that is still waiting for me.',
};

const WARN_LINE: Record<Who, string> = {
  'Job seeker': 'Your Placement service is active (24 days left). Deleting ends it. If a refund is due, ask for it first. We cannot pay a deleted account.',
  Business: 'You have 2 open vacancies and 1 person in talks. They are closed. If a refund is due, ask for it first. We cannot pay a deleted account.',
  'Referral partner': 'You have ₹150 waiting. Get paid first, we cannot pay a deleted account.',
};

/** "Keep my account" goes back to the Me screen of that kind of user. */
const ME_SCREEN: Record<Who, V2Route> = { 'Job seeker': 'J8Me', Business: 'B7Account', 'Referral partner': 'R6Me' };

const REASONS = ['I got a job somewhere else', 'I did not find what I wanted', 'Too many calls or messages', 'I am worried about my details', 'Other'] as const;

/** Delete my account: the sample page, or in the connected build the real request to Laboura's server. */
export default function X3Delete() {
  return isV2Connected() ? <LiveX3Delete /> : <SampleX3Delete />;
}

/** Design artboard X3Delete: delete my account in three steps (what happens, confirm with the refund tick, done). */
function SampleX3Delete() {
  const nav = useNav();
  const p = useParams();
  const who: Who = p.who === 'Business' || p.who === 'Referral partner' ? p.who : 'Job seeker';
  const [step, setStep] = useState(0);
  const [why, setWhy] = useState('');
  const [ok, setOk] = useState(false);
  const [pin, setPin] = useState('');

  const next = () => setStep((s) => Math.min(2, s + 1));
  const stepBack = () => setStep((s) => Math.max(0, s - 1));
  // On the first step there is no step to go back to, so the header's back button leaves the screen.
  const headerBack = () => {
    if (step > 0) stepBack();
    else nav.back();
  };

  const footer =
    step === 0 ? (
      <>
        <Btn label="Continue to delete" variant="danger" onPress={next} testID="x3-continue" />
        <Btn label="Keep my account" variant="line" to={ME_SCREEN[who]} testID="x3-keep" />
      </>
    ) : step === 1 ? (
      <>
        <Btn label="Delete my account for ever" variant="danger" onPress={next} disabled={!ok} testID="x3-delete" />
        <Btn label="Go back" variant="line" onPress={stepBack} testID="x3-go-back" />
      </>
    ) : (
      <Btn label="Close" to="S1Welcome" testID="x3-close" />
    );

  return (
    <Screen
      testID="x3-delete-screen"
      header={
        <Header
          back={step < 2}
          onBack={headerBack}
          kicker={who}
          title="Delete my account"
          right={
            <Txt v="small" w={600} color={C.white} onPress={() => nav.open('X2Help')} style={styles.help} testID="x3-help">
              Need help?
            </Txt>
          }
        />
      }
      footer={footer}
    >
      {step === 0 ? (
        <>
          <Card gap={8} style={styles.edge}>
            <Txt v="h2">This removes your Laboura account</Txt>
            <Txt v="small" muted>You can do this any time. Please read what happens first.</Txt>
          </Card>
          <List>
            <Li left={<Tile small tone="red">✕</Tile>} title="Deleted" sub="Your ID card, photo, work details, areas, saved jobs and ID check result. Businesses stop seeing you at once." />
            <Li left={<Tile small tone="blue">i</Tile>} title="Kept, because the law asks" sub="Payment and invoice records, for 8 years. Nothing else." />
            <Li left={<Tile small tone="orange">!</Tile>} title="Check before you delete" sub={WARN_LINE[who]} last />
          </List>
          <Card variant="dash" gap={8}>
            <Txt v="small" w={700}>Only want a break?</Txt>
            <Txt v="tiny" muted>Pause your profile. Nobody sees you, nothing is deleted, and you can come back any day.</Txt>
            <Btn label="Pause my profile instead" variant="line" size="sm" onPress={soon} testID="x3-pause" />
          </Card>
        </>
      ) : null}
      {step === 1 ? (
        <>
          <Txt v="lbl">
            Why are you leaving? <Txt v="lbl" muted w={400}>(optional)</Txt>
          </Txt>
          <Col gap={8}>
            {REASONS.map((n) => (
              <Chip key={n} label={n} on={why === n} onPress={() => setWhy(n)} block />
            ))}
          </Col>
          <Pressable onPress={() => setOk((old) => !old)} accessibilityRole="checkbox" accessibilityState={{ checked: ok }} style={styles.tickRow} testID="x3-tick">
            <View style={[styles.tick, ok ? styles.tickOn : null]}>{ok ? <Icon d={ic.check} size={16} color={C.white} sw={3.2} /> : null}</View>
            <Txt v="tiny" w={500} style={{ flex: 1 }}>{OK_LINE[who]}</Txt>
          </Pressable>
          <Input label="Enter your PIN to confirm" value={pin} onChangeText={setPin} placeholder="4-digit PIN" keyboardType="number-pad" secure maxLength={4} testID="x3-pin" />
          <Note tone="warn">This cannot be undone. Your account is closed now and your details are removed within 30 days.</Note>
        </>
      ) : null}
      {step === 2 ? (
        <>
          <BigIcon bg="#EEF1F6" d={ic.check} color="#55678C" />
          <Col gap={8}>
            <Txt v="big" center>Your account is deleted</Txt>
            <Txt v="note" center>We sent a confirmation on WhatsApp. You can register again any time with the same number.</Txt>
          </Col>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  help: { paddingVertical: 11, paddingHorizontal: 4 },
  edge: { borderLeftWidth: 6, borderLeftColor: C.red },
  tickRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#9FB0CC', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  tickOn: { borderColor: C.green, backgroundColor: C.green },
});
