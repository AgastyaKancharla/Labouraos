/**
 * Server switch for the automatic "sorry we missed your call" WhatsApp message (owner, 21 Dec 2026, after Meta
 * restricted our number: error 131048). MISSED_CALL_MESSAGE: unset or `on` = the message goes as before (the
 * default); `off` (also `false`, `0`, `no`) = no automatic missed-call template is sent. The missed call and its
 * callback task are saved exactly as before. A name, not a secret.
 */
export const MISSED_CALL_MESSAGE_ENV = 'MISSED_CALL_MESSAGE';

export function missedCallMessageOn(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env[MISSED_CALL_MESSAGE_ENV] ?? '').trim().toLowerCase();
  return !['off', 'false', '0', 'no'].includes(value);
}
