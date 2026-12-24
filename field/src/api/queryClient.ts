import { QueryClient } from '@tanstack/react-query';
import { isApiError } from './errors';

/**
 * Shared TanStack Query settings for a phone on patchy signal:
 * - retry network errors and 5xx twice, never 4xx (a 401 already signed out);
 * - keep data fresh for 30 s, and refetch when the app comes back to the front.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 10 * 60_000,
        retry: (failureCount, error) => failureCount < 2 && (!isApiError(error) || error.isRetryable),
        refetchOnWindowFocus: true,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

/** Query keys in one place so screens invalidate each other reliably. */
export const queryKeys = {
  /** GET /staff/me/photo: must the agent take a staff photo before going on. */
  staffPhoto: ['staff-photo', 'me'] as const,
  attendanceToday: ['attendance', 'today'] as const,
  targetDashboard: ['targets', 'dashboard'] as const,
  fieldHome: ['field-work', 'home'] as const,
  fieldVisits: ['field-work', 'visits'] as const,
  fieldTargets: ['field-work', 'targets'] as const,
  fieldMap: (lat: number, lng: number) => ['field-work', 'map', lat.toFixed(4), lng.toFixed(4)] as const,
  fieldBusiness: (ref: string) => ['field-work', 'business', ref] as const,
  /** 22 Nov: the area in words for a GPS fix (rounded to about 11 m; the map's names never change mid-visit). */
  whereIs: (lat: number, lng: number) => ['where-is', lat.toFixed(4), lng.toFixed(4)] as const,
  visit: (id: string) => ['field-visits', id] as const,
  leaderboard: ['targets', 'leaderboard'] as const,
  registrationOptions: ['registration', 'options'] as const,
  trades: ['trades'] as const,
  // Laboura Field selling (FA10–FA19)
  sellingSettings: ['selling', 'settings'] as const,
  sellingBusinesses: (q: string) => ['selling', 'businesses', q] as const,
  sellingBusiness: (id: string) => ['selling', 'business', id] as const,
  sellingMatches: (vacancyId: string, page: number) => ['selling', 'matches', vacancyId, page] as const,
  todayMatches: () => ['selling', 'today-matches'] as const,
  sellingNoMore: (vacancyId: string) => ['selling', 'no-more', vacancyId] as const,
  sellingCandidate: (id: string, vacancyId: string) => ['selling', 'candidate', id, vacancyId] as const,
  sellingInterview: (id: string) => ['selling', 'interview', id] as const,
  sellingPlacement: (id: string) => ['selling', 'placement', id] as const,
  workerLeft: (id: string) => ['selling', 'placement', id, 'worker-left'] as const,
  sellingRecent: ['selling', 'recent-vacancies'] as const,
  sellingBooking: (vacancyId: string, jobSeekerId: string) => ['selling', 'booking', vacancyId, jobSeekerId] as const,
  call: (id: string) => ['calls', id] as const,
  formOptions: ['registration', 'options'] as const,
  seekerStatus: (id: string) => ['registration', 'job-seeker', id] as const,
  // My attendance, leave, corrections and payslips (CA14e–CA14h for the field app)
  myMonth: (month: string) => ['attendance', 'month', month] as const,
  leaveBalance: ['attendance', 'leave', 'balance'] as const,
  menstrual: ['attendance', 'leave', 'menstrual'] as const,
  myRequests: ['attendance', 'requests', 'mine'] as const,
  // My call reviews (audit feedback to agents)
  myReviews: ['me', 'quality'] as const,
  myReview: (id: string) => ['me', 'quality', id] as const,
  myPayslips: ['payroll', 'my-payslips'] as const,
  myPayslip: (month: string) => ['payroll', 'my-payslips', month] as const,
  // Laboura Field redesign (docs/api/field-redesign.md). Under 'field-work' so one
  // invalidation of ['field-work'] after any step refreshes Today, Visits and the business pages.
  today: ['field-work', 'today'] as const,
  day: (date: string) => ['field-work', 'day', date] as const,
  /** A business's own shifts (17 Nov). */
  businessShifts: (businessId: string) => ['business-shifts', businessId] as const,
  /** My visits → All visits (17 Nov). */
  allVisits: (q: string, from: string, to: string) => ['field-work', 'visits', 'all', q, from, to] as const,
  myBusinesses: (q: string, areas = '') => ['field-work', 'my-businesses', q, areas] as const,
  myBusinessAreas: ['field-work', 'my-businesses', 'areas'] as const,
  myJobSeekerAreas: ['field-work', 'my-job-seekers', 'areas'] as const,
  businessPage: (ref: string) => ['field-work', 'business-page', ref] as const,
  agreement: (ref: string) => ['field-work', 'agreement', ref] as const,
  journey: (ref: string) => ['field-work', 'journey', ref] as const,
  myJobSeekers: (q: string, areas = '') => ['field-work', 'my-job-seekers', q, areas] as const,
  /** FA10e one job seeker's profile (22 Nov evening). */
  seekerPage: (ref: string) => ['field-work', 'seeker-page', ref] as const,
  referral: (id: string) => ['referrals', id] as const,
  referralStatus: (id: string) => ['referrals', id, 'status'] as const,
  // 21 Nov fixes (verification job cards, calling phone, bell, follow-ups, similar shops)
  verificationVisits: ['field-work', 'verification-visits'] as const,
  callingPhone: ['field-work', 'calling-phone'] as const,
  notifications: ['field-work', 'notifications'] as const,
  followUp: (id: string) => ['field-work', 'follow-up', id] as const,
  similarShops: (name: string, lat: number, lng: number) => ['field-work', 'similar-shops', name, lat.toFixed(4), lng.toFixed(4)] as const,
  // Search (CA16-Search for the field app)
  search: (q: string, type: string) => ['search', q, type] as const,
};
