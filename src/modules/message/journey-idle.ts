/**
 * How long a person must have done nothing in a registration before Laboura sends the WhatsApp that
 * says what is done and which steps are left (owner, 10 Dec 2026, 21:23): "We will just wait for 7
 * minutes. We will check if the app is opened or not for that particular number. Once it is 7
 * minutes, first we will check what all is done", then one message for that stage.
 *
 * "Done nothing" means no step moved forward AND no sign of the person on the Laboura app (any
 * signed-in request, CustomerAccount.lastSeenAt) or on their registration page (PublicLink.lastSeenAt)
 * — see journey-activity.ts. One number for every first reminder of a registration in progress: job
 * seekers (job-seeker-flow), businesses and referral partners who signed up in the app (sign-up
 * tracker). The later follow-ups (4 hours, the daily ID check reminder) keep their own times.
 *
 * WHATSAPP_REMINDER_IDLE_MINUTES changes it (5 to 240); anything else is 7.
 */
export const JOURNEY_IDLE_MINUTES_DEFAULT = 7;
export const JOURNEY_IDLE_SETTING = 'WHATSAPP_REMINDER_IDLE_MINUTES';

export function journeyIdleMinutes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[JOURNEY_IDLE_SETTING]?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 5 && n <= 240 ? n : JOURNEY_IDLE_MINUTES_DEFAULT;
}

export function journeyIdleMs(env: NodeJS.ProcessEnv = process.env): number {
  return journeyIdleMinutes(env) * 60 * 1000;
}

/**
 * The later follow-up after the first "steps left" message, when the person is still stuck at the same
 * step (registration_stopped, payment_stuck): 4 hours, the sign-up tracker's second reminder.
 */
export const JOURNEY_FOLLOW_UP_MS = 4 * 60 * 60 * 1000;
