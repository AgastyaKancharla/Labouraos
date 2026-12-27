import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import { numberReady, type AuthResult, type CustomerAccount, type FoundProfile, type OtpSent, type PinStartState, type ProfileKind, type ProfileSummary } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { signupIntent } from '@/auth/signupIntent';
import { useI18n } from '@/i18n';
import { isMobile } from '@/lib/validate';
import { useSignInMode } from '@/screens/shared/useSignInMode';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { fonts } from '@/theme';
import { Pic, type PicName } from '../pictures';
import { t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { useV2, type V2State } from '../store';
import { Avatar, Btn, C, Card, Col, Grid, Header, Icon, Input, Note, Row, SHADOW, SHORT_PHONE, Screen, Side, SideLink, Tick, TileIcon, Txt, ic } from '../ui';
import { WithTeamCard } from './accountParts';
import LiveDeletionWaiting from './LiveDeletionWaiting';
import { businessKindWords } from './interestParts';
import { HOME_SCREEN, REGISTER_SCREEN } from './liveScreens';
import { Text } from '../words';

/** Where the person is: what they want, their number, then what the server says to show for that number. */
type Step = 'kind' | 'number' | 'code' | 'found' | 'none' | PinStartState;

interface KindCard {
  /** The short name the remade screens use for this kind (the v2 store's `role`). */
  key: V2State['role'];
  kind: ProfileKind;
  t: string;
  s: string;
  tag?: string;
  bg: string;
  ink: string;
  pic: PicName;
}

/** The three choices of "How can we help you?". No amount and no "verified" on them: only what is true for everyone. */
const KIND_CARDS: readonly KindCard[] = [
  {
    key: 'job',
    kind: 'job_seeker',
    t: 'I want a job',
    s: 'Find work near you: cook, driver, helper and more',
    tag: 'Free to join',
    bg: C.blue,
    ink: C.blue,
    pic: 'work',
  },
  {
    key: 'biz',
    kind: 'business',
    t: 'I need staff',
    s: 'Meet people who suit your shop, hotel or office',
    tag: 'Free to join',
    bg: '#E85D00',
    ink: '#C24E00',
    pic: 'shop',
  },
  {
    key: 'ref',
    kind: 'referral_partner',
    t: 'I want to refer people',
    s: 'Help someone you know find work, and earn',
    bg: '#0E7A55',
    ink: '#0E7A55',
    pic: 'refer',
  },
];

const ROLE: Record<ProfileKind, V2State['role']> = { job_seeker: 'job', business: 'biz', referral_partner: 'ref' };

/** The button that starts a second profile on a number that has one of another kind. */
const NEW_KIND_WORDS: Record<ProfileKind, string> = { job_seeker: 'Sign up to find a job too', business: 'Sign up my business too', referral_partner: 'Sign up as a partner too' };

const TITLES: Record<Step, string> = {
  kind: 'How can we help you?',
  number: 'Your mobile number',
  code: 'Type the code',
  found: 'Welcome back',
  none: 'No account yet',
  create_pin: 'Create a PIN',
  enter_pin: 'Enter your PIN',
  locked: 'Sign-in is locked',
  needs_help: 'Call Laboura',
};

const KIND_NAMES: Record<ProfileKind, string> = { job_seeker: 'Job seeker', business: 'Business', referral_partner: 'Referral partner' };

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;
const BACKSPACE = 'M9 5h11v14H9l-6-7zM13 9.5l5 5M18 9.5l-5 5';

/** Free to leave empty (the terms call it optional; legal check, 26 Dec 2026). */
const CONSENT = 'Laboura may call or WhatsApp me to help me finish signing up. (If you want)';
const HAS_PIN = 'This number already has a PIN. Enter it to log in.';
/** Wrong codes in a row before the server takes no more for one code. */
const CODE_TRIES = 5;
/** A code works for 5 minutes (the same words stand on the page). */
const CODE_LIVES_MS = 5 * 60_000;
const RESEND_AFTER_MS = 30_000;
const CODE_OLD = 'This code is too old now. Ask for a new code.';
/** Being deleted, and this is not the phone it was used on (the server opens it only there). */
const BEING_DELETED = 'This account is being deleted, as you asked. To stop that, open the app on the phone you used before, or call us.';
const SERVER_AWAY = 'We cannot connect right now. Try again in a few minutes, or call us.';
/** The server answered that it is not working (or something in between did). */
const away = (err: unknown): boolean => isApiError(err) && err.status >= 500;
const CODE_WRONG = 'Wrong code. Look at the newest WhatsApp message from Laboura and type it again.';
const CODE_WRONG_END = 'Too many wrong codes. Ask for a new code.';
const CODE_NOT_SENT = 'We could not send the code on WhatsApp. Check that this number has WhatsApp and try again, or call Laboura.';
/** No time is known: none is claimed. */
const CODE_WAIT = 'Wait a little, or call Laboura.';
const CODE_TIP = 'No code? Check that this number has WhatsApp on this or another phone.';
/** The longest wait that the button counts down itself; a longer one is said in words. */
const COUNTED_SECONDS = 90;

/** "Too many codes", with the real wait the server gave. */
function limitText(seconds: number | undefined): string {
  if (typeof seconds !== 'number') return CODE_WAIT;
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes > 90) return t2('Too many codes. Try again in {n} hours, or call Laboura.', { n: Math.ceil(minutes / 60) });
  return t2(minutes === 1 ? 'Too many codes. Try again in 1 minute, or call Laboura.' : 'Too many codes. Try again in {n} minutes, or call Laboura.', { n: minutes });
}
const CODE_NONE = 'No code yet? Call us. We will check it is you and help you in.';
const FORGOT = 'Call or WhatsApp Laboura. We will check it is you and help you set a new PIN.';

