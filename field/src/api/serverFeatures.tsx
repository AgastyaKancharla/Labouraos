import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from './ApiProvider';

/**
 * What this server may offer (GET /health, public, no personal data):
 *   smsCodes  "Send by SMS" on the code screens (false while SMS_PROVIDER_MODE=off,
 *             production: codes go on WhatsApp only).
 *   noCodeProof  NO_CODE_PROOF is on (13 Dec 2026): a number is proved by a WhatsApp "Hi", not a
 *             code. `noCodeGates` lists the gates that use it (agent_form, link_page, agreement,
 *             vacancy, partner); empty or absent means all. Both are present only while it is on;
 *             a missing field means off and every code screen is as before.
 *   whatsappNumber  Laboura's WhatsApp number (91 and 10 digits), when it is set.
 * The answer is the same for everyone and changes only with a deploy.
 */
export interface ServerFeatures {
  smsCodes?: boolean;
  cardPayments?: boolean;
  noCodeProof?: boolean;
  noCodeGates?: string[];
  whatsappNumber?: string;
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

export type NoCodeGate = 'agent_form' | 'link_page' | 'agreement' | 'vacancy' | 'partner';

/**
 * True only when the server said NO_CODE_PROOF is on for this gate. While the answer is loading, or
 * could not be read (no signal, an older server), it is false: the code screens show as before.
 * Without a gate (a screen that does not take part) it is always false.
 */
export function useNoCodeProof(gate?: NoCodeGate): boolean {
  const features = useServerFeatures();
  if (!gate || !features.isSuccess || features.data?.noCodeProof !== true) return false;
  const gates = features.data.noCodeGates;
  return !gates || gates.length === 0 || gates.includes(gate);
}
