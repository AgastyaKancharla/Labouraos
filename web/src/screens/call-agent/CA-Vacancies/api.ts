import type { LastContact } from '../../../lib/lastContact';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/**
 * The Vacancies tab's data (owner, 18 Dec 2026): GET /call-work/vacancies. Open vacancies that still have an opening,
 * newest first, with the business and whether profiles can be sent to it now. No phone number, no fee.
 */
export type ProfilesBlockedReason = 'first_hire_unpaid' | 'not_verified' | 'paused' | 'suspended';

export interface BoardVacancy {
  id: string;
  code: string;
  /** Owner, 19 Dec 2026: a draft typed on a call or shop visit (listed only with quick onboarding on). */
  savedOnCall?: boolean;
  trade: string;
  roleTitle: string | null;
  area: string | null;
  pincode: string | null;
  city: string;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  /** 'monthly' or 'daily' (null on old rows: read as monthly). */
  salaryPeriod: string | null;
  shift: string | null;
  workingHours: string | null;
  weeklyOff: string | null;
  extras: string[];
  genderRequirement: string | null;
  experienceRequiredYears: number | null;
  interviewType: string | null;
  urgency: string | null;
  startDate: string | null;
  headcount: number;
  openingsLeft: number;
  createdAt: string;
  daysOpen: number;
  branchName: string | null;
  business: { id: string; code: string; name: string; businessType: string | null };
  profiles: {
    canSend: boolean;
    blockedReason: ProfilesBlockedReason | null;
    agreementSigned: boolean;
    firstHire: 'paid' | 'unpaid' | 'not_needed' | 'at_selection';
  };
  /** Owner, 20 Dec 2026: what has happened on it, live (fit is null when the count could not be worked out). Older servers leave it out. */
  progress?: { fit: number | null; shown: number; interviews: number; filled: number };
  /** Standard row (23 Dec 2026): the business's last call and last chat line; older servers leave it out. */
  lastContact?: LastContact | null;
}

export interface VacancyBoard {
  now: string;
  /** The signed-in call agent's lane (null: no lane, or not a call agent). */
  lane: 'supply' | 'matchmaker' | null;
  total: number;
  offset: number;
  limit: number;
  rows: BoardVacancy[];
  filters: { trades: string[]; areas: string[] };
  applied: { trade: string | null; area: string | null; q: string | null; ready: boolean };
}

export interface VacancyBoardFilters {
  trade: string;
  area: string;
  q: string;
  ready: boolean;
  limit: number;
}

export const vacancyBoardKeys = {
  all: ['call-work', 'vacancies'] as const,
  list: (f: VacancyBoardFilters) => ['call-work', 'vacancies', f] as const,
};

export function useVacancyBoard(f: VacancyBoardFilters) {
  return useQuery({
    queryKey: vacancyBoardKeys.list(f),
    queryFn: () =>
      api.get<VacancyBoard>('/call-work/vacancies', {
        query: { trade: f.trade || undefined, area: f.area || undefined, q: f.q || undefined, ready: f.ready ? '1' : undefined, limit: f.limit },
      }),
    // Typing in the search box keeps the last list on screen until the new one arrives.
    placeholderData: keepPreviousData,
    // A vacancy filled or added elsewhere shows within a minute.
    refetchInterval: 60_000,
  });
}
