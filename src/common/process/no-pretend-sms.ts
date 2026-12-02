import { isLiveSetup } from '../customer-auth/customer-otp-test-mode';

/**
 * The live site must never use the pretend SMS sender: it records every SMS as "sent" although
 * nothing goes, so a fallback that failed would look delivered (WhatsApp deep check, 3 Dec 2026).
 * On the live setup (LABOURA_SETUP=live) SMS_PROVIDER_MODE must be `off` (WhatsApp only, until SMS
 * DLT is ready) or `real`; unset means `mock` and is refused too.
 */
export function assertNoPretendSmsOnLive(env: NodeJS.ProcessEnv = process.env): void {
  if (!isLiveSetup(env)) return;
  const mode = (env.SMS_PROVIDER_MODE ?? '').trim().toLowerCase() || 'mock';
  if (mode === 'mock') {
    throw new Error(
      'Refusing to start the live setup with the pretend SMS sender (SMS_PROVIDER_MODE is mock or unset). ' +
        'Set SMS_PROVIDER_MODE=off (WhatsApp only, until SMS DLT is ready) or real, on the web service and the worker.',
    );
  }
}
