import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from './ApiProvider';

/** pretend: no vendor is real · safety_list: real sends only to the listed numbers · real: real sends to anyone.
 * Mirrors the server's `TestSiteNotice` (`src/common/test-site-notice.ts`). */
export interface TestSiteNotice {
  level: 'pretend' | 'safety_list' | 'real';
  text: string;
}

/**
 * What this server may offer (GET /health, public, no personal data):
 *   smsCodes  "Send by SMS" on the code screens (false while SMS_PROVIDER_MODE=off,
 *             production: codes go on WhatsApp only).
 *   testSite  the "TEST SITE" banner's words (field QA pass, 14 Dec 2026; the same
 *             notice the web consoles already show, B17, 5 Dec), absent on the live
 *             system — never guess one from its absence being anything but "not test".
 * The answer is the same for everyone and changes only with a deploy.
 */
export interface ServerFeatures {
  smsCodes?: boolean;
  cardPayments?: boolean;
  testSite?: TestSiteNotice;
}

export const serverFeaturesKey = ['server-features'] as const;

export function useServerFeatures() {
  const api = useApi();
  return useQuery({
    queryKey: serverFeaturesKey,
    queryFn: () => api.get<ServerFeatures>('/health', { auth: false }),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/**
 * "Send by SMS" is shown once the server said SMS is on. Hidden while it is still
 * asking (production never flashes it); shown if the answer could not be read
 * (no signal, an older server): the server then answers "SMS is not available" itself.
 */
export function useSmsCodes(): boolean {
  const features = useServerFeatures();
  if (features.isSuccess) return features.data?.smsCodes !== false;
  return features.isError;
}

/** Renders its children (a "Send by SMS" button) only while SMS codes can be sent. */
export function WhenSmsCodes({ children }: { children: ReactNode }) {
  return useSmsCodes() ? <>{children}</> : null;
}

/** The "TEST SITE" notice, or null while loading, with no signal, or on the live system. */
export function useTestSiteNotice(): TestSiteNotice | null {
  const features = useServerFeatures();
  return features.data?.testSite ?? null;
}
