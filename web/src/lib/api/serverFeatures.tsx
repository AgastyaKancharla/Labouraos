import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './client';

/**
 * What this server may offer (GET /health, public, no personal data):
 *   smsCodes      "Send by SMS" on the code screens (false while SMS_PROVIDER_MODE=off,
 *                 production: codes go on WhatsApp only);
 *   cardPayments  "Pay by card" (false while no card gateway is set up).
 * The answer is the same for everyone and changes only with a deploy.
 */
export interface ServerFeatures {
  smsCodes?: boolean;
  cardPayments?: boolean;
}

export const serverFeaturesKey = ['server-features'] as const;

export function useServerFeatures() {
  return useQuery({
    queryKey: serverFeaturesKey,
    queryFn: () => api.get<ServerFeatures>('/health', { auth: false }),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/**
 * "Send by SMS" is shown once the server said SMS is on. Hidden while it is still
 * asking (so production never flashes it); shown if the answer could not be read
 * (an older server): the server then answers "SMS is not available" itself.
 */
export function useSmsCodes(): boolean {
  const features = useServerFeatures();
  if (features.isSuccess) return features.data?.smsCodes !== false;
  return features.isError;
}

/** Renders its children (the "Send by SMS" button) only while SMS codes can be sent. */
export function WhenSmsCodes({ children }: { children: ReactNode }) {
  return useSmsCodes() ? <>{children}</> : null;
}
