import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts } from '@/theme';
import { isV2Connected } from '../connected';
import LiveS2Login from '../live/LiveS2Login';
import { useNav, useParams, type V2Route } from '../nav';
import { CODE_LENGTH, mayShowCallRecord, signInRules } from '../signIn';
import { useV2 } from '../store';
import { Btn, C, Card, Col, Grid, Header, Icon, Input, Row, Screen, Tile, Toggle, Txt, ic, soon, tileFg } from '../ui';

type Role = 'job' | 'biz' | 'ref';

interface RoleCardData {
  key: Role;
  t: string;
  s: string;
  tag: string;
  bg: string;
  ink: string;
  icon: string;
}

const ROLE_CARDS: readonly RoleCardData[] = [
  {
    key: 'job',
    t: 'I want a job',
    s: 'Find work near you: cook, driver, helper and more',
    tag: 'Free to join',
    bg: C.blue,
    ink: C.blue,
    icon: 'M4 7h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18',
  },
  {
    key: 'biz',
    t: 'I need staff',
    s: 'Meet people who suit your shop, hotel or office',
    tag: 'Verified people',
    bg: '#E85D00',
    ink: '#C24E00',
    icon: 'M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5',
  },
  {
    key: 'ref',
    t: 'I want to refer people',
    s: 'Help someone you know find work, and earn',
    tag: 'Earn ₹150 each',
    bg: '#0E7A55',
    ink: '#0E7A55',
    icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 4-6 7-6M17 11v6M14 14h6',
  },
];

const TARGET: Record<Role, V2Route> = { job: 'J1Register', biz: 'B1Register', ref: 'R1Register' };

/** Where a person who logs in lands. */
const HOME: Record<Role, V2Route> = { job: 'J2Home', biz: 'B2Home', ref: 'R2Home' };

/**
 * Sample only: the made-up number of a person (or a business) the team already registered on a call. Their
 * details show only when the sign-in rules allow it (signIn.ts): never on the typed number alone.
 */
export const REGISTERED_SAMPLE = '9000000001';

/** The ten digits of a number as typed ("83284 44057", "+91 83284 44057"), or '' when it is not a full mobile number. */
export function tenDigits(typed: string): string {
  const digits = typed.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? ten : '';
}

const TITLES = ['How can we help you?', 'Your mobile number', 'Create a PIN'] as const;

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

const FINGERPRINT = 'M7 11a5 5 0 0 1 10 0v2M12 11v5M9.5 13.5c0 3 .7 5.2 2 6.5M14.5 14c0 2.5-.4 4.3-1.2 5.6M4.5 9a8 8 0 0 1 15 0';
const WHATSAPP = 'M4 20l1.3-3.8A8 8 0 1 1 8 19z';
const BACKSPACE = 'M9 5h11v14H9l-6-7zM13 9.5l5 5M18 9.5l-5 5';

