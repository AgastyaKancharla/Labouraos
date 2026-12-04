/**
 * 3 Dec test round (Agastya: "take a corporate approach"): starting work on a day of
 * approved leave cancels that day of the leave, so the app asks first. Spread into en.ts
 * (English only).
 */
export const leave3DecEn = {
  'day.onLeaveTitle': 'You’re on approved leave today',
  'day.onLeaveBody': 'You’re on approved leave today. If you start work, today’s leave is cancelled and the day goes back to your leave balance.',
  'day.onLeaveConfirm': 'Start work and cancel today’s leave',
  'day.onLeaveStay': 'Stay on leave',
  'day.onLeaveStaying': 'Enjoy your leave. Nothing is recorded for today unless you start work.',
  'day.onLeaveStartWork': 'Start work',
  'day.onLeaveStarting': 'Starting…',
} as const;
