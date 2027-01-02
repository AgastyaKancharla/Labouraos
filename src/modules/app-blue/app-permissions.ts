import { createHash } from 'node:crypto';
import { APP_NOTICE_VERSION } from './app-legal.keys';
import {
  APP_PERMISSION_LANGUAGES, BUSINESS_PERMISSION_WORDS, JOB_SEEKER_PERMISSION_WORDS, type AppPermissionLanguage, type PermissionWords,
} from './content/permission-words';

/**
 * The permissions of the new Laboura app (switch app_staged_permissions), each asked at its own moment. What the rest of the
 * software obeys stays the Consent table: every permission here stands for purposes that exist already, so matching and sharing
 * respect it exactly as they respect the consent page of a staff link.
 */
export type PermissionSubject = 'job_seeker' | 'business';
export const APP_PERMISSIONS = ['account', 'profile', 'id_check', 'calls', 'offers'] as const;
export type AppPermission = (typeof APP_PERMISSIONS)[number];

export interface PermissionRule {
  permission: AppPermission;
  /** Consent.purpose rows this permission writes. */
  purposes: readonly string[];
  /** When the app asks. */
  moment: 'start' | 'profile_ready' | 'before_payment' | 'first_call' | 'settings';
  /** Free choice: saying no, or taking it back, changes nothing else. */
  freeChoice: boolean;
}

/**
 * "Record calls" in the app has its own purpose. The staff software reads `call_recording`: a withdrawn row of that one stops
 * every staff call to the person (call.service.ts), pauses a job seeker and ends a refund, and none of that may come from this
 * free choice. It decides only the calls the app itself makes (§30.6).
 */
export const APP_CALL_RECORDING = 'app_call_recording';

export const PERMISSION_RULES: Record<PermissionSubject, readonly PermissionRule[]> = {
  job_seeker: [
    { permission: 'account', purposes: ['job_matching', 'job_updates'], moment: 'start', freeChoice: false },
    { permission: 'profile', purposes: ['profile_sharing'], moment: 'profile_ready', freeChoice: false },
    { permission: 'id_check', purposes: ['aadhaar_verification'], moment: 'before_payment', freeChoice: false },
    { permission: 'calls', purposes: [APP_CALL_RECORDING], moment: 'first_call', freeChoice: true },
    { permission: 'offers', purposes: ['promotions'], moment: 'settings', freeChoice: true },
  ],
  business: [
    { permission: 'account', purposes: ['business_matching'], moment: 'start', freeChoice: false },
    { permission: 'profile', purposes: ['business_profile_sharing'], moment: 'profile_ready', freeChoice: false },
    { permission: 'calls', purposes: [APP_CALL_RECORDING], moment: 'first_call', freeChoice: true },
    { permission: 'offers', purposes: ['promotions'], moment: 'settings', freeChoice: true },
  ],
};

export function ruleOf(subject: PermissionSubject, permission: unknown): PermissionRule | null {
  return PERMISSION_RULES[subject].find((rule) => rule.permission === permission) ?? null;
}

export interface ShownPermission extends PermissionWords {
  /** The language the words are really in: English where a translation is missing. */
  language: AppPermissionLanguage;
  /** Sent back with the answer, so what is kept is what was on the screen. */
  textHash: string;
  /** The whole text that is kept. */
  words: string;
}

export function permissionLanguage(value: unknown): AppPermissionLanguage {
  return (APP_PERMISSION_LANGUAGES as readonly unknown[]).includes(value) ? (value as AppPermissionLanguage) : 'en';
}

export function permissionText(subject: PermissionSubject, permission: AppPermission, wanted: unknown): ShownPermission | null {
  const all = (subject === 'job_seeker' ? JOB_SEEKER_PERMISSION_WORDS : BUSINESS_PERMISSION_WORDS) as Record<string, Partial<Record<AppPermissionLanguage, PermissionWords>> | undefined>;
  const byLanguage = all[permission];
  if (!byLanguage?.en) return null;
  const asked = permissionLanguage(wanted);
  const language = byLanguage[asked] ? asked : 'en';
  const text = byLanguage[language]!;
  const words = `${text.title}\n${text.uses}\n${text.why}`;
  return { ...text, language, words, textHash: createHash('sha256').update(`${APP_NOTICE_VERSION}|${subject}|${permission}|${language}|${words}`, 'utf8').digest('hex') };
}

/** The shown text with this hash, in whichever language it was. */
export function permissionTextByHash(subject: PermissionSubject, permission: AppPermission, hash: unknown): ShownPermission | null {
  for (const language of APP_PERMISSION_LANGUAGES) {
    const text = permissionText(subject, permission, language);
    if (text && text.textHash === hash) return text;
  }
  return null;
}