/** The ten digits of a number as typed ("98765 43210", "+91 98765 43210"), or '' when it is not a full mobile number. */
function mobileOf(typed: string): string {
  const digits = typed.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return isMobile(ten) ? ten : '';
}

/** When a locked sign-in opens again, as a 12-hour India time; with the day when that is not today. */
function lockText(lockedUntil: string | null | undefined, now: number): string {
  const until = lockedUntil ? new Date(lockedUntil).getTime() : Number.NaN;
  if (Number.isNaN(until)) return t2('Too many wrong PINs. Try again later.');
  const day = formatDayIst(until);
  const when = day === formatDayIst(now) ? formatTimeIst(until) : t2('{time} on {day}', { time: formatTimeIst(until), day });
  return t2('Too many wrong PINs. Try again after {when}.', { when });
}

/** The profile to open after sign-in: the kind just asked for if the account has it, else the one opened last, else the first. */
function pickProfile(account: CustomerAccount, wanted: ProfileKind | null): ProfileSummary | null {
  const profiles = account.profiles;
  const asked = wanted ? profiles.find((profile) => profile.kind === wanted) : undefined;
  return asked ?? profiles.find((profile) => profile.id === account.lastProfileId) ?? profiles[0] ?? null;
}

function Loading() {
  return (
    <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={t2('Loading')} testID="s2-loading">
      <ActivityIndicator color={C.blue} />
      <Txt v="note">One moment</Txt>
    </View>
  );
}

/** `.rolecard`: the big coloured choices of "How can we help you?". */
function KindCards({ onPick, not = [] }: { onPick: (card: KindCard) => void; not?: readonly ProfileKind[] }) {
  return (
    <>
      {KIND_CARDS.filter((card) => !not.includes(card.kind)).map((card) => (
        <Pressable
          key={card.key}
          onPress={() => onPick(card)}
          accessibilityRole="button"
          accessibilityLabel={`${t2(card.t)}. ${t2(card.s)}`}
          testID={`s2-role-${card.key}`}
          style={({ pressed }) => [styles.role, { backgroundColor: card.bg, shadowColor: card.bg, opacity: pressed ? 0.9 : 1 }]}
        >
          <View style={styles.bubbleA} />
          <View style={styles.bubbleB} />
          <View style={styles.roleIcon}>
            <Pic name={card.pic} size={44} tile={false} />
          </View>
          <Col grow gap={4}>
            <Text style={styles.roleT}>{t2(card.t)}</Text>
            <Text style={styles.roleS}>{t2(card.s)}</Text>
            {card.tag ? (
              <View style={styles.roleTag}>
                <Text style={styles.roleTagT}>{t2(card.tag)}</Text>
              </View>
            ) : null}
          </Col>
          <View style={styles.roleGo}>
            <Icon d={ic.chev} size={20} color={card.ink} sw={2.8} />
          </View>
        </Pressable>
      ))}
    </>
  );
}

/** The number in use, large and with a mark: which number is logged in, or which one has no account. */
function NumberCard({ label, number, good, action, onAction, testID }: { label: string; number: string; good: boolean; action: string; onAction: () => void; testID: string }) {
  return (
    <Card variant="lift" row testID={testID}>
      <TileIcon pic={good ? 'done' : 'phone'} tone={good ? 'green' : 'orange'} />
      <Col grow gap={2}>
        <Txt v="small" muted>{label}</Txt>
        <Text style={styles.number}>{number}</Text>
        <Txt v="link" onPress={onAction} testID={`${testID}-change`} style={styles.numberLink}>
          {action}
        </Txt>
      </Col>
    </Card>
  );
}

