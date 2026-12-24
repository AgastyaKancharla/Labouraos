import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/** GET /team-lead/today-board (Team Lead redesign, 21 Dec 2026): the Today page in one answer. Counts and points only. */
export type ActKind =
  | 'chat_waiting'
  | 'missed_call'
  | 'nobody_has_it'
  | 'login_code'
  | 'password_reset'
  | 'id_check'
  | 'agent_over_break'
  | 'agent_idle'
  | 'agent_not_logged_in'
  | 'request'
  | 'interview_result_overdue'
  | 'no_show_to_review'
  | 'visit_proof';

export interface ActRow {
  key: string;
  kind: ActKind;
  tone: 'red' | 'amber';
  minutes: number | null;
  title: string;
  detail: string | null;
  holder: { id: string; name: string } | null;
  ref: Record<string, string | number | null>;
}

interface FloorBase {
  staff: { id: string; code: string; name: string; role: string };
  status: string;
  since: string | null;
  lateMinutes: number;
  overBreak: boolean;
  notLoggedInMinutes: number | null;
  atBusiness: string | null;
}
export type Rag = 'green' | 'amber' | 'red' | null;
export interface CallFloorCard extends FloorBase {
  kind: 'call_agent';
  today: { jobSeekersOnboarded: number; onboardedTarget: { min: number; max: number } | null; jobSeekerPayments: number; businessPayments: number; interviewsHeld: number } | null;
  holding: { chatsWaiting: number; chatsOver5: number; oldestChatMinutes: number | null; missedCalls: number; missedOver30: number; oldestMissedMinutes: number | null; noOutcome: number; followUpsOverdue: number };
  week: { points: number; pointsTarget: number | null; pointsPercent: number | null; rag: Rag; label: string; period: string } | null;
}
export interface FieldFloorCard extends FloorBase {
  kind: 'field_agent';
  today: { visits: number; businessesOnboarded: number; interviews: number; visitsFlagged: number; firstVisitAt: string | null };
  measureOnly: true;
}
export type FloorCardData = CallFloorCard | FieldFloorCard;

export interface TodayBoard {
  asOf: string;
  date: string;
  teamName: string | null;
  rules: { chatRedMinutes: number; missedCallRedMinutes: number; teamLeadBellMinutes: number };
  actNow: ActRow[];
  counts: Record<string, number>;
  giveTo: Array<{ id: string; name: string; code: string; loggedIn: boolean }>;
  floor: FloorCardData[];
  week: { agents: number; points: number; pointsTarget: number | null; green: number; amber: number; red: number; measureOnly: number; labels: string[] };
  morningShare: { chats: number; missedCalls: number; byAgent: Array<{ id: string; name: string; chats: number; missedCalls: number }>; stillWaiting: number } | null;
}

export const TODAY_BOARD_KEY = ['team-lead', 'today-board'] as const;
/** Status and waiting lists every 10 seconds; the server keeps the heavier numbers for 30. */
export const TODAY_BOARD_REFRESH_MS = 10_000;

export function useTodayBoard() {
  return useQuery({ queryKey: TODAY_BOARD_KEY, queryFn: () => api.get<TodayBoard>('/team-lead/today-board'), refetchInterval: TODAY_BOARD_REFRESH_MS, staleTime: 5_000 });
}

/** After the Team Lead acted: read the board again past the server's short cache. */
export function useRefreshTodayBoard() {
  const qc = useQueryClient();
  return async () => {
    try {
      qc.setQueryData(TODAY_BOARD_KEY, await api.get<TodayBoard>('/team-lead/today-board', { query: { fresh: '1' } }));
    } catch {
      void qc.invalidateQueries({ queryKey: TODAY_BOARD_KEY });
    }
  };
}

/** "7 min", "1 h 30 min", "2 d". */
export function minutesText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  return `${Math.floor(minutes / (24 * 60))} d`;
}
