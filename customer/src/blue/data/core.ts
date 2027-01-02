import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError } from '@/api/errors';
import { fill, t, type Vars } from '../i18n';

/**
 * What every hook of this folder has in common: a sentence (`Line`), a problem in plain words (`Problem`), something
 * loaded from the server (`Load`) and something a person does (`Act`). Nothing here draws anything.
 */

/** One English sentence of the app and what stands in its {slots}. Show it with `say(line)` or `t(line.text, line.vars)`. */
export interface Line {
  text: string;
  vars?: Vars;
}
export const line = (text: string, vars?: Vars): Line => (vars ? { text, vars } : { text });
/** The sentence in the person's language. */
export const say = (l: Line | null | undefined): string => (l ? t(l.text, l.vars) : '');
/** The sentence in English, for a message to our team. */
export const inEnglish = (l: Line): string => fill(l.text, l.vars);

export interface Problem extends Line {
  /** The server's code (OTP_INVALID…); null when it gave none. Never shown. */
  code: string | null;
  /** No internet, or the server cannot be reached. */
  offline: boolean;
  /** Trying again does not help: show "Message us" beside it. */
  help: boolean;
  cause: unknown;
}

const NO_INTERNET = 'No internet. Check your connection and try again.';
const GENERAL = 'Something went wrong. Please try again.';
const AWAY = 'We cannot connect right now. Try again in a few minutes, or call us.';

/** Codes that mean the same on every page. A hook's own words come first. */
const COMMON: Readonly<Record<string, readonly [text: string, help?: boolean]>> = {
  FEATURE_OFF: ['This is not open in the app yet.', true],
  NOT_IMPLEMENTED: ['This is not open in the app yet.', true],
  LIMIT_REACHED: ['You did this many times. Wait a little and try again.'],
  PAYMENTS_OFF: ['Paying in the app is not open yet. Nothing is charged.'],
  RECONSENT_REQUIRED: ['Our terms have changed. Read them and agree first.'],
  DELETION_PENDING: ['You asked us to delete your account, so nothing new can start here.', true],
  UNDER_REVIEW: ['Our team is checking your details first. Nothing needs to be paid now.', true],
  NOT_ALLOWED: ['This cannot be done here now. Message us and we will help.', true],
  PROFILE_NOT_FOUND: ['We could not find your profile. Message us and we will help.', true],
  PROFILE_KIND_MISMATCH: ['We could not find your profile. Message us and we will help.', true],
  VACANCY_NOT_FOUND: ['We could not find this vacancy. It may be closed.'],
  VALIDATION_FAILED: ['Some details were not accepted. Check them and try again.'],
  TEXT_CHANGED: ['This text has changed. Read it again and then agree.'],
  PERMISSION_FIRST: ['Your permission is needed for this step first.'],
  CUSTOMER_ACCOUNT_BLOCKED: ['This account cannot be used now. Message us and we will help.', true],
  PHONE_NOT_VERIFIED: ['Confirm your mobile number with a code first.'],
  PHONE_REQUIRED: ['Confirm your mobile number with a code first.'],
  STEP_UP_REQUIRED: ['Please confirm again that it is you.'],
  OTP_INVALID: ['Wrong code. Look at the newest WhatsApp message from Laboura and type it again.'],
  OTP_EXPIRED: ['This code is too old now. Ask for a new code.'],
  OTP_LIMIT: ['Too many codes were asked for. Try again after an hour, or call Laboura.', true],
  OTP_PAUSED: ['Too many codes were asked for. Try again after an hour, or call Laboura.', true],
  HUMAN_CHECK_REQUIRED: ['Too many codes were asked for. Try again after an hour, or call Laboura.', true],
  CODE_NOT_DELIVERED: ['We could not send the code on WhatsApp. Check that this number has WhatsApp and try again, or call Laboura.', true],
  PIN_INVALID: ['Wrong PIN. Please try again.'],
  PIN_LOCKED: ['Too many wrong PINs. Try again later.'],
  SIGN_IN_BY_PIN: ['This step needs a code that we cannot send now. Message us and we will do it with you.', true],
};

export type Words = Readonly<Record<string, string | readonly [text: string, help?: boolean]>>;

/** Why a call failed, in the app's own words. The server's sentence is written for staff and is never shown. */
export function problemOf(err: unknown, own: Words = {}): Problem {
  const make = (text: string, help = false, vars?: Vars, offline = false): Problem => ({ text, ...(vars ? { vars } : {}), code: isApiError(err) ? err.code : null, offline, help, cause: err });
  if (!isApiError(err)) return make(GENERAL);
  if (err.isNetworkError) return make(NO_INTERNET, false, undefined, true);
  const code = err.code;
  if (code === 'PIN_INVALID' || code === 'OTP_INVALID') {
    const left = err.field<number>('attemptsLeft');
    if (typeof left === 'number' && left > 0) return make(code === 'PIN_INVALID' ? 'Wrong PIN. {n} tries left.' : 'Wrong code. {n} tries left.', false, { n: left });
  }
  const found = code ? (own[code] ?? COMMON[code]) : undefined;
  if (found) return typeof found === 'string' ? make(found) : make(found[0], found[1]);
  if (err.status === 429) return make(COMMON.LIMIT_REACHED![0]);
  if (err.status === 404 || err.status === 501) return make(own.NOT_FOUND ? (own.NOT_FOUND as string) : COMMON.FEATURE_OFF![0], !own.NOT_FOUND);
  if (err.status >= 500) return make(AWAY, true);
  if (err.status === 409) return make(COMMON.NOT_ALLOWED![0], true);
  return make(GENERAL);
}

