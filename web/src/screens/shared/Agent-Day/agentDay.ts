import { api } from '../../../lib/api/client';

/**
 * Agent day (owner, 21 Dec 2026): GET /staff-day (the agents the viewer may open) and GET /staff-day/:staffId?date=
 * (one agent, one IST day). Counts only: the server sends no rupee amount and no phone number.
 */
export interface AgentRow {
  staff: { id: string; code: string; name: string; role: string };
  status: string;
  since: string | null;
  loginAt: string | null;
  lateMinutes: number;
  overBreak: boolean;
  atBusiness: string | null;
}
export interface AgentList {
  asOf: string;
  today: string;
  people: AgentRow[];
}

export interface BreakItem {
  kind: string;
  startedAt: string;
  endedAt: string | null;
  running: boolean;
  seconds: number;
  allowanceSeconds: number;
  exceeded: boolean;
  overSeconds: number;
}
export interface RegisteredPerson {
  id: string;
  code: string;
  name: string;
  step: string;
  state: string;
  reason: string | null;
}
export interface VisitItem {
  id: string;
  at: string;
  shop: string;
  business: { id: string; code: string } | null;
  purpose: string | null;
  outcome: string | null;
  minutes: number | null;
  geofenceFlag: boolean;
  hasBoardPhoto: boolean;
}
export interface AgentDay {
  date: string;
  isToday: boolean;
  today: string;
  asOf: string;
  staff: { id: string; code: string; name: string; role: string; status: string; reportsTo: { id: string; name: string; role: string } | null };
  attendance: {
    loggedIn: boolean;
    dayType: string | null;
    loginAt: string | null;
    logoutAt: string | null;
    closedReason: string | null;
    lateMinutes: number;
    productionSeconds: number;
    breakSeconds: number;
    breakOverSeconds: number;
    idleSeconds: number;
    startOfDaySeconds: number;
    resumeCount: number;
    breaks: { count: number; overCount: number; items: BreakItem[] };
  };
  calls: { made: number; taken: number; total: number; answered: number; connectPercent: number | null; talkSeconds: number; dialpad: number; missedHanded: number; missedCalledBack: number };
  whatsapp: { received: number; replied: number; replyPercent: number | null; waiting: number; medianReplyMinutes: number | null; answeredFast: number; answeredFastOf: number; missedFast: number; missedFastOf: number } | null;
  outcomes: { total: number; byOutcome: Array<{ code: string; label: string; count: number }>; callsWithoutOutcome: number };
  registrations: {
    jobSeekers: { count: number; people: RegisteredPerson[]; cut: boolean; complete: number };
    businesses: number;
    partners: number;
    interviews: { booked: number; byStatus: Array<{ status: string; count: number }> };
  };
  field: {
    visits: { count: number; geofenceMismatches: number; items: VisitItem[]; cut: boolean };
    checkIns: { count: number; firstAt: string | null; lastAt: string | null };
    businessesAdded: number;
    vacanciesAdded: number;
  } | null;
}

export const agentListQuery = { queryKey: ['staff-day', 'agents'], queryFn: () => api.get<AgentList>('/staff-day') } as const;
export const agentDayQuery = (staffId: string, date: string | null) => ({
  queryKey: ['staff-day', staffId, date ?? 'today'],
  queryFn: () => api.get<AgentDay>(`/staff-day/${staffId}${date ? `?date=${date}` : ''}`),
});

/** Where a person is, in words (the profile's own steps). */
export const STEP_LABEL: Record<string, string> = {
  consent: 'Consent', selfie: 'Selfie', payment: 'Payment', id_check: 'ID check', complete: 'Complete', closed: 'Closed',
};
export const BREAK_LABEL: Record<string, string> = { short_break: 'Short break', lunch: 'Lunch' };
export const INTERVIEW_LABEL: Record<string, string> = {
  offered: 'Offered', confirmed: 'Confirmed', declined: 'Declined', no_reply: 'No reply', completed: 'Held', no_show: 'No show', cancelled: 'Cancelled', no_result: 'No result', rescheduled: 'Moved',
};
export const CLOSED_LABEL: Record<string, string> = { logout: 'Logged out', auto_closed_no_logout: 'Day closed by itself (no log out)', no_login: 'No login' };
