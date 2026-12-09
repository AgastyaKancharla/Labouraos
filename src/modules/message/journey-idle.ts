/**
 * How long a person must have made no progress in a registration before Laboura
 * sends a WhatsApp reminder (owner, 10 Dec 2026): "When they are in the flow,
 * don't send any message. Give them 10–15 minutes, then send." One number for
 * every reminder of a registration in progress: the job seeker's "details
 * saved, pay next" and "payment received, ID check left" (job-seeker-flow),
 * "registration stopped" on a registration link (whatsapp-events) and the
 * first reminder of an app sign-up (signup tracker, which reads its own
 * setting with this as the default).
 *
 * WHATSAPP_REMINDER_IDLE_MINUTES changes it (5 to 240); anything else is 15.
 */
export const JOURNEY_IDLE_MINUTES_DEFAULT = 15;
export const JOURNEY_IDLE_SETTING = 'WHATSAPP_REMINDER_IDLE_MINUTES';

export function journeyIdleMinutes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[JOURNEY_IDLE_SETTING]?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 5 && n <= 240 ? n : JOURNEY_IDLE_MINUTES_DEFAULT;
}

export function journeyIdleMs(env: NodeJS.ProcessEnv = process.env): number {
  return journeyIdleMinutes(env) * 60 * 1000;
}
