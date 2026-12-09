import { isLiveSetup } from '../customer-auth/customer-otp-test-mode';

/**
 * The live site must never use the pretend code sender: it keeps codes in memory and delivers nothing, so a
 * WhatsApp send that failed would fall back to it and nobody would get the code (audit 9 Dec 2026, B1/R1).
 * On the live setup (LABOURA_SETUP=live) OTP_PROVIDER_MODE must be `off` (WhatsApp only, until SMS DLT is
 * ready) or a real vendor (`real`, `msg91`, `dlt`); unset means `mock` and is refused too.
 */
export function assertNoPretendOtpOnLive(env: NodeJS.ProcessEnv = process.env): void {
  if (!isLiveSetup(env)) return;
  const raw = (env.OTP_PROVIDER_MODE ?? '').trim().toLowerCase();
  const mode = !raw || raw === 'undefined' ? 'mock' : raw;
  if (mode === 'mock') {
    throw new Error(
      'Refusing to start the live setup with the pretend code sender (OTP_PROVIDER_MODE is mock or unset). ' +
        'Set OTP_PROVIDER_MODE=off (WhatsApp only, until SMS DLT is ready) or real, on the web service and the worker.',
    );
  }
}
