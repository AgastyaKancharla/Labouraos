import { useConfig } from '../state/session';
import type { AppConfig, CompanyDetails, SupportContact } from '@/api/types';
import { problemOf, type Problem } from './core';

/**
 * How a person proves the number: `code`: a WhatsApp code each time. `code_then_pin`: a code once, then a PIN they make.
 * `pin`: a PIN only. Null while it is not known.
 */
export type SignInWay = 'code' | 'code_then_pin' | 'pin';

export interface Flags {
  signIn: SignInWay | null;
  /** The old server mode where a sign-up needs its own code. */
  registerNeedsCode: boolean;
  jobs: boolean;
  meetings: boolean;
  pay: boolean;
  chat: boolean;
  shopSearch: boolean;
  workerLeft: boolean;
  sendLead: boolean;
  payToApply: boolean;
  blurredPhotos: boolean;
  stagedPermissions: boolean;
  appTerms: boolean;
  appCalls: boolean;
  appRequests: boolean;
}

/** The server's switches. What is missing is off. */
export function flagsOf(c: AppConfig | null | undefined): Flags {
  const pinMode = c?.signInMode === 'pin';
  return {
    signIn: !c ? null : c.codeSignIn === true || !pinMode ? 'code' : c.pinNeedsCode === true ? 'code_then_pin' : 'pin',
    registerNeedsCode: c !== null && c !== undefined && !pinMode,
    jobs: c?.jobsAndPeople === true,
    meetings: c?.appInterviews === true,
    pay: c?.appPayments === true && process.env.EXPO_PUBLIC_V2_PAY !== '0',
    chat: c?.chat === true,
    shopSearch: c?.shopSearch === true,
    workerLeft: c?.workerLeftReports === true,
    sendLead: c?.referralLeads === true,
    payToApply: c?.payToApply === true,
    blurredPhotos: c?.blurredPhotos === true,
    stagedPermissions: c?.stagedPermissions === true,
    appTerms: c?.appTerms === true,
    appCalls: c?.appCalls === true,
    appRequests: c?.appRequests === true,
  };
}

export interface FlagsNow {
  flags: Flags;
  /** False until GET /config answered: then no switch says anything yet. */
  ready: boolean;
  error: Problem | null;
  retry: () => void;
  support: SupportContact | null;
  company: CompanyDetails | null;
  map: AppConfig['map'];
}

export function useFlags(): FlagsNow {
  const { config, ready, error, retry, support, company, map } = useConfig();
  return { flags: flagsOf(config), ready, error: !ready && error ? problemOf(error) : null, retry, support, company, map };
}

/** A switch for `toLoad`: null while the config is on its way, so nothing says "not open" too early. When it cannot be read, the call itself is asked. */
export const switchOf = (now: FlagsNow, name: 'jobs' | 'meetings' | 'chat' | 'workerLeft' | 'sendLead'): boolean | null => (now.ready ? now.flags[name] : now.error ? true : null);
