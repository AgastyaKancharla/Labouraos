import { useSyncExternalStore } from 'react';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import type { AuthResult, CustomerAccount, FoundProfile, OtpSent, PinStartState, ProfileKind } from '@/api/types';
import { isMobile } from '@/lib/validate';
import { time } from '../i18n/format';
import type { ScreenName } from '../nav';
import { afterSignIn, HOME, useMe as useAccount, useRole, useSession } from '../state/session';
import { line, problemOf, shared, useAct, type Act, type Problem } from './core';
import { useFlags, type SignInWay } from './useFlags';

/**
 * number → code → (signed in), or with a PIN on the server: number → code → found? → create_pin → repeat_pin, and the next time
 * number → enter_pin. `locked` and `needs_help` end at "Message us".
 */
export type SignInStep = 'number' | 'code' | 'found' | 'create_pin' | 'repeat_pin' | 'enter_pin' | 'locked' | 'needs_help' | 'done';

interface State {
  step: SignInStep;
  /** Ten digits; in memory only. */
  phone: string;
  sent: OtpSent | null;
  /** By this phone's clock. */
  sentAt: number | null;
  wrong: number;
  /** The code was right: the PIN is made with this request. */
  proof: string | null;
  found: FoundProfile[];
  firstPin: string;
  resetting: boolean;
  canReset: boolean;
  lockedUntil: string | null;
}
const FIRST: State = { step: 'number', phone: '', sent: null, sentAt: null, wrong: 0, proof: null, found: [], firstPin: '', resetting: false, canReset: false, lockedUntil: null };
const flow = shared(FIRST);
/** For tests, and after signing in or out. */
export const forgetSignIn = (): void => flow.reset();

/** Wrong codes before the server takes no more for one code, and how long a code lives. */
export const CODE_TRIES = 5;
export const CODE_LIVES_MS = 5 * 60_000;
export const RESEND_AFTER_MS = 30_000;

const WORDS = {
  PHONE_INVALID: 'Enter a 10-digit mobile number.',
  OTP_INVALID: 'Wrong code. Look at the newest WhatsApp message from Laboura and type it again.',
  PIN_INVALID: 'Wrong number or PIN.',
  PIN_NEEDS_HELP: ['We have to check that it is you. Message us and we will help you in.', true],
  PIN_CODE_NEEDED: 'Confirm this number with a WhatsApp code first.',
  PIN_ALREADY_SET: 'This number already has a PIN. Enter it to log in.',
  DELETION_PENDING: ['This account is being deleted, as you asked. To stop that, open the app on the phone you used before, or call us.', true],
  NOT_FOUND: 'We cannot connect right now. Try again in a few minutes, or call us.',
} as const;

/** The ten digits of a number as typed ("98765 43210", "+91 98765 43210"); '' when it is not a full mobile number. */
export function mobileOf(typed: string): string {
  const digits = typed.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  return isMobile(ten) ? ten : '';
}

/** A PIN the server refuses: every digit the same, or counting up or down. */
export const easyPin = (pin: string): boolean => /^(\d)\1{3}$/.test(pin) || '01234567890'.includes(pin) || '09876543210'.includes(pin);

class Said extends Error {
  constructor(readonly words: string) {
    super(words);
  }
}

/** Where the person goes now. `to` null: the same flow goes on with its next `step`. */
export interface Next {
  step: SignInStep;
  to: ScreenName | null;
}

export interface SignIn {
  /** Null while the server's way is not known yet. */
  way: SignInWay | null;
  ready: boolean;
  /** The config could not be read: nothing can start. */
  error: Problem | null;
  retry: () => void;
  step: SignInStep;
  /** "+91 98765 43210". '' before it was typed. */
  phoneShown: string;
  /** Digits of the code or PIN asked now. */
  digits: 4 | 6;
  /** `resendAt`, `endsAt`: moments on this phone's clock. `again` is false when this number needs a new start. */
  code: { resendAt: number | null; endsAt: number | null; triesLeft: number; testCode: string | null };
  /** The profiles this number already has, told after the right code and before the PIN. */
  found: FoundProfile[];
  canReset: boolean;
  lockedUntil: string | null;
  /** S04: the number as typed. Sends the code, or says that a PIN comes next. */
  start: Act<[typed: string], Next>;
  /** S05: the 6 digits. */
  checkCode: Act<[code: string], Next>;
  resend: Act<[], Next>;
  /** S07 before a PIN is made: "Yes, this is me". */
  goOn: () => void;
  /** 4 digits: the first time, the second time, or the PIN they have, by `step`. */
  typePin: Act<[pin: string], Next>;
  /** "Forgot PIN": a code, when the server can; else `needs_help`. */
  forgotPin: Act<[], Next>;
  /** S08: starts that sign-up. `withTeam`: our team already has this number: "Message us", no form. */
  begin: Act<[kind: ProfileKind], { to: ScreenName | null; withTeam: boolean }>;
  /** Back to the number page with nothing kept. */
  restart: () => void;
}

