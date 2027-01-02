import { LIVE_REFRESH } from '../../../lib/liveRefresh';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';

/** Home's own reads (28 Dec 2026). Counts only, no rupees. */
export interface AppRow {
  key: string;
  trackerId: string | null;
  tag: 'not_finished' | 'payment' | 'asked_call';
  kind: string | null;
  name: string | null;
  code: string | null;
  phone: string | null;
  subjectType: 'job_seeker' | 'business' | 'referral' | null;
  subjectId: string | null;
  step: string | null;
  stuckReason: string | null;
  at: string;
}

export interface HomeExtra {
  added: { jobSeekers: number; businesses: number; vacancies: number; partners: number };
  given: { total: number; done: number };
  app: AppRow[];
  chats: Record<string, { unread: number; why: 'registered' | 'spoke' | 'given' }>;
}

export type MyDayRange = 'today' | 'yesterday' | 'week';

export interface MyDay {
  range: MyDayRange;
  received: { picked: number; missed: number };
  /** Rings of his own phone; null until rings are recorded. */
  rings?: { rang: number; missed: number } | null;
  dialled: { connected: number; noAnswer: number };
  talkSeconds: number;
  answered: number;
  workedSeconds: number;
  conversionPercent: number | null;
  jobSeekers: { registered: number; consented: number };
  jobSeekerPayments: number;
  businesses: { registered: number; onboarded: number };
  businessPayments: number;
  interviews: number;
}

// Under ['call-work'] so every action that refreshes the queue refreshes these too.
export function useHomeExtra() {
  return useQuery({ queryKey: ['call-work', 'home-extra'], queryFn: () => api.get<HomeExtra>('/call-work/home-extra'), ...LIVE_REFRESH });
}

export function useMyDay(range: MyDayRange) {
  return useQuery({ queryKey: ['call-work', 'my-day', range], queryFn: () => api.get<MyDay>(`/call-work/my-day?range=${range}`) });
}
