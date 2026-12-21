import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { periodToUtcRange, type Period } from '../../../lib/period';
import type { Forecast, PlanRow } from './kit';

/** GET /manager/overview — plan vs actual for the Manager's tree (MG-Home, MG-Plan). Counts only. */
export interface Overview {
  manager: { id: string; code: string; name: string };
  teams: string[];
  month: { year: number; month: number; key: string; dayOfMonth: number; daysInMonth: number; daysLeft: number };
  headline: {
    withTarget: number;
    reached: number;
    short: number;
    biggestGap: { metric: string; label: string; atThisSpeed: number; target: number | null; needPerDay: number | null; doingPerDay: number } | null;
  };
  bringMoney: PlanRow[];
  leadToMoney: PlanRow[];
  /** Where each target comes from (absent from older answers). */
  planSource?: Record<string, 'team_split' | 'company_plan' | 'agent_targets' | null>;
  /** 5 Dec (S16): a period across months: each month's plan for its days, added up, and the work done (null in one month). */
  periodPlan?: { months: string[]; rows: { metric: string; label: string; target: number | null; done: number }[] } | null;
  rates: { key: string; label: string; now: number | null; unit: 'out_of_10' | 'days' }[];
  byTeam: {
    teamLeadId: string;
    team: string;
    teamLead: string;
    people: number;
    atWork: number;
    rows: (Forecast & { metric: string; label: string })[];
  }[];
  byWeek: {
    label: string;
    soFar: boolean;
    registered: { done: number; target: number | null };
    paid: { done: number; target: number | null };
    businessesSignedUp: { done: number; target: number | null };
    placed: { done: number; target: number | null };
  }[];
  losses: { step: string; now: number | null; why: string | null }[];
  attendanceToday: { people: number; atWork: number; lateLogins: number; onLeave: number; missing: number; lostSeconds: number };
  watch: {
    /** Call agents (owner, 21 Dec 2026): red on the scorecard points target (`metric` 'points', `period` "Week 1 · …"). */
    agentsBehind: { staff: { id: string; code: string; name: string; role: string; isIntern: boolean }; team: string | null; done: number; target: number | null; metric?: string; period?: string | null }[];
    openFlags: number;
  };
}

export function useOverview(period: Period) {
  const range = periodToUtcRange(period);
  return useQuery({ queryKey: ['manager', 'overview', range], queryFn: () => api.get<Overview>('/manager/overview', { query: range }) });
}

/** "At today's speed we reach 2 of 6 targets". */
export function headlineTitle(o: Overview): string {
  if (!o.headline.withTarget) return 'No targets set for this month yet';
  return `At today's speed we reach ${o.headline.reached} of ${o.headline.withTarget} target${o.headline.withTarget === 1 ? '' : 's'}`;
}

export function headlineGap(o: Overview): string {
  const g = o.headline.biggestGap;
  if (!g) return o.headline.withTarget ? 'Every target with a number is on course.' : 'Set agent targets on the Targets page to see where the month will end.';
  const need = g.needPerDay !== null ? ` To catch up we need ${g.needPerDay} a day instead of ${g.doingPerDay}.` : '';
  return `Biggest gap: ${g.label.toLowerCase()} — we'd end at ${g.atThisSpeed} of ${g.target}.${need}`;
}

/** The footnote line that says where the targets come from. */
export function planSourceText(o: Pick<Overview, 'planSource'> | undefined): string {
  const sources = new Set(Object.values(o?.planSource ?? {}).filter(Boolean));
  if (sources.has('team_split')) return "Targets are the CEO's plan as you split it into teams on the Targets page (a team without a split counts its agents' targets); counts without a target show what was done.";
  if (sources.has('company_plan')) return "Targets are the CEO's plan for the month; counts without a target show what was done.";
  return "The CEO hasn't split a plan to your teams yet, so targets are the sum of the agents' monthly targets; counts without a target show what was done.";
}
