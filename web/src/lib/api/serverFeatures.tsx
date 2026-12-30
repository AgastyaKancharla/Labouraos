import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './client';

/**
 * What this server may offer (GET /health, public, no personal data):
 *   smsCodes      "Send by SMS" on the code screens (false while SMS_PROVIDER_MODE=off,
 *                 production: codes go on WhatsApp only);
 *   cardPayments  "Pay by card" (false while no card gateway is set up).
 *   noCodeProof   NO_CODE_PROOF is on (13 Dec 2026): a number is proved by a WhatsApp "Hi" or the
 *                 agent's own answered call, not by a code. Absent or false means every code
 *                 screen is exactly as before. `noCodeGates` (optional) lists the gates that use
 *                 it (agent_form, link_page, agreement, vacancy, partner); absent means all. Both are
 *                 present only while the setting is on.
 * The answer is the same for everyone and changes only with a deploy.
 */
export interface ServerFeatures {
  smsCodes?: boolean;
  cardPayments?: boolean;
  noCodeProof?: boolean;
  noCodeGates?: string[];
  /** false (NUMBER_CHECK=off, 17 Dec 2026): no number check at all; the forms hide it and save straight away. */
  numberCheck?: boolean;
  /** true (BUSINESS_QUICK_ONBOARDING=on, 19 Dec 2026): a business saved by staff needs no documents and its form's vacancies open at once. */
  quickOnboarding?: boolean;
  /** true while GOOGLE_PLACES_API_KEY is set (20 Dec 2026): the business forms offer "Find on Google". Absent = off. */
  googlePlaces?: boolean;
  /** false (FEE_PLAN_AT_SELECTION off, from builder S1): hide the third fee plan. Absent = shown. */
  feePlanAtSelection?: boolean;
  /** false (BUSINESS_CHECK_REQUIRED off, 27 Dec 2026): no business is checked; the check words are hidden. */
  businessCheckRequired?: boolean;
  /** Laboura's WhatsApp number (91 and 10 digits) for "Send Hi"; absent when it is not set. */
  whatsappNumber?: string;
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

export type NoCodeGate = 'agent_form' | 'link_page' | 'agreement' | 'vacancy' | 'partner';

/**
 * True only when the server said NO_CODE_PROOF is on for this gate. While the answer is loading, or
 * if it could not be read (an older server), it is false: the code screens show exactly as before.
 */
export function useNoCodeProof(gate: NoCodeGate): boolean {
  const features = useServerFeatures();
  if (!features.isSuccess || features.data?.noCodeProof !== true) return false;
  const gates = features.data.noCodeGates;
  return !gates || gates.length === 0 || gates.includes(gate);
}

/**
 * True when the server said there is no number check at all (NUMBER_CHECK=off with NO_CODE_PROOF on, owner 17 Dec 2026):
 * the agent forms hide "Check the mobile number" and save straight away; no code is asked either.
 */
export function useNoNumberCheck(): boolean {
  const features = useServerFeatures();
  return features.isSuccess && features.data?.noCodeProof === true && features.data?.numberCheck === false;
}

/** True when the server said quick business onboarding is on (19 Dec 2026); false while loading or on an older server. */
export function useQuickOnboarding(): boolean {
  const features = useServerFeatures();
  return features.isSuccess && features.data?.quickOnboarding === true;
}

/** True when the server said Google business search is on (a key is set). False while loading, on an older server or when off. */
export function useGooglePlaces(): boolean {
  const features = useServerFeatures();
  return features.isSuccess && features.data?.googlePlaces === true;
}

/**
 * The third fee plan "15% at selection (nothing now)" is shown unless the server says it is switched off
 * (`feePlanAtSelection: false`). A missing flag (an older server, or still loading) counts as shown.
 */
export function useFeePlanAtSelection(): boolean {
  const features = useServerFeatures();
  return !(features.isSuccess && features.data?.feePlanAtSelection === false);
}

/**
 * Owner, 27 Dec 2026: false only when the server said no business is checked (`businessCheckRequired: false`); the screens then
 * hide the check words. A missing flag (an older server, or still loading) counts as required, so the old words show.
 */
export function useBusinessCheckRequired(): boolean {
  const features = useServerFeatures();
  return !(features.isSuccess && features.data?.businessCheckRequired === false);
}
