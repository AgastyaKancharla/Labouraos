import { AsyncLocalStorage } from 'node:async_hooks';
import { parseIndianMobile } from '../phone/indian-mobile';

/**
 * Safety list for the test site (owner decision, 5 Dec 2026).
 *
 * The test site (LABOURA_SETUP=test) switches to the real WhatsApp (Meta Cloud API) and real
 * TeleCMI calls while its database still holds made-up numbers that may belong to strangers.
 * TEST_SAFE_RECIPIENTS lists the only numbers a real message, code or call may reach:
 *
 *   TEST_SAFE_RECIPIENTS="+91XXXXXXXXXX,XXXXXXXXXX"   (comma-separated; +91 or 10 digits)
 *
 * When it is set, every real outbound WhatsApp (templates, inbox replies, codes), real SMS, real
 * OTP and the customer leg of a real click-to-call goes to the vendor ONLY when the recipient is on
 * the list. Anyone else is "held": nothing is sent, the flow carries on as if it was sent (like the
 * pretend sender for that one recipient) and the message is kept on the CEO's Test messages screen,
 * marked "held: not on the safety list". The agent's own leg of a click-to-call is never checked.
 *
 * Unset (or blank) = exactly the behaviour without this feature. The server refuses to start when
 * it is set anywhere but the test setup (assertSafeRecipientsSafe), and when an entry is not a
 * mobile number, so a typo can never quietly hold the owner's own number.
 */
export const TEST_SAFE_RECIPIENTS_ENV = 'TEST_SAFE_RECIPIENTS';

/** What the Test messages screen shows beside a held message. */
export const HELD_NOTE = 'held: not on the safety list';

/** Provider message ids of held messages start with this (never a vendor's id). */
export const HELD_ID_PREFIX = 'held_';

export interface SafeRecipientsSetting {
  /** The 10 national digits of every listed number. */
  numbers: Set<string>;
  /** Entries that are not an Indian mobile number (start-up refuses them). */
  invalid: string[];
}

/** LABOURA_SETUP=test (same test as customer-otp-test-mode's isTestSetup; kept here to avoid an import cycle). */
function isTestSetup(env: NodeJS.ProcessEnv): boolean {
  return env.LABOURA_SETUP?.trim().toLowerCase() === 'test';
}

function rawSetting(env: NodeJS.ProcessEnv): string {
  return (env[TEST_SAFE_RECIPIENTS_ENV] ?? '').trim();
}

/** The listed numbers (10 digits each) and any entries that are not mobile numbers. */
export function parseSafeRecipients(env: NodeJS.ProcessEnv = process.env): SafeRecipientsSetting {
  const numbers = new Set<string>();
  const invalid: string[] = [];
  for (const entry of rawSetting(env).split(',')) {
    const value = entry.trim();
    if (!value) continue;
    const canonical = parseIndianMobile(value);
    if (canonical) numbers.add(canonical.slice(3));
    else invalid.push(value);
  }
  return { numbers, invalid };
}

/** True when TEST_SAFE_RECIPIENTS is set to anything but blank: real sends are then checked. */
export function safeRecipientsActive(env: NodeJS.ProcessEnv = process.env): boolean {
  return rawSetting(env) !== '';
}

/** The safety list is on and this is the test setup: held messages are shown, held codes may be shown. */
export function safetyListOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return safeRecipientsActive(env) && isTestSetup(env);
}

/** How many numbers are on the list (0 when it is off). */
export function safeRecipientCount(env: NodeJS.ProcessEnv = process.env): number {
  return safeRecipientsActive(env) ? parseSafeRecipients(env).numbers.size : 0;
}

/** "Safety list on: 2 numbers", or null when the list is off. */
export function safetyListSummary(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!safeRecipientsActive(env)) return null;
  const n = safeRecipientCount(env);
  return `Safety list on: ${n} ${n === 1 ? 'number' : 'numbers'}`;
}

/**
 * True when a real message, code or call to this number must NOT go to the vendor: the list is on
 * and the number is not on it. A value that is not a mobile number at all is held too.
 */
export function heldBySafetyList(phone: string | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!safeRecipientsActive(env)) return false;
  const canonical = parseIndianMobile(phone ?? '');
  if (!canonical) return true;
  return !parseSafeRecipients(env).numbers.has(canonical.slice(3));
}

/**
 * Start-up check (web and worker): the list only on the test setup, and every entry a mobile number.
 * LABOURA_SETUP=live, or no LABOURA_SETUP at all (the default production config), refuses to start.
 */
export function assertSafeRecipientsSafe(env: NodeJS.ProcessEnv = process.env): void {
  if (!safeRecipientsActive(env)) return;
  if (!isTestSetup(env)) {
    throw new Error(
      `${TEST_SAFE_RECIPIENTS_ENV} is only allowed on the test setup (LABOURA_SETUP=test). Remove it from this service: the live site sends to everyone.`,
    );
  }
  const { invalid } = parseSafeRecipients(env);
  if (invalid.length) {
    throw new Error(
      `${TEST_SAFE_RECIPIENTS_ENV} must be mobile numbers separated by commas (+91 and 10 digits, or 10 digits); ${invalid.length} ${invalid.length === 1 ? 'entry is' : 'entries are'} not.`,
    );
  }
}

/**
 * A held code (OTP) is shown on the screen that asked for it, as in test mode, only while the
 * safety list is on (test setup) and that screen's own test-mode switch is not off:
 * staff screens and the link pages: OTP_TEST_MODE not `off`; the customer app: CUSTOMER_OTP_TEST_MODE=on.
 */
export function heldCodeOnScreen(kind: 'staff' | 'customer', env: NodeJS.ProcessEnv = process.env): boolean {
  if (!safetyListOn(env)) return false;
  if (kind === 'customer') return env.CUSTOMER_OTP_TEST_MODE?.trim().toLowerCase() === 'on';
  return env.OTP_TEST_MODE?.trim().toLowerCase() !== 'off';
}

// ------------------------------------------------------------- outbox subject

/** The record a held message is about, for the Test messages screen. */
export interface OutboxSubject {
  subjectType: string;
  subjectId: string;
  relatedType?: string | null;
  relatedId?: string | null;
}

const subjectStore = new AsyncLocalStorage<OutboxSubject>();

/** Runs `fn` with the record a message is about, so a held send can be kept against it. */
export function runWithOutboxSubject<T>(subject: OutboxSubject, fn: () => T): T {
  return subjectStore.run(subject, fn);
}

/** The record set by runWithOutboxSubject for the current send, if any. */
export function currentOutboxSubject(): OutboxSubject | undefined {
  return subjectStore.getStore();
}
