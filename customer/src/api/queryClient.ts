import { QueryClient } from '@tanstack/react-query';
import { isApiError } from './errors';

/**
 * Shared TanStack Query settings for cheap phones on patchy, metered data:
 * - retry network errors and 5xx twice, never 4xx;
 * - keep answers for 60 s and do not refetch on every focus (low data); Home
 *   refetches itself when the person comes back from the secure sheet.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        retry: (failureCount, error) => failureCount < 2 && (!isApiError(error) || error.isRetryable),
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  });
}

/** Query keys in one place so screens invalidate each other reliably. */
export const queryKeys = {
  formOptions: ['form-options'] as const,
  chat: ['chat'] as const,
  chatUnread: ['chat-unread'] as const,
  places: (query: string) => ['places', query] as const,
  placesAround: (latitude: number, longitude: number) => ['places-around', latitude, longitude] as const,
  home: (profileId: string) => ['home', profileId] as const,
  /** The business's own shifts (17 Nov). */
  shifts: (profileId: string) => ['shifts', profileId] as const,
  homes: ['home'] as const,
  /** "A worker left": the business's workers and reports (contract 8.2). */
  workers: (profileId: string) => ['workers', profileId] as const,
  config: ['config'] as const,
  /** The business's ₹499 first hire (1–2 Dec). */
  firstHire: (profileId: string) => ['first-hire', profileId] as const,
  /** A partner's leads (contract 7.3b). */
  referralLeads: (profileId: string) => ['referral-leads', profileId] as const,
  /** App v3: a job seeker's journey (My jobs). */
  journey: (profileId: string) => ['journey', profileId] as const,
  /** App v3: money due, paid, refunds (Payments). */
  payments: (profileId: string) => ['payments', profileId] as const,
  /** App v3: my call-back requests (Help → My requests). */
  callbackRequests: ['callback-requests'] as const,
};
