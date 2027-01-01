import { whatsappDisplayNumber } from '../number-proof/no-code-proof';

/**
 * Shared names for the customer app (job seekers, businesses and referral
 * partners signing in to the Laboura app). One place, so the customer
 * sign-in, the app's APIs, notifications and the back office agree.
 * Customer app proposal (confirmed 14 Nov), sections 2 to 5 and C1-C24.
 */

/** Every customer API lives under this path. Staff routes never do. */
export const CUSTOMER_API_PREFIX = 'customer-api/v1';

/** The JWT audience and issuer of a customer access token (never on a staff token). */
export const CUSTOMER_TOKEN_AUDIENCE = 'laboura-customer';
export const CUSTOMER_TOKEN_ISSUER = 'laboura';
/** The `realm` claim every customer access token carries. */
export const CUSTOMER_TOKEN_REALM = 'customer';

export const CUSTOMER_PROFILE_KINDS = ['job_seeker', 'business', 'referral'] as const;
export type CustomerProfileKind = (typeof CUSTOMER_PROFILE_KINDS)[number];

/** Business profile roles (proposal 2.2). Job seeker and referral profiles are `self`. */
export const CUSTOMER_BUSINESS_ROLES = ['owner', 'manager', 'hr', 'supervisor'] as const;

/** English only (Master Guide rev 193): the app and its notifications are in English. */
export const CUSTOMER_LANGUAGES = ['en'] as const;

/** Sign-up tracker stages (proposal 4.1). */
export const SIGNUP_STAGES = ['A', 'B', 'C', 'D', 'E', 'done'] as const;
export type SignupStage = (typeof SIGNUP_STAGES)[number];

export const SIGNUP_OUTCOMES = ['open', 'self', 'assisted', 'gave_up', 'no_response'] as const;

/** CallTask.kind for "help finish an app sign-up" (C4). */
export const CALL_TASK_KIND_SIGNUP_HELP = 'signup_help';

/** VisitAssignment.purpose for a business that signed up in the app. */
export const VISIT_PURPOSE_BUSINESS_SIGNUP = 'business_signup';

/** "How they heard about Laboura" value for app sign-ups (C3). */
export const HEARD_FROM_LABOURA_APP = 'laboura_app';

/** MessageLog.channel values added by the app. Never counted as contact attempts (C17). */
export const CUSTOMER_MESSAGE_CHANNELS = ['push', 'in_app'] as const;

/** Inbox categories = the three notification switches (proposal 5.4). */
export const CUSTOMER_NOTIFICATION_CATEGORIES = ['service', 'job_updates', 'promotions'] as const;

/** Customer sessions last 90 days, renewed on use (C16). */
export const CUSTOMER_SESSION_DAYS = 90;
/** Access tokens are short; the app renews them with the refresh token. */
export const CUSTOMER_ACCESS_TOKEN_MINUTES = 15;
/** A fresh OTP for a sensitive action is good for this long, once. */
export const CUSTOMER_STEP_UP_MINUTES = 5;

/** Sensitive actions that always need a fresh OTP (proposal 3, point 5). */
export const CUSTOMER_STEP_UP_PURPOSES = [
  'delete_account',
  'payout_details',
  'sign_agreement',
  'interview_result',
  'confirm_vacancy',
  /** Accepting an updated version of the terms (rev 176, re-consent). */
  'accept_terms',
  /** Registering a profile: the code goes in the registration body (existing services consume it). */
  'register',
  /** Changing the account's mobile (owner, 6 Dec 2026): a code to the CURRENT number, then one to the new number. */
  'change_phone',
  /** Taking a permission back or giving it again (Me → Privacy → My permissions, 26 Dec 2026). */
  'permissions',
] as const;
export type CustomerStepUpPurpose = (typeof CUSTOMER_STEP_UP_PURPOSES)[number];

/**
 * The form is switched on only when the office session can pick the leads up
 * (a call list): CUSTOMER_REFERRAL_LEADS=on on the server. Until then the app
 * hides it and the server refuses it.
 */
export function referralLeadsOpen(): boolean {
  return process.env.CUSTOMER_REFERRAL_LEADS?.trim().toLowerCase() === 'on';
}

/**
 * Businesses' "a worker left" report (contract 8.2) is switched on only when
 * the office software shows the reports and counts their time for the 7-day
 * rule: CUSTOMER_WORKER_LEFT_REPORTS=on on the server.
 */
export function workerLeftReportsOpen(): boolean {
  return process.env.CUSTOMER_WORKER_LEFT_REPORTS?.trim().toLowerCase() === 'on';
}

/**
 * "Contact Laboura" in the app (owner, 7 Dec 2026): the support phone number and email the app
 * shows, from SUPPORT_PHONE / SUPPORT_EMAIL on the server. Checked loosely: a value that does not
 * look like a phone number (8–15 digits, with an optional leading +, spaces or dashes) or an email
 * is treated as unset (null), so the app never shows a broken contact.
 */
/** Read by name so the setting-names check sees them. */
const SUPPORT_SETTINGS = { phone: 'SUPPORT_PHONE', email: 'SUPPORT_EMAIL' } as const;

export function supportContact(env: NodeJS.ProcessEnv = process.env): { phone: string | null; email: string | null; whatsapp: string | null } {
  const phone = env[SUPPORT_SETTINGS.phone]?.trim() ?? '';
  const email = env[SUPPORT_SETTINGS.email]?.trim() ?? '';
  const digits = phone.replace(/[\s-]/g, '');
  return {
    phone: /^\+?\d{8,15}$/.test(digits) ? phone.replace(/\s+/g, ' ') : null,
    email: email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    /**
     * Contact us (owner, 21 Dec 2026): Laboura's WhatsApp number for "Chat on WhatsApp", the same public
     * WHATSAPP_DISPLAY_NUMBER the link pages use (91 and 10 digits), or null when it is not set. The chat
     * lands in the office WhatsApp inbox like any other.
     */
    whatsapp: whatsappDisplayNumber(env),
  };
}

/** The owner's own choice of map (MAP_TILES_URL) wins over Google's. */
export const ownMapTiles = (): boolean => Boolean(process.env.MAP_TILES_URL?.trim());

/** Where the app gets a picture of Google's map from: this server, which keeps the key. */
export const GOOGLE_TILE_PATH = 'map-tiles';

/** The map pictures of the app: https only, with {z}, {x} and {y}; anything else falls back to OpenStreetMap. */
export function mapTiles(): { tiles: string; credit: string } {
  const own = process.env.MAP_TILES_URL?.trim() ?? '';
  const ok = /^https:\/\/\S+$/.test(own) && ['{z}', '{x}', '{y}'].every((part) => own.includes(part));
  return ok ? { tiles: own, credit: process.env.MAP_TILES_CREDIT?.trim() || '© OpenStreetMap contributors' } : { tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', credit: '© OpenStreetMap contributors' };
}