/** 404 FEATURE_OFF, or a plain 404 from a server that does not have the call yet. Somebody else's record (…_NOT_FOUND) is not that. */
export function isOff(err: unknown): boolean {
  if (!isApiError(err)) return false;
  if (err.code === 'FEATURE_OFF' || err.code === 'NOT_IMPLEMENTED') return true;
  return err.status === 404 && !/_NOT_FOUND$/.test(err.code ?? '');
}

// ------------------------------------------------------------------ something loaded

export interface Load<T> {
  data: T | null;
  /** The first time only. A page that already has data stays as it is while it is asked again. */
  loading: boolean;
  /** Only when there is nothing to show. */
  error: Problem | null;
  retry: () => void;
  /** Being asked again behind what shows. */
  refreshing: boolean;
  /** False: the server has this switched off. Hide it, or say `reason`. */
  available: boolean;
  reason: Line | null;
}

interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

export interface LoadOptions {
  words?: Words;
  /** Said by the config already: false = switched off, null = the config is not there yet. */
  on?: boolean | null;
  reason?: string;
  /** False: there is nobody to ask for yet (no profile id). */
  ready?: boolean;
}

/** A query as the pages read it. */
export function toLoad<Q, T = Q>(query: QueryLike<Q>, pick: (data: Q) => T, { words, on = true, reason, ready = true }: LoadOptions = {}): Load<T> {
  const off = on === false || (query.data === undefined && isOff(query.error));
  const has = !off && query.data !== undefined;
  const failed = !off && query.data === undefined && query.isError;
  return {
    data: has ? pick(query.data as Q) : null,
    loading: !off && !has && !failed,
    error: failed ? problemOf(query.error, words) : null,
    retry: () => {
      if (ready && on !== false) void query.refetch();
    },
    refreshing: has && query.isFetching,
    available: !off,
    reason: off ? line(reason ?? COMMON.FEATURE_OFF![0]) : null,
  };
}

/** The same, as the server's answer is. */
export function asLoad<T>(query: QueryLike<T>, options?: LoadOptions): Load<T> {
  return toLoad<T, T>(query, (data) => data, options);
}

// ------------------------------------------------------------------ something done

export type Outcome<R> = { ok: true; value: R } | { ok: false; problem: Problem | null };

export interface Act<A extends unknown[], R> {
  /** Sends it once: a second tap while the first is on its way answers `{ ok: false, problem: null }` and sends nothing. */
  run: (...input: A) => Promise<Outcome<R>>;
  pending: boolean;
  /** Of the last try. Gone on the next one. */
  error: Problem | null;
  /** It was accepted (until the next try). */
  done: boolean;
  clear: () => void;
}

/** One action: pending, its problem in words, and no second send. `after` runs whatever came back (ask the lists again). */
export function useAct<A extends unknown[], R>(work: (...input: A) => Promise<R>, { words, problem, after }: { words?: Words; problem?: (err: unknown) => Problem; after?: () => void } = {}): Act<A, R> {
  const [state, setState] = useState<{ pending: boolean; error: Problem | null; done: boolean }>({ pending: false, error: null, done: false });
  const sending = useRef(false);
  const latest = useRef({ work, words, problem, after });
  useEffect(() => {
    latest.current = { work, words, problem, after };
  });
  const run = useCallback(async (...input: A): Promise<Outcome<R>> => {
    if (sending.current) return { ok: false, problem: null };
    sending.current = true;
    setState({ pending: true, error: null, done: false });
    const now = latest.current;
    try {
      const value = await now.work(...input);
      setState({ pending: false, error: null, done: true });
      return { ok: true, value };
    } catch (err) {
      const why = now.problem ? now.problem(err) : problemOf(err, now.words);
      setState({ pending: false, error: why, done: false });
      return { ok: false, problem: why };
    } finally {
      sending.current = false;
      now.after?.();
    }
  }, []);
  const clear = useCallback(() => setState((old) => (old.pending ? old : { pending: false, error: null, done: false })), []);
  return { run, ...state, clear };
}

// ------------------------------------------------------------------ small shared memory

/** A value that all pages of one flow share for as long as the app is open. Never saved: a number, a code or a link may be in it. */
export interface Shared<T> {
  get: () => T;
  set: (change: Partial<T>) => void;
  reset: () => void;
  subscribe: (listener: () => void) => () => void;
}

export function shared<T extends object>(first: T): Shared<T> {
  let value = first;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((listener) => listener());
  return {
    get: () => value,
    set: (change) => {
      value = { ...value, ...change };
      tell();
    },
    reset: () => {
      value = first;
      tell();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
