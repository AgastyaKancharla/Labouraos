import { isTestSetup } from './customer-auth/customer-otp-test-mode';
import { safeRecipientCount, safeRecipientsActive } from './safe-recipients/safe-recipients';

export interface TestSiteNotice {
  /** pretend: no vendor is real · safety_list: real sends only to the listed numbers · real: real sends to anyone. */
  level: 'pretend' | 'safety_list' | 'real';
  text: string;
}

/** The vendors staff would mistake for pretend, and the word for each. Unset = mock; "off" sends nothing. */
const VENDORS: ReadonlyArray<[string, string]> = [
  ['WHATSAPP_PROVIDER_MODE', 'WhatsApp messages'],
  ['SMS_PROVIDER_MODE', 'SMS'],
  ['OTP_PROVIDER_MODE', 'SMS codes'],
  ['TELEPHONY_PROVIDER_MODE', 'calls'],
];

function realVendors(env: NodeJS.ProcessEnv): string[] {
  const words: string[] = [];
  for (const [key, word] of VENDORS) {
    const mode = env[key]?.trim().toLowerCase();
    if (mode && mode !== 'mock' && mode !== 'off' && mode !== 'undefined' && !words.includes(word)) words.push(word);
  }
  return words;
}

function list(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * What the "TEST SITE" strip on every staff screen says (Team Lead browser test B17, 5 Dec; Codex on
 * #280). Shown only on the test setup (LABOURA_SETUP=test), never on the live system, and always
 * truthful about real vendors: with every vendor pretend nothing real goes out; with a real vendor,
 * real sends reach only the safety-list numbers (TEST_SAFE_RECIPIENTS, #275) — or, with no list,
 * real messages ARE being sent.
 */
export function testSiteNotice(env: NodeJS.ProcessEnv = process.env): TestSiteNotice | null {
  if (!isTestSetup(env)) return null;
  const real = realVendors(env);
  const payment = env.PAYMENT_PROVIDER_MODE?.trim().toLowerCase();
  const payments = payment && payment !== 'mock' && payment !== 'undefined' ? ' Card payments are real.' : '';
  if (!real.length) return { level: payments ? 'real' : 'pretend', text: `TEST SITE — no real messages or calls.${payments}` };
  if (safeRecipientsActive(env)) {
    const n = safeRecipientCount(env);
    return { level: 'safety_list', text: `TEST SITE — real ${list(real)} go only to the ${n} ${n === 1 ? 'number' : 'numbers'} on the safety list.${payments}` };
  }
  return { level: 'real', text: `TEST SITE — real ${list(real)} ARE being sent, to anyone (no safety list is set).${payments}` };
}