/** A profile this number already has, as a card to tap. Shown only after the code was right. */
function FoundCard({ item, number, onPress, testID }: { item: FoundProfile; number: string; onPress: () => void; testID: string }) {
  const work = item.kind === 'business' ? businessKindWords(item.work) : item.work ? t2(item.work) : '';
  const facts = [work, item.area].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${item.name}. ${t2(KIND_NAMES[item.kind])}`} testID={testID} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      <Card variant="focus" row>
        {item.kind === 'business' ? (
          <TileIcon pic="shop" tone="orange" />
        ) : (
          <Avatar w={68} h={76} radius={16} uri={item.photoUrl} />
        )}
        <Col grow gap={3}>
          <Txt v="h2">{item.name}</Txt>
          <Txt v="small" w={700}>{KIND_NAMES[item.kind]}</Txt>
          {facts ? <Txt v="small" muted>{facts}</Txt> : null}
          <Txt v="small" muted>{number}</Txt>
        </Col>
        <Icon d={ic.chev} size={22} color={C.blue} sw={2.8} />
      </Card>
    </Pressable>
  );
}

/** The four PIN boxes and the number keys. The digits never show. */
function PinPad({ pin, onChange }: { pin: string; onChange: (next: string) => void }) {
  const short = useWindowDimensions().height < SHORT_PHONE;
  const tap = (key: string) => {
    if (key === 'del') onChange(pin.slice(0, -1));
    else if (key && pin.length < 4) onChange(pin + key);
  };
  return (
    <>
      <Row gap={12} style={styles.pins}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.pin, i <= pin.length ? styles.pinOn : null]}>
            {i < pin.length ? <View style={styles.pinDot} /> : null}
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
              accessibilityLabel={key === 'del' ? t2('Delete') : key}
              testID={`s2-key-${key}`}
              style={({ pressed }) => [styles.key, short ? styles.keyShort : null, pressed ? { backgroundColor: C.tint } : null]}
            >
              {key === 'del' ? <Icon d={BACKSPACE} size={24} color={C.navy} sw={2} /> : <Text style={styles.keyT}>{key}</Text>}
            </Pressable>
          ),
        )}
      </Grid>
    </>
  );
}

/** Laboura's own number from the server, as a button that opens the dialler. Nothing when the server has none. */
function CallLaboura({ phone }: { phone: string | null }) {
  if (!phone) return null;
  return <Btn label={t2('Call {phone}', { phone })} variant="line" d={ic.phone} onPress={() => openUrl(callUrl(phone))} testID="s2-call" />;
}

/**
 * The connected sign-in: the mobile number and a 4-digit PIN, as Laboura's server runs it today
 * (`signInMode: "pin"`, docs/customer-app-api.md 3.1b). It follows the old app's PinSignInForm call for call.
 *
 * - A new person picks what they are looking for, types the number, and `POST /auth/pin/start` says what comes next:
 *   make a PIN (typed twice), type the PIN, locked until a time, or call Laboura.
 * - A PIN does not prove the number, so nothing here says it is checked, and no name shows before the PIN is accepted.
 * - After sign-in: an account with a profile opens that profile's home; one with none starts that sign-up
 *   (`POST /me/signups`, which tells the team a sign-up began) and opens its form. When the number has a profile of
 *   another kind than the one just asked for, the person chooses: open it, or sign up for the new kind too.
 * - When the server says so (`codeNeeded`, contract 3.1c), a WhatsApp code comes once before the PIN is made, and "Forgot PIN"
 *   works by a code. A server that sends no codes never shows that step.
 * - After a right code the server says which profiles the number has: the person sees their own and taps it, or reads that
 *   there is no account and chooses what to do, before the PIN (owner, 26 Dec 2026). A server that does not say: the PIN page.
 * - No fingerprint: it does not exist today.
 */
export default function LiveS2Login() {
  const nav = useNav();
  const p = useParams();
  const { t } = useI18n();
  const api = useCustomerApi();
  const { set } = useV2();
  const { status, account, accountError, completeSignIn, refreshAccount, setActiveProfileId, signOut } = useAuth();
  const mode = useSignInMode();
  const support = useSupport();
  // The same question as useSignInMode asks (one request): here to tell "no answer" from "codes".
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const returning = p.mode === 'Returning user';
  /** From Me or Account, "Add another profile": the kinds this person does not have yet. */
  const adding = p.add === '1';

  const [step, setStep] = useState<Step>(returning ? 'number' : 'kind');
  const [kind, setKind] = useState<ProfileKind | null>(null);
  const [typed, setTyped] = useState('');
  /** The ten digits the server was asked about. */
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  /** Making a PIN: the first entry, once typed; the second is `pin`. */
  const [first, setFirst] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [lock, setLock] = useState('');
  /** The WhatsApp code asked for last (null: none is waiting), what is typed, and how many were wrong. */
  const [sent, setSent] = useState<OtpSent | null>(null);
  const [code, setCode] = useState('');
  const [wrongCodes, setWrongCodes] = useState(0);
  const triedCode = useRef('');
  /** The code was right: the PIN is made with this request. */
  const [proof, setProof] = useState<string | null>(null);
  /** The profiles the checked number has. */
  const [found, setFound] = useState<FoundProfile[]>([]);
  /** They saw their profiles and chose to sign up for another kind: no second question after the PIN. */
  const [alsoNew, setAlsoNew] = useState(false);
  /** The person has a PIN and is making a new one by code ("Forgot PIN"). */
  const [resetting, setResetting] = useState(false);
  const [canReset, setCanReset] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  /** When "Send the code again" opens. */
  const [againAt, setAgainAt] = useState(0);
  const [busy, setBusy] = useState(false);
  /** Signed in and on the way to the next screen. */
  const [going, setGoing] = useState(false);
  /** The server said the team already registered this number: told here, before any form. */
  const [withTeam, setWithTeam] = useState(false);
  const [help, setHelp] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [callUs, setCallUs] = useState(false);

  useEffect(() => {
    if (step !== 'code') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step, sent, againAt]);
  const waitSeconds = Math.max(0, Math.ceil((againAt - now) / 1000));

  /** Signed in with a number that may use the app (a PIN is set). */
  const mine = status === 'signed_in' && account && numberReady(account) ? account : null;

  const clearPin = () => {
    setPin('');
    setFirst(null);
  };

  const openHome = (profile: ProfileSummary) => {
    signupIntent.clear();
    setActiveProfileId(profile.id);
    set({ role: ROLE[profile.kind] });
    nav.replace(HOME_SCREEN[profile.kind]);
  };

  /** No profile yet: tell the server this sign-up has started, then open its form. */
  const begin = async (wanted: ProfileKind) => {
    setGoing(true);
    setError(null);
    try {
      const { existingProfileId, withTeam: known } = await api.startSignup(wanted);
      if (existingProfileId) {
        // The account already has this kind of profile: open it, not a second form.
        const fresh = await refreshAccount();
        const profile = fresh?.profiles.find((item) => item.id === existingProfileId);
        if (profile) {
          openHome(profile);
          return;
        }
        signupIntent.clear();
        setActiveProfileId(existingProfileId);
        nav.replace(HOME_SCREEN[wanted]);
        return;
      }
      if (known) {
        setGoing(false);
        setWithTeam(true);
        return;
      }
      nav.replace(REGISTER_SCREEN[wanted]);
    } catch (err) {
      // A server without this route yet: the form still works. Anything else: stay and say so.
      if (isApiError(err) && (err.status === 404 || err.status === 501)) {
        nav.replace(REGISTER_SCREEN[wanted]);
        return;
      }
      setGoing(false);
      setError(errorText(t, err));
    }
  };

  const afterSignIn = async (result: AuthResult) => {
    setGoing(true);
    await completeSignIn(result);
    // Waiting to be deleted: no home is opened and no sign-up starts; the waiting page shows.
    if (result.account.status === 'deletion_requested') {
      signupIntent.clear();
      setGoing(false);
      return;
    }
    const profiles = result.account.profiles;
    const profile = pickProfile(result.account, kind);
    // They asked for a kind this number does not have, and it has another: they choose, nothing is opened by itself.
    if (kind && profiles.length > 0 && !profiles.some((item) => item.kind === kind)) {
      if (alsoNew) await begin(kind);
      else setGoing(false);
    }
    else if (profile) openHome(profile);
    else if (kind) await begin(kind);
    // Logged in with no profile and nothing picked yet: "How can we help you?" shows.
    else setGoing(false);
  };

  /** Asks for a code on WhatsApp and shows the box for it. A refusal shows on that same screen, with the way on. */
  const askCode = async (ten: string, again = false) => {
    setStep('code');
    setError(null);
    setInfo(null);
    setCode('');
    triedCode.current = '';
    setProof(null);
    // The server sends one request again up to 3 times; after that, or after too many wrong codes, it is a new one.
    const same = again && sent && sent.resendsLeft !== 0 && wrongCodes < CODE_TRIES ? sent.requestId : undefined;
    if (!again) setSent(null);
    const answer = await (same ? api.sendPinCode(ten, same) : api.sendPinCode(ten));
    setSent(answer);
    // By this phone's own clock: a clock that is minutes off must not make the wait longer than the server's 30 seconds.
    setAgainAt(Date.now() + RESEND_AFTER_MS);
    setSentAt(Date.now());
    setWrongCodes(0);
    setNow(Date.now());
  };

  /** A refused call, in plain words. The server's own sentence is never shown. */
  const fail = (err: unknown) => {
    setGoing(false);
    clearPin();
    if (isApiError(err)) {
      const code = err.code;
      // The server says the same thing of a wrong code and of the right one typed too late, so this phone keeps the time.
      const tooLate = code === 'OTP_INVALID' && sentAt !== null && Date.now() - sentAt >= CODE_LIVES_MS;
      if (code === 'OTP_INVALID' && !tooLate) {
        const wrong = wrongCodes + 1;
        setWrongCodes(wrong);
        setCode('');
        setError(wrong >= CODE_TRIES ? CODE_WRONG_END : CODE_WRONG);
        return;
      }
      if (code === 'OTP_EXPIRED' || tooLate) {
        // Also when the PIN took longer than the code lives: back to the code, which must be asked for again.
        setSent(null);
        setProof(null);
        setCode('');
        setStep('code');
        setError(CODE_OLD);
        return;
      }
      if (code === 'CODE_NOT_DELIVERED') {
        setError(CODE_NOT_SENT);
        return;
      }
      if (code === 'HUMAN_CHECK_REQUIRED' || code === 'OTP_PAUSED' || code === 'OTP_LIMIT') {
        const seconds = err.field<number>('retryAfterSeconds');
        setError(code === 'OTP_LIMIT' ? limitText(seconds) : CODE_WAIT);
        // "Send the code again" counts down in place of failing once more.
        const wait = typeof seconds === 'number' && seconds <= COUNTED_SECONDS ? seconds * 1000 : sent ? RESEND_AFTER_MS : 0;
        setNow(Date.now());
        setAgainAt(Date.now() + wait);
        return;
      }
      if (code === 'PIN_CODE_NEEDED') {
        setSent(null);
        setStep('code');
        setError('Confirm this number with a WhatsApp code first.');
        return;
      }
      if (code === 'PIN_INVALID') {
        const left = err.field<number>('attemptsLeft');
        setError(typeof left === 'number' && left > 0 ? t2(left === 1 ? 'Wrong PIN. 1 try left.' : 'Wrong PIN. {n} tries left.', { n: left }) : 'Wrong number or PIN.');
        return;
      }
      if (code === 'PIN_LOCKED') {
        setLock(lockText(err.field<string>('lockedUntil'), Date.now()));
        setStep('locked');
        return;
      }
      if (code === 'PIN_ALREADY_SET') {
        setInfo(HAS_PIN);
        setStep('enter_pin');
        return;
      }
      if (code === 'PIN_NEEDS_HELP') {
        setInfo(null);
        setStep('needs_help');
        return;
      }
      const field = err.field<string>('field');
      if (err.status === 400 && field === 'pin') {
        setError('This PIN is too easy to guess. Choose another.');
        return;
      }
      if (err.status === 400 && field === 'pinAgain') {
        setError('The two PINs are not the same. Type them again.');
        return;
      }
    }
    const deleting = isApiError(err) && err.code === 'DELETION_PENDING';
    setError(away(err) ? SERVER_AWAY : deleting ? BEING_DELETED : errorText(t, err));
    setCallUs(away(err) || deleting || (isApiError(err) && err.isNetworkError));
  };

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    const ten = mobileOf(typed);
    if (!ten) {
      setError('Enter a 10-digit mobile number.');
      return;
    }
    void run(async () => {
      const answer = await api.pinStart(ten);
      setPhone(ten);
      clearPin();
      setHelp(false);
      setResetting(false);
      setProof(null);
      setCanReset(answer.resetByCode === true);
      if (answer.state === 'create_pin' && answer.codeNeeded) {
        await askCode(ten);
        return;
      }
      setLock(answer.state === 'locked' ? lockText(answer.lockedUntil, Date.now()) : '');
      setInfo(
        answer.state === 'enter_pin' && !returning
          ? HAS_PIN
          : answer.state === 'create_pin' && returning
            ? 'You can create a PIN for this number now. If you already have a PIN, check that the number is right.'
            : null,
      );
      setStep(answer.state);
    });
  };

  const checkCode = () => {
    if (!sent || code.length !== 6) return;
    triedCode.current = code;
    void run(async () => {
      const answer = await api.checkPinCode({ phone, requestId: sent.requestId, code });
      setProof(sent.requestId);
      setCode('');
      clearPin();
      const profiles = answer?.found ?? null;
      setFound(profiles ?? []);
      setAlsoNew(false);
      // "Forgot PIN" is about an account they know, and a new person who said what they want has nothing more to answer.
      if (resetting || !profiles) setStep('create_pin');
      else if (profiles.length > 0) setStep('found');
      else setStep(kind ? 'create_pin' : 'none');
    });
  };

  /** Their own profile, tapped: the PIN next, and that profile opens. */
  const openFound = (item: FoundProfile) => {
    setKind(item.kind);
    setAlsoNew(false);
    signupIntent.clear();
    set({ role: ROLE[item.kind] });
    setStep('create_pin');
  };

  const sendCodeAgain = () => void run(() => askCode(phone, true));

  const forgot = () => {
    if (!canReset) {
      setHelp(true);
      return;
    }
    setResetting(true);
    clearPin();
    void run(() => askCode(phone));
  };

  const keepFirst = () => {
    if (pin.length !== 4) return;
    setFirst(pin);
    setPin('');
    setError(null);
  };

  // The sixth digit is the end of the code, and the fourth of the first PIN: the page goes on by itself (owner, 26 Dec 2026).
  // The pause lets the last digit show. A code that was tried is not sent again by itself.
  useEffect(() => {
    const codeDone = step === 'code' && code.length === 6 && !busy && triedCode.current !== code && wrongCodes < CODE_TRIES;
    const pinDone = step === 'create_pin' && first === null && pin.length === 4;
    if (!codeDone && !pinDone) return;
    const timer = setTimeout(codeDone ? checkCode : keepFirst, 250);
    return () => clearTimeout(timer);
  });

  const create = () => {
    if (first === null || pin.length !== 4) return;
    if (pin !== first) {
      clearPin();
      setError('The two PINs are not the same. Type them again.');
      return;
    }
    void run(async () => afterSignIn(await api.pinSet({ phone, pin: first, pinAgain: pin, contactConsent: consent, ...(proof ? { otpRequestId: proof } : {}) })));
  };

  const enter = () => {
    if (pin.length !== 4) return;
    void run(async () => afterSignIn(await api.pinSignIn({ phone, pin })));
  };

  const pick = (card: KindCard) => {
    setKind(card.kind);
    signupIntent.set(card.kind);
    set({ role: card.key });
    setError(null);
    if (mine) void begin(card.kind);
    // The number was checked and has no account: only the PIN is left.
    else setStep(step === 'none' ? 'create_pin' : 'number');
  };

  const changeNumber = () => {
    setStep('number');
    setWithTeam(false);
    clearPin();
    setHelp(false);
    setLock('');
    setInfo(null);
    setError(null);
    setSent(null);
    setCode('');
    setProof(null);
    setResetting(false);
    setFound([]);
    setAlsoNew(false);
    // Chosen on a page about the number before: asked again for the next one.
    if (returning) setKind(null);
  };

  const leave = () => {
    changeNumber();
    if (!returning) setStep('kind');
    void signOut();
  };

  const back = () => {
    if (mine) nav.back();
    else if (step === 'kind' || (step === 'number' && returning)) nav.back();
    else if (step === 'number') {
      setStep('kind');
      setError(null);
    } else if (step === 'create_pin' && first !== null) {
      // From "Type the PIN again" to the first PIN, not all the way to the number.
      setFirst(null);
      setPin('');
      setError(null);
    } else changeNumber();
  };

  // Asked to delete the account and it is still there: no home, one page about that (owner, 28 Dec 2026).
  if (mine?.status === 'deletion_requested') return <LiveDeletionWaiting />;

  const shown = phone ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` : '';
  /** The own number on a card: enough to know it by, not all of it. */
  const hidden = phone ? `+91 ${phone.slice(0, 2)}••• ••${phone.slice(7)}` : '';
  /** With codes on there is one step more: number, code, PIN. */
  const codes = config.data?.pinNeedsCode === true;
  const total = codes ? 4 : 3;
  const place = step === 'kind' ? 1 : step === 'number' ? 2 : step === 'code' || step === 'found' || step === 'none' ? 3 : total;
  const supportPhone = support.phone;
  const view =
    status === 'loading' || going || (status === 'signed_in' && !account && !accountError)
      ? 'loading'
      : mine
        ? withTeam
          ? 'team'
          : mine.profiles.length > 0 && !adding
            ? 'home'
            : 'pick'
        : config.isError && !config.data
          ? 'offline'
          : mode === null
            ? 'loading'
            : mode === 'otp'
              ? 'codes'
              : 'form';

  /** The kind just asked for, when this account has profiles but not that one. */
  const newKind = mine && kind && !mine.profiles.some((profile) => profile.kind === kind) ? kind : null;

  const problem = error ? (
    <View testID="s2-error">
      <Note tone="bad">{error}</Note>
      {callUs && step === 'enter_pin' ? <CallLaboura phone={supportPhone} /> : null}
    </View>
  ) : null;
  // Laboura's server is away or cannot be reached: the page must still say what to do next.
  const callInstead = error && callUs && step === 'number' ? <CallLaboura phone={supportPhone} /> : null;
  const notice = info ? (
    <View testID="s2-info">
      <Note tone="info">{info}</Note>
    </View>
  ) : null;
  const otherNumber = <SideLink label="Use another number" onPress={changeNumber} testID="s2-change" />;
  const signOutLink = <SideLink label="Not you? Sign out" onPress={leave} testID="s2-sign-out" />;

  if (view !== 'form') {
    const title = view === 'home' ? 'You are signed in' : view === 'pick' ? TITLES.kind : view === 'team' ? 'Talk to Laboura' : view === 'loading' ? 'Laboura' : 'Log in';
    return (
      <Screen testID="live-s2-login" header={<Header back onBack={() => nav.back()} title={title} />}>
        {view === 'loading' ? <Loading /> : null}

        {view === 'home' && mine ? (
          <>
            <Txt v="big">{newKind ? 'This number already has an account' : 'You are already signed in on this phone'}</Txt>
            {mine.phoneLast4 ? <Txt v="note">{t2('With the number ending {last4}.', { last4: mine.phoneLast4 })}</Txt> : null}
            {problem}
            {newKind ? (
              mine.profiles.map((profile) => (
                <Btn key={profile.id} label={profile.displayName ? t2('Open {name}', { name: profile.displayName }) : 'Open my account'} testID={`s2-open-${profile.id}`} onPress={() => openHome(profile)} />
              ))
            ) : (
              <Btn
                label="Continue"
                testID="s2-continue-home"
                onPress={() => {
                  const profile = pickProfile(mine, null);
                  if (profile) openHome(profile);
                }}
              />
            )}
            <Side>
              {newKind ? <Btn label={NEW_KIND_WORDS[newKind]} variant="line" testID="s2-start-kind" onPress={() => void begin(newKind)} /> : null}
              {signOutLink}
            </Side>
          </>
        ) : null}

        {view === 'pick' && mine ? (
          <>
            {mine.phoneLast4 ? (
              <NumberCard
                good
                label="You are logged in with"
                number={phone.endsWith(mine.phoneLast4) ? shown : `+91 ••••• •${mine.phoneLast4}`}
                action="Not your number? Sign out"
                onAction={leave}
                testID="s2-number"
              />
            ) : null}
            <Txt v="big">{mine.profiles.length > 0 ? 'What do you want to add?' : 'What do you want to do?'}</Txt>
            {problem}
            <KindCards onPick={pick} not={mine.profiles.map((profile) => profile.kind)} />
            {mine.phoneLast4 ? null : signOutLink}
          </>
        ) : null}

        {view === 'team' ? (
          <>
            <WithTeamCard known testID="s2-with-team" />
            <Side>
              <SideLink label="I came for something else" onPress={() => setWithTeam(false)} testID="s2-other-kind" />
              {signOutLink}
            </Side>
          </>
        ) : null}

        {view === 'offline' ? (
          <>
            <View testID="s2-error">
              <Note tone="bad">{away(config.error) ? SERVER_AWAY : errorText(t, config.error)}</Note>
            </View>
            <Btn label="Try again" onPress={() => void config.refetch()} testID="s2-retry" />
            <CallLaboura phone={supportPhone} />
          </>
        ) : null}

        {view === 'codes' ? (
          <>
            <Txt v="big">This app cannot sign you in right now</Txt>
            <View testID="s2-codes">
              <Note tone="warn">Close the app, update it from where you got it, and try again. If it still does not open, call Laboura.</Note>
            </View>
            <CallLaboura phone={supportPhone} />
          </>
        ) : null}
      </Screen>
    );
  }

  return (
    <Screen
      testID="live-s2-login"
      page={first === null ? 'one' : 'again'}
      whole={step === 'create_pin' || step === 'enter_pin'}
      header={
        <Header back onBack={back} kicker={returning ? 'Log in' : t2('Step {n} of {total}', { n: place, total })} title={TITLES[step]}>
          {returning ? null : (
            <Row gap={6} style={styles.dots}>
              {Array.from({ length: total }, (_, i) => i + 1).map((i) => (
                <View key={i} style={[styles.dot, i <= place ? { backgroundColor: C.white } : null]} />
              ))}
            </Row>
          )}
        </Header>
      }
      // The PIN button stays in sight on a small phone with large letters: under the keys and the tick it was out of view.
      footer={
        step === 'create_pin' ? (
          <>
            {problem}
            {first === null ? (
              <Btn label="Continue" onPress={keepFirst} disabled={pin.length !== 4} testID="s2-pin-continue" />
            ) : (
              <Btn label={busy ? 'Please wait' : 'Save PIN'} onPress={create} disabled={pin.length !== 4 || busy} testID="s2-pin-save" />
            )}
          </>
        ) : step === 'enter_pin' ? (
          <>
            {problem}
            <Btn label={busy ? 'Please wait' : 'Log in'} onPress={enter} disabled={pin.length !== 4 || busy} testID="s2-log-in" />
          </>
        ) : undefined
      }
    >
      {step === 'kind' ? (
        <>
          <Txt muted>Choose one. You can add another any time.</Txt>
          <KindCards onPick={pick} />
          <SideLink label="I already have an account · Log in" onPress={() => nav.go('S2Login', { mode: 'Returning user' })} testID="s2-have-account" />
        </>
      ) : null}

      {step === 'number' ? (
        <>
          <Txt v="big">{returning ? 'Type the number you signed up with' : 'Use your WhatsApp number'}</Txt>
          <Input
            label="Mobile number"
            prefix="+91"
            value={typed}
            onChangeText={(text) => {
              setTyped(text);
              setError(null);
            }}
            placeholder="10-digit number"
            keyboardType="number-pad"
            maxLength={16}
            testID="s2-phone"
          />
          {codes ? (
            <Row>
              <Pic name="whatsapp" size={38} />
              <Txt v="note" style={styles.grow} testID="s2-code-note">
                First time, a code on WhatsApp. After that, your PIN logs you in.
              </Txt>
            </Row>
          ) : null}
          {returning ? null : (
            <>
              <Grid cols={2}>
                <Row gap={8} align="flex-start">
                  <Pic name="privacy" size={38} />
                  <Txt v="tiny" muted style={styles.grow}>No one else in the app sees your number.</Txt>
                </Row>
                <Row gap={8} align="flex-start">
                  <Pic name="talk" size={38} />
                  <Txt v="tiny" muted style={styles.grow}>If you stop midway, we may call or WhatsApp you for 7 days to help.</Txt>
                </Row>
              </Grid>
              <SideLink label="Read the privacy policy" onPress={() => nav.go('X4Privacy')} testID="s2-privacy" />
            </>
          )}
          {problem}
          <Btn label={busy ? 'Please wait' : codes && !returning ? 'Get the code on WhatsApp' : 'Continue'} onPress={start} disabled={busy} testID="s2-next" />
          {callInstead}
          {returning ? (
            <SideLink label="New to Laboura? Join free" onPress={() => nav.go('S2Login')} testID="s2-new-here" />
          ) : null}
        </>
      ) : null}

      {step === 'code' ? (
        <>
          <Col gap={4}>
            <Txt v="big">{sent ? 'Type the 6-digit code' : 'Get a code on WhatsApp'}</Txt>
            <Txt v="small" muted testID="s2-code-where">
              {sent ? t2('We sent it on WhatsApp to {number}. It works for 5 minutes.', { number: shown }) : t2('For {number}', { number: shown })}
            </Txt>
            <Txt v="tiny" muted testID="s2-code-tip">{CODE_TIP}</Txt>
          </Col>
          {sent ? (
            <Input
              label="6-digit code"
              value={code}
              onChangeText={(text) => {
                // A copied message may bring spaces or words with it.
                setCode(text.replace(/\D/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="6 digits"
              keyboardType="number-pad"
              testID="s2-code"
            />
          ) : null}
          {problem}
          {sent ? (
            <>
              <Btn label={busy ? 'Please wait' : 'Continue'} onPress={checkCode} disabled={busy || code.length !== 6 || wrongCodes >= CODE_TRIES} testID="s2-code-check" />
              <Btn
                label={waitSeconds > 0 ? t2('Send again in {n} seconds', { n: waitSeconds }) : 'Send the code again'}
                variant="line"
                onPress={sendCodeAgain}
                disabled={busy || waitSeconds > 0}
                testID="s2-code-again"
              />
            </>
          ) : (
            <Btn
              label={waitSeconds > 0 ? t2('Send again in {n} seconds', { n: waitSeconds }) : busy ? 'Please wait' : 'Send the code'}
              onPress={sendCodeAgain}
              disabled={busy || waitSeconds > 0}
              testID="s2-code-send"
            />
          )}
          <View testID="s2-code-help">
            <Note tone="info">{CODE_NONE}</Note>
          </View>
          <Txt v="tiny" muted center>
            Type this code only here. Do not tell it to anyone.
          </Txt>
          <Side>
            {supportPhone ? <CallLaboura phone={supportPhone} /> : null}
            {otherNumber}
          </Side>
        </>
      ) : null}

      {step === 'found' ? (
        <>
          <Col gap={4}>
            <Txt v="big">We found your account</Txt>
            <Txt v="small" muted>{found.length > 1 ? 'Tap the one you want to open.' : 'Tap it to log in. You do not need to register again.'}</Txt>
          </Col>
          {found.map((item, i) => (
            <FoundCard key={`${item.kind}-${i}`} item={item} number={hidden} onPress={() => openFound(item)} testID={`s2-found-${i}`} />
          ))}
          <Side>
            {kind && !found.some((item) => item.kind === kind) ? (
              <Btn
                label={NEW_KIND_WORDS[kind]}
                variant="line"
                testID="s2-found-new"
                onPress={() => {
                  setAlsoNew(true);
                  setStep('create_pin');
                }}
              />
            ) : null}
            {otherNumber}
          </Side>
        </>
      ) : null}

      {step === 'none' ? (
        <>
          <NumberCard good={false} label="No account with this number" number={shown} action="Use another number" onAction={changeNumber} testID="s2-none" />
          <Col gap={4}>
            <Txt v="big">Do you want to create one?</Txt>
            <Txt v="small" muted>Tap what you want. It is free to join.</Txt>
          </Col>
          <KindCards onPick={pick} />
        </>
      ) : null}

      {step === 'create_pin' ? (
        <>
          <Col gap={4}>
            <Txt v="h2" center>
              {first === null ? 'Choose your 4-digit PIN' : 'Type the PIN again'}
            </Txt>
            <Txt v="small" muted center>
              {first === null ? 'It keeps your account safe. Do not tell it to anyone, not even us.' : 'Type the same 4 digits once more.'}
            </Txt>
            <Txt v="tiny" muted center>{t2('For {number}', { number: shown })}</Txt>
          </Col>
          {first === null ? notice : null}
          <PinPad pin={pin} onChange={setPin} />
          {first === null || resetting ? null : (
            <Tick
              on={consent}
              onPress={() => setConsent(!consent)}
            >
              {CONSENT}
            </Tick>
          )}
          <Side>
            {first === null || resetting ? null : <SideLink label="Read the privacy policy" onPress={() => nav.go('X4Privacy')} testID="s2-privacy" />}
            {otherNumber}
          </Side>
        </>
      ) : null}

      {step === 'enter_pin' ? (
        <>
          <Col gap={4}>
            <Txt v="h2" center>
              Type your 4-digit PIN
            </Txt>
            <Txt v="tiny" muted center>{t2('For {number}', { number: shown })}</Txt>
          </Col>
          {notice}
          <PinPad pin={pin} onChange={setPin} />
          <Side>
            <SideLink label={canReset ? 'Forgot PIN? Get a code on WhatsApp' : 'Forgot PIN? Get help'} onPress={forgot} testID="s2-forgot" />
            {otherNumber}
          </Side>
          {help ? (
            <View testID="s2-help" style={styles.help}>
              <Note tone="info">{FORGOT}</Note>
              <CallLaboura phone={supportPhone} />
            </View>
          ) : null}
          <Txt v="tiny" muted center>
            5 wrong PINs lock sign-in for 15 minutes, then longer.
          </Txt>
        </>
      ) : null}

      {step === 'locked' ? (
        <>
          <Txt v="tiny" muted>{t2('For {number}', { number: shown })}</Txt>
          <View testID="s2-locked">
            <Note tone="bad">{lock}</Note>
          </View>
          {canReset ? <Btn label={busy ? 'Please wait' : 'Make a new PIN with a WhatsApp code'} onPress={forgot} disabled={busy} testID="s2-forgot" /> : null}
          <Note tone="info">{FORGOT}</Note>
          {problem}
          <Side>
            {supportPhone ? <CallLaboura phone={supportPhone} /> : null}
            <Btn label={busy ? 'Please wait' : 'Try again'} variant="line" onPress={start} disabled={busy} testID="s2-retry" />
            {otherNumber}
          </Side>
          <Txt v="tiny" muted center>
            5 wrong PINs lock sign-in for 15 minutes, then longer.
          </Txt>
        </>
      ) : null}

      {step === 'needs_help' ? (
        <>
          <Txt v="big">We need to check it is you</Txt>
          <Txt v="tiny" muted>{t2('For {number}', { number: shown })}</Txt>
          <View testID="s2-needs-help">
            <Note tone="info">Call or WhatsApp Laboura. We will check it is you and help you set a PIN.</Note>
          </View>
          <Side>
            {supportPhone ? <CallLaboura phone={supportPhone} /> : null}
            {otherNumber}
          </Side>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  number: { fontFamily: fonts.display800, fontSize: 22, lineHeight: 28, color: C.navy },
  numberLink: { paddingVertical: 6 },
  dots: { marginTop: 16 },
  dot: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 48 },
  help: { gap: 10 },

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
  roleIcon: { width: 58, height: 58, borderRadius: 18, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  roleT: { fontFamily: fonts.display800, fontSize: 22, lineHeight: 27, color: C.white },
  roleS: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: C.white, opacity: 0.95 },
  roleTag: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: 999, paddingVertical: 4, paddingHorizontal: 12 },
  roleTagT: { fontFamily: fonts.body700, fontSize: 13, color: C.white },
  roleGo: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },

  pins: { justifyContent: 'center' },
  pin: { width: 58, height: 62, borderRadius: 14, backgroundColor: C.white, borderWidth: 2, borderColor: C.inputLine, alignItems: 'center', justifyContent: 'center' },
  pinOn: { borderColor: C.blue, backgroundColor: C.tint },
  pinDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: C.navy },
  key: {
    height: 56,
    borderRadius: 16,
    backgroundColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOW.card,
  },
  /** Still 48, the least a finger needs. */
  keyShort: { height: 48 },
  keyBlank: { height: 48 },
  keyT: { fontFamily: fonts.display600, fontSize: 22, color: C.navy },
});
