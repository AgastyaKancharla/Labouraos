/* CEO scoreboard (owner, 21 Dec 2026). Kept in its own file and read through `scoreboardText` below, so it needs no entry in
   the shared en.ts. CEO only: nothing here is ever shown to an agent, Team Lead, Manager or HR. */

export const scoreboardEn = {
  'sb.title': 'Scoreboard',
  'sb.today': 'Today',
  'sb.yesterday': 'Yesterday',
  'sb.todayLabel': 'Scoreboard: today',
  'sb.yesterdayLabel': 'Scoreboard: yesterday',
  'sb.previous': 'Previous day',
  'sb.next': 'Next day',
  'sb.leads': 'Leads',
  'sb.leadsFoot': '{new} new · one number counts once',
  'sb.closed': 'Closed',
  'sb.closedFoot': 'Paid the fee (Rs 99 now + Rs 400 later) that day',
  'sb.couldNotClose': 'Could not close',
  'sb.couldNotCloseFoot': 'Contacted us, did not pay',
  'sb.onboarded': 'Businesses onboarded',
  'sb.onboardedFoot': 'A vacancy confirmed that day',
  'sb.staffed': 'Businesses staffed',
  'sb.staffedFoot': 'A worker joined or an interview was held',
  'sb.revenue': 'Revenue',
  'sb.revenueFoot': 'All payments received that day',
  'sb.whyNot': 'Why they did not close',
  'sb.noReason': 'No reason recorded',
  'sb.error': 'The scoreboard could not load.',
  'sb.retry': 'Try again',
} as const;

export type ScoreboardKey = keyof typeof scoreboardEn;

export function scoreboardText(key: ScoreboardKey, vars?: Record<string, string | number>): string {
  let out: string = scoreboardEn[key];
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v));
  return out;
}
