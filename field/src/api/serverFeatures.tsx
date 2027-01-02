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
 *   noCodeProof  NO_CODE_PROOF is on (13 Dec 2026): a number is proved by a WhatsApp "Hi", not a
 *             code. `noCodeGates` lists the gates that use it (agent_form, link_page, agreement,
 *             vacancy, partner); empty or absent means all. Both are present only while it is on;
 *             a missing field means off and every code screen is as before.
 *   whatsappNumber  Laboura's WhatsApp number (91 and 10 digits), when it is set.
 *   testSite  the "TEST SITE" banner's words (field QA pass, 14 Dec 2026; the same
 *             notice the web consoles already show, B17, 5 Dec), absent on the live
 *             system — never guess one from its absence being anything but "not test".
 * The answer is the same for everyone and changes only with a deploy.
 */
export interface ServerFeatures {
  smsCodes?: boolean;
  cardPayments?: boolean;
  noCodeProof?: boolean;
  noCodeGates?: string[];
  /** False when NUMBER_CHECK=off (owner, 17 Dec 2026): no code and no proof anywhere; the typed number is saved. */
  numberCheck?: boolean;
  /** true while GOOGLE_PLACES_API_KEY is set (20 Dec 2026): "Find the business on Google". Absent = off. */
  googlePlaces?: boolean;
  /** false: the third fee plan is switched off on the server. Absent = shown. */
  feePlanAtSelection?: boolean;
  /** false (BUSINESS_CHECK_REQUIRED off, 27 Dec 2026): no business is checked; the check words are hidden. */
  businessCheckRequired?: boolean;
  /** true while BUSINESS_QUICK_ONBOARDING=on (19 and 21 Dec 2026): vacancies staff save or change are open at once. */
  quickOnboarding?: boolean;
  whatsappNumber?: string;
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

/**
 * Owner, 17 Dec 2026 ("wherever we are onboarding job seekers, businesses, referral partners, the OTP should be off"):
 * true when the server said NUMBER_CHECK=off for the agent forms. The forms then take the typed mobile as it is: no
 * Send OTP, no WhatsApp "Hi", nothing to wait for. False while loading or unread, so the checks show as before.
 */
export function useNoNumberCheck(): boolean {
  const features = useServerFeatures();
  const agentForms = useNoCodeProof('agent_form');
  return agentForms && features.data?.numberCheck === false;
}

/** The "TEST SITE" notice, or null while loading, with no signal, or on the live system. */
export function useTestSiteNotice(): TestSiteNotice | null {
  const features = useServerFeatures();
  return features.data?.testSite ?? null;
}

/** True when the server said Google business search is on. False while loading, with no signal, on an older server or when off. */
export function useGooglePlaces(): boolean {
  const features = useServerFeatures();
  return features.isSuccess && features.data?.googlePlaces === true;
}

/** The third fee plan is shown unless the server says it is switched off (a missing flag counts as shown). */
export function useFeePlanAtSelection(): boolean {
  const features = useServerFeatures();
  return !(features.isSuccess && features.data?.feePlanAtSelection === false);
}

/**
 * True when the server said quick onboarding is on (owner, 19 and 21 Dec 2026): a vacancy the agent saves or changes is
 * open at once, no owner code. False while loading, with no signal or on an older server: the old words show, and the
 * screen after Save still follows what the server answered.
 */
export function useQuickOnboarding(): boolean {
  const features = useServerFeatures();
  return features.isSuccess && features.data?.quickOnboarding === true;
}

/**
 * Owner, 27 Dec 2026: false only when the server said no business is checked (`businessCheckRequired: false`); the screens then
 * hide the check words. A missing flag (an older server, or still loading) counts as required, so the old words show.
 */
export function useBusinessCheckRequired(): boolean {
  const features = useServerFeatures();
  return !(features.isSuccess && features.data?.businessCheckRequired === false);
}
