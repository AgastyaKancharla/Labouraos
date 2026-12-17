import { isLiveSetup } from '../customer-auth/customer-otp-test-mode';
import { vendorModeOf } from '../otp/otp-test-mode';

/**
 * NO_CODE_PROOF (owner decision, 13 Dec 2026): number proof instead of codes at the agent forms, the link pages and
 * vacancy confirmation. One setting, read here and nowhere else.
 *
 *   NO_CODE_PROOF=off (or unset)  the software behaves exactly as before: every code is asked for.
 *   NO_CODE_PROOF=on              a number is proved by the person's own WhatsApp "Hi" or by an answered recorded call
 *                                 of the agent (src/common/number-proof), at the gates below.
 *   NO_CODE_GATES                 optional, comma-separated: only these gates use proof, the others keep their code.
 *                                 Empty or unset: every gate. This is how codes come back one gate at a time.
 *
 * It is not a second way to pick a provider: the code senders (OTP_PROVIDER_MODE, SMS_PROVIDER_MODE) are not touched.
 * Never switchable, whatever this says: payout and bank details, the other-payer page, number change, the partner
 * share-link form (a code), and account delete (the PIN).
 */
export const NO_CODE_PROOF_ENV = 'NO_CODE_PROOF';
export const NO_CODE_GATES_ENV = 'NO_CODE_GATES';

/**
 * NUMBER_CHECK (owner decision, 17 Dec 2026: "there is never a thing called OTP"): with NO_CODE_PROOF=on and
 * NUMBER_CHECK=off there is no check of the number at all. The agent types the number and saves; a link page opens
 * straight away (the link itself was sent to the number). Ticks record "link opened, number not checked".
 * Unset or anything else: the WhatsApp "Hi" / recorded call proof as before.
 */
export const NUMBER_CHECK_ENV = 'NUMBER_CHECK';

/** True when NO_CODE_PROOF is on and NUMBER_CHECK=off: no code and no proof anywhere a code used to be. */
export function numberCheckOff(env: NodeJS.ProcessEnv = process.env): boolean {
  return noCodeProofOn(env) && (env[NUMBER_CHECK_ENV] ?? '').trim().toLowerCase() === 'off';
}

/** Laboura's own WhatsApp number as people type it into WhatsApp ("Send Hi" button, wa.me link). A public number, not a secret. */
export const WHATSAPP_DISPLAY_NUMBER_ENV = 'WHATSAPP_DISPLAY_NUMBER';

/** The gates a code can be replaced at. */
export const NO_CODE_GATE_NAMES = ['agent_form', 'link_page', 'agreement', 'vacancy', 'partner'] as const;
export type NoCodeGate = (typeof NO_CODE_GATE_NAMES)[number];

function rawSetting(env: NodeJS.ProcessEnv): 'on' | 'off' | 'bad' {
  const raw = (env[NO_CODE_PROOF_ENV] ?? '').trim().toLowerCase();
  if (!raw || raw === 'undefined' || raw === 'off') return 'off';
  return raw === 'on' ? 'on' : 'bad';
}

/** The gates named in NO_CODE_GATES (every gate when it is empty or unset). Unknown names are kept so the start-up check can refuse them. */
function namedGates(env: NodeJS.ProcessEnv): string[] {
  return (env[NO_CODE_GATES_ENV] ?? '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
}

/** True when number proof is on at all (any gate). */
export function noCodeProofOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return rawSetting(env) === 'on';
}

/** True when number proof replaces the code at this gate. Always false with NO_CODE_PROOF=off. */
export function noCodeGateOn(gate: NoCodeGate, env: NodeJS.ProcessEnv = process.env): boolean {
  if (rawSetting(env) !== 'on') return false;
  const named = namedGates(env);
  return named.length === 0 || named.includes(gate);
}

/**
 * Start-up check, beside the other guards (main.ts and worker.ts): a wrong value or gate name stops the start, and on the
 * live setup `on` is refused while WhatsApp and telephony are both pretend (nobody could ever prove a number).
 */
export function assertNoCodeProofSafe(env: NodeJS.ProcessEnv = process.env): void {
  const setting = rawSetting(env);
  if (setting === 'bad') {
    throw new Error(`${NO_CODE_PROOF_ENV} must be on or off (it is "${env[NO_CODE_PROOF_ENV]}"). Unset means off.`);
  }
  if ((env[WHATSAPP_DISPLAY_NUMBER_ENV] ?? '').trim() && !whatsappDisplayNumber(env)) {
    throw new Error(`${WHATSAPP_DISPLAY_NUMBER_ENV} must be an Indian mobile number (10 digits, or 91 and 10 digits).`);
  }
  const unknown = namedGates(env).filter((name) => !(NO_CODE_GATE_NAMES as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new Error(`${NO_CODE_GATES_ENV} names a gate that does not exist: ${unknown.join(', ')}. Use ${NO_CODE_GATE_NAMES.join(', ')}.`);
  }
  if (setting === 'on' && isLiveSetup(env) && vendorModeOf(env, 'WHATSAPP_PROVIDER_MODE') === 'mock' && vendorModeOf(env, 'TELEPHONY_PROVIDER_MODE') === 'mock') {
    throw new Error(
      `Refusing to start the live setup with ${NO_CODE_PROOF_ENV}=on while WhatsApp and telephony are both pretend (mock): ` +
        'no number could ever be proved. Set WHATSAPP_PROVIDER_MODE=meta and TELEPHONY_PROVIDER_MODE=telecmi, or set NO_CODE_PROOF=off.',
    );
  }
}

/** The gates that currently use number proof, for GET /health (empty array = every gate when on; also empty when off). */
export function noCodeGatesSetting(env: NodeJS.ProcessEnv = process.env): string[] {
  return rawSetting(env) === 'on' ? namedGates(env) : [];
}

/** Laboura's WhatsApp number as digits with the country code (91 and 10 digits), or null when it is not set. */
export function whatsappDisplayNumber(env: NodeJS.ProcessEnv = process.env): string | null {
  const digits = (env[WHATSAPP_DISPLAY_NUMBER_ENV] ?? '').replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 10 ? digits : '';
  return /^[6-9]\d{9}$/.test(ten) ? `91${ten}` : null;
}