/** The first page of each sign-up. */
export const SIGN_UP: Record<ProfileKind, ScreenName> = { job_seeker: 'J01-AboutYou', business: 'B01-AboutYou', referral_partner: 'R01-HowYouEarn' };

const STEP_OF: Record<PinStartState, SignInStep> = { create_pin: 'create_pin', enter_pin: 'enter_pin', locked: 'locked', needs_help: 'needs_help' };

/** Signing in, in every way the server can ask for it. All pages of the flow share one state, kept in memory only. */
export function useSignIn(): SignIn {
  const api = useCustomerApi();
  const { signIn } = useSession();
  const { refresh } = useAccount();
  const { open } = useRole();
  const { flags, ready, error, retry } = useFlags();
  const now = useSyncExternalStore(flow.subscribe, flow.get, flow.get);
  const way = flags.signIn;

  const problem = (err: unknown): Problem => {
    if (err instanceof Said) return { ...line(err.words), code: null, offline: false, help: false, cause: err };
    if (!isApiError(err)) return problemOf(err, WORDS);
    const s = flow.get();
    // The server says the same of a wrong code and of the right one typed too late, so this phone keeps the time.
    const late = err.code === 'OTP_INVALID' && s.sentAt !== null && Date.now() - s.sentAt >= CODE_LIVES_MS;
    if (err.code === 'OTP_EXPIRED' || late) {
      flow.set({ step: 'code', sent: null, proof: null, firstPin: '' });
      return { ...problemOf(err, WORDS), text: 'This code is too old now. Ask for a new code.', vars: undefined };
    }
    if (err.code === 'OTP_INVALID') {
      flow.set({ wrong: s.wrong + 1 });
      const left = err.field<number>('attemptsLeft') ?? CODE_TRIES - s.wrong - 1;
      if (left <= 0) return { ...problemOf(err, WORDS), text: 'Too many wrong codes. Ask for a new code.', vars: undefined };
    }
    if (err.code === 'PIN_LOCKED') {
      const until = err.field<string>('lockedUntil') ?? null;
      flow.set({ step: 'locked', lockedUntil: until });
      if (until) return { ...problemOf(err, WORDS), ...line('Too many wrong PINs. Try again after {when}.', { when: time(until) }) };
    }
    if (err.code === 'PIN_NEEDS_HELP') flow.set({ step: 'needs_help', firstPin: '' });
    if (err.code === 'PIN_ALREADY_SET') flow.set({ step: 'enter_pin', firstPin: '' });
    if (err.code === 'PIN_CODE_NEEDED') flow.set({ step: 'code', sent: null, firstPin: '' });
    if (err.status === 400 && err.field<string>('field') === 'pin') {
      flow.set({ step: 'create_pin', firstPin: '' });
      return { ...problemOf(err, WORDS), text: 'This PIN is too easy to guess. Choose another.', vars: undefined };
    }
    return problemOf(err, WORDS);
  };

  const here = (to: ScreenName | null = null): Next => ({ step: flow.get().step, to });

  /** Asks for a code, and only then shows the box for it. */
  const askCode = async (phone: string, again: boolean) => {
    const s = flow.get();
    // The server sends one request again a few times; after that, or after too many wrong codes, it is a new one.
    const same = again && s.sent && s.sent.resendsLeft !== 0 && s.wrong < CODE_TRIES ? s.sent.requestId : undefined;
    const send = way === 'code' ? api.sendSignInOtp : api.sendPinCode;
    const sent = await (same ? send(phone, same) : send(phone));
    flow.set({ step: 'code', phone, sent, sentAt: Date.now(), wrong: 0, proof: null });
  };

  const signedIn = async (result: AuthResult): Promise<Next> => {
    await signIn(result);
    flow.reset();
    flow.set({ step: 'done' });
    return here(afterSignIn(result.account, way === 'code' ? result.linkedExisting : []));
  };

  const start = useAct(
    async (typed: string) => {
      const phone = mobileOf(typed);
      if (!phone) throw new Said(WORDS.PHONE_INVALID);
      flow.reset();
      if (way === 'code') {
        await askCode(phone, false);
        return here();
      }
      const answer = await api.pinStart(phone);
      flow.set({ phone, canReset: answer.resetByCode === true, lockedUntil: answer.lockedUntil });
      if (answer.state === 'create_pin' && answer.codeNeeded) await askCode(phone, false);
      else flow.set({ step: STEP_OF[answer.state] });
      return here();
    },
    { problem },
  );

  const checkCode = useAct(
    async (code: string) => {
      const s = flow.get();
      if (!s.sent) throw new Said('This code is too old now. Ask for a new code.');
      const input = { phone: s.phone, requestId: s.sent.requestId, code };
      // The tick on the number page is about the account's details: it is never "Laboura may call me".
      if (way === 'code') return signedIn(await api.verifySignInOtp({ ...input, contactConsent: false }));
      const { found } = await api.checkPinCode(input);
      // "Forgot PIN" is about an account they know: straight to the new PIN.
      flow.set({ proof: s.sent.requestId, found: found ?? [], step: !s.resetting && found && found.length > 0 ? 'found' : 'create_pin' });
      return here();
    },
    { problem },
  );

  const resend = useAct(
    async () => {
      await askCode(flow.get().phone, true);
      return here();
    },
    { problem },
  );

  const typePin = useAct(
    async (pin: string) => {
      const s = flow.get();
      if (!/^\d{4}$/.test(pin)) throw new Said('Type 4 digits.');
      if (s.step === 'enter_pin' || s.step === 'locked') return signedIn(await api.pinSignIn({ phone: s.phone, pin }));
      if (s.step === 'create_pin') {
        if (easyPin(pin)) throw new Said('This PIN is too easy to guess. Choose another.');
        flow.set({ step: 'repeat_pin', firstPin: pin });
        return here();
      }
      if (pin !== s.firstPin) {
        flow.set({ step: 'create_pin', firstPin: '' });
        throw new Said('The two PINs are not the same. Type them again.');
      }
      return signedIn(await api.pinSet({ phone: s.phone, pin, pinAgain: pin, contactConsent: false, ...(s.proof ? { otpRequestId: s.proof } : {}) }));
    },
    { problem },
  );

  const forgotPin = useAct(
    async () => {
      const s = flow.get();
      if (s.canReset) {
        flow.set({ resetting: true });
        await askCode(s.phone, false);
      } else flow.set({ step: 'needs_help' });
      return here();
    },
    { problem },
  );

  const begin = useAct(async (kind: ProfileKind): Promise<{ to: ScreenName | null; withTeam: boolean }> => {
    try {
      const { existingProfileId, withTeam } = await api.startSignup(kind);
      if (existingProfileId) {
        // There is a profile of this kind already: it opens, no second form.
        const account: CustomerAccount | null = await refresh();
        open(existingProfileId);
        return { to: account?.profiles.find((p) => p.id === existingProfileId) ? HOME[kind] : null, withTeam: false };
      }
      return withTeam ? { to: null, withTeam: true } : { to: SIGN_UP[kind], withTeam: false };
    } catch (err) {
      // A server without this call: the form works all the same.
      if (isApiError(err) && (err.status === 404 || err.status === 501)) return { to: SIGN_UP[kind], withTeam: false };
      throw err;
    }
  });

  return {
    way,
    ready,
    error,
    retry,
    step: now.step,
    phoneShown: now.phone ? `+91 ${now.phone.slice(0, 5)} ${now.phone.slice(5)}` : '',
    digits: now.step === 'code' ? 6 : 4,
    code: {
      resendAt: now.sentAt === null ? null : now.sentAt + RESEND_AFTER_MS,
      endsAt: now.sentAt === null || !now.sent ? null : now.sentAt + CODE_LIVES_MS,
      triesLeft: Math.max(0, CODE_TRIES - now.wrong),
      testCode: now.sent?.testModeBanner ?? null,
    },
    found: now.found,
    canReset: now.canReset,
    lockedUntil: now.lockedUntil,
    start,
    checkCode,
    resend,
    goOn: () => flow.set({ step: 'create_pin' }),
    typePin,
    forgotPin,
    begin,
    restart: () => flow.reset(),
  };
}