/** `.rolecard`: one big coloured choice of "How can we help you?". */
function RoleCard({ card, onPress }: { card: RoleCardData; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${card.t}. ${card.s}. ${card.tag}`}
      testID={`s2-role-${card.key}`}
      style={({ pressed }) => [styles.role, { backgroundColor: card.bg, shadowColor: card.bg, opacity: pressed ? 0.9 : 1 }]}
    >
      <View style={styles.bubbleA} />
      <View style={styles.bubbleB} />
      <View style={styles.roleIcon}>
        <Icon d={card.icon} size={36} color={card.ink} sw={2} />
      </View>
      <Col grow gap={4}>
        <Text style={styles.roleT}>{card.t}</Text>
        <Text style={styles.roleS}>{card.s}</Text>
        <View style={styles.roleTag}>
          <Text style={styles.roleTagT}>{card.tag}</Text>
        </View>
      </Col>
      <View style={styles.roleGo}>
        <Icon d={ic.chev} size={20} color={card.ink} sw={2.8} />
      </View>
    </Pressable>
  );
}

/** Sign-up start (what are you looking for, mobile number, create a PIN) and the next-time log-in with PIN. */
function SampleS2Login() {
  const nav = useNav();
  const p = useParams();
  const { s: saved, set } = useV2();
  const startStep = Number(p.step ?? 0);
  const [step, setStep] = useState(startStep === 1 || startStep === 2 ? startStep : 0);
  const [role, setRole] = useState<Role>('job');
  const [pin, setPin] = useState('');
  const [bio, setBio] = useState(true);
  const returning = (p.mode ?? 'New user') === 'Returning user';
  // Logging in asks the number first (the field starts empty), then the PIN: the phone may be shared or new.
  const [phone, setPhone] = useState(returning ? '' : '83284 44057');
  const [asked, setAsked] = useState(false);
  // The SMS code step: shown between the number and the PIN only when the rules ask for a code (not today).
  const [code, setCode] = useState('');
  const [codePassed, setCodePassed] = useState(false);
  const [codeStep, setCodeStep] = useState(false);
  const withCode = signInRules.numberProof === 'otp';
  const total = withCode ? 4 : 3;
  const s = returning ? (asked ? 2 : 1) : step;
  const ten = tenDigits(phone);
  const codeReady = code.length === CODE_LENGTH && /^\d+$/.test(code);
  const pinReady = pin.length === 4;

  const pick = (next: Role) => {
    setRole(next);
    set({ role: next });
    setStep(1);
  };
  const toPin = () => {
    if (returning) setAsked(true);
    else setStep(2);
  };
  const next = () => {
    // After the number: the code step when the rules ask for one and it is not passed yet, else the PIN.
    if (s === 1 && withCode && !codePassed) setCodeStep(true);
    else if (s === 1) toPin();
    else setStep(Math.min(2, s + 1));
  };
  const passCode = () => {
    setCodePassed(true);
    setCodeStep(false);
    toPin();
  };
  /** A changed number has to be proven again. */
  const typePhone = (text: string) => {
    setPhone(text);
    setCode('');
    setCodePassed(false);
  };
  const back = () => {
    if (codeStep) {
      setCodeStep(false);
      setCode('');
    } else if (returning && asked) {
      setAsked(false);
      setPin('');
    } else if (returning || s === 0) nav.back();
    else setStep(s - 1);
  };
  /** After the PIN: someone the team registered on a call sees those details first; everyone else fills the form. */
  const afterPin = () => {
    // In the sample nobody is "confirmed by the team" yet: that word will come from the server.
    const showRecord = ten === REGISTERED_SAMPLE && role !== 'ref' && mayShowCallRecord(signInRules, { codePassed, staffConfirmed: false });
    if (showRecord) nav.go('J0Details', role === 'biz' ? { who: 'Business' } : undefined);
    else nav.go(TARGET[role]);
  };
  // Where the person is, counted from 1: with a code step the PIN is the fourth.
  const place = codeStep ? 3 : s === 2 && withCode ? 4 : s + 1;
  const tap = (key: string) => {
    if (key === 'del') setPin(pin.slice(0, -1));
    else if (key && pin.length < 4) setPin(pin + key);
  };

  return (
    <Screen
      testID="s2-login"
      header={
        <Header back onBack={back} kicker={returning ? (asked ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : 'Log in') : `Step ${place} of ${total}`} title={codeStep ? 'Type the code' : returning ? (asked ? 'Welcome back' : 'Your mobile number') : (TITLES[s] ?? TITLES[0])}>
          {returning ? null : (
            <Row gap={6} style={styles.dots}>
              {[0, 1, 2, 3].slice(0, total).map((i) => (
                <View key={i} style={[styles.dot, i < place ? { backgroundColor: C.white } : null]} />
              ))}
            </Row>
          )}
        </Header>
      }
    >
      {s === 0 && !codeStep ? (
        <>
          <Txt muted>Tap one. You can add another later from Me.</Txt>
          {ROLE_CARDS.map((card) => (
            <RoleCard key={card.key} card={card} onPress={() => pick(card.key)} />
          ))}
          <Txt v="link" center onPress={() => nav.open('S2e_Return')} testID="s2-have-account" style={styles.link}>
            I already have an account · Log in
          </Txt>
        </>
      ) : null}

      {codeStep ? (
        <>
          <Txt v="big">{`We sent a ${CODE_LENGTH}-digit code by SMS`}</Txt>
          <Txt v="note">{`To +91 ${ten.slice(0, 5)} ${ten.slice(5)}. It shows that this number is yours.`}</Txt>
          <Input label="Code" value={code} onChangeText={setCode} placeholder={`${CODE_LENGTH} digits`} keyboardType="number-pad" maxLength={CODE_LENGTH} testID="s2-code" />
          <Btn label="Continue" onPress={passCode} disabled={!codeReady} testID="s2-code-next" />
          <Txt v="link" center onPress={soon} testID="s2-code-again" style={styles.link}>
            Send the code again
          </Txt>
        </>
      ) : null}

      {s === 1 && !codeStep ? (
        <>
          <Txt v="big">{returning ? 'Type the number you signed up with' : 'Which number do you use for WhatsApp?'}</Txt>
          <Input label="Mobile number" prefix="+91" value={phone} onChangeText={typePhone} placeholder="10-digit number" keyboardType="number-pad" maxLength={16} testID="s2-phone" />
          {returning ? null : <Row align="flex-start">
            <Tile small tone="green">
              <Icon d={WHATSAPP} size={18} color={tileFg('green')} sw={2} />
            </Tile>
            <Txt v="note" style={styles.grow}>
              {'We send interview times, replies and receipts on WhatsApp. We save your answers so you can finish later, and may call or WhatsApp you to help. '}
              <Txt v="link" onPress={() => nav.open('X4Privacy')} testID="s2-privacy">
                Read the privacy policy
              </Txt>
              .
            </Txt>
          </Row>}
          <Btn label="Continue" onPress={next} disabled={!ten} testID="s2-next" />
          {returning ? (
            <Txt v="link" center onPress={() => nav.go('S2Login')} testID="s2-new-here" style={styles.link}>
              New to Laboura? Join free
            </Txt>
          ) : null}
        </>
      ) : null}

      {s === 2 && !codeStep ? (
        <>
          <Col gap={4}>
            <Txt v="h2" center>
              {returning ? 'Enter your PIN' : 'Choose your 4-digit PIN'}
            </Txt>
            <Txt v="small" muted center>
              {returning ? 'Or use your fingerprint' : 'It keeps your account safe. Do not tell it to anyone, not even us.'}
            </Txt>
          </Col>
          <Row gap={12} style={styles.pins}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[styles.pin, i === pin.length ? { borderColor: C.blue } : null]}>
                <Text style={styles.pinCh}>{i < pin.length ? '•' : ''}</Text>
              </View>
            ))}
          </Row>
          <Grid cols={3} gap={10}>
            {KEYS.map((key) =>
              key === '' ? (
                <View key="blank" style={styles.keyBlank} />
              ) : (
                <Pressable
                  key={key}
                  onPress={() => tap(key)}
                  accessibilityRole="button"
                  accessibilityLabel={key === 'del' ? 'Delete' : key}
                  testID={`s2-key-${key}`}
                  style={({ pressed }) => [styles.key, pressed ? { backgroundColor: C.blue100 } : null]}
                >
                  {key === 'del' ? <Icon d={BACKSPACE} size={24} color={C.navy} sw={2} /> : <Text style={styles.keyT}>{key}</Text>}
                </Pressable>
              ),
            )}
          </Grid>
          {returning ? (
            <>
              <Btn label="Log in" onPress={() => nav.go(HOME[saved.role])} disabled={!pinReady} testID="s2-log-in" />
              <Btn label="Use fingerprint" variant="line" d={FINGERPRINT} onPress={soon} testID="s2-fingerprint" />
              <Txt v="link" center onPress={() => nav.open('X2Help')} testID="s2-forgot" style={styles.link}>
                Forgot PIN? Get help
              </Txt>
              <Txt v="tiny" muted center>
                5 wrong PINs lock the app for 30 minutes.
              </Txt>
            </>
          ) : (
            <>
              <Card row>
                <Tile small tone="blue">
                  <Icon d={FINGERPRINT} size={20} color={tileFg('blue')} sw={1.8} />
                </Tile>
                <Col grow>
                  <Txt v="small" w={700}>
                    Open with fingerprint or face
                  </Txt>
                  <Txt v="tiny" muted>
                    Faster next time. Optional.
                  </Txt>
                </Col>
                <Toggle on={bio} onChange={setBio} label="Fingerprint login" />
              </Card>
              <Btn label="Continue" onPress={afterPin} disabled={!pinReady} testID="s2-pin-continue" />
            </>
          )}
        </>
      ) : null}
    </Screen>
  );
}

/** The sample screen (made-up data, no server), or the connected one in the connected build. No hooks here. */
export default function S2Login() {
  return isV2Connected() ? <LiveS2Login /> : <SampleS2Login />;
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  link: { paddingVertical: 10 },
  dots: { marginTop: 16 },
  dot: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },

  role: {
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 152,
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderRadius: 24,
    shadowOpacity: 0.35,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
  },
  bubbleA: { position: 'absolute', right: -34, top: -34, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.14)' },
  bubbleB: { position: 'absolute', right: 36, bottom: -50, width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(255,255,255,0.10)' },
  roleIcon: { width: 68, height: 68, borderRadius: 22, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  roleT: { fontFamily: fonts.display800, fontSize: 22, lineHeight: 27, color: C.white },
  roleS: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: C.white, opacity: 0.95 },
  roleTag: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: 999, paddingVertical: 4, paddingHorizontal: 12 },
  roleTagT: { fontFamily: fonts.body700, fontSize: 13, color: C.white },
  roleGo: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },

  pins: { justifyContent: 'center' },
  pin: { width: 58, height: 62, borderRadius: 14, backgroundColor: C.white, borderWidth: 2, borderColor: C.inputLine, alignItems: 'center', justifyContent: 'center' },
  pinCh: { fontFamily: fonts.display700, fontSize: 30, lineHeight: 36, color: C.navy },
  key: {
    height: 56,
    borderRadius: 14,
    backgroundColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: C.navy,
    shadowOpacity: 0.1,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  keyBlank: { height: 56 },
  keyT: { fontFamily: fonts.display600, fontSize: 22, color: C.navy },
});
