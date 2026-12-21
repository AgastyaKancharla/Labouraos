import type { MessageKey } from '../i18n/en';
import type { NavIconName } from './navIcons';

/** Nav badge colours used by the designs. */
export type BadgeTone = 'tomato' | 'gold' | 'cyan';

/**
 * Where a nav badge's number comes from. Fetchers live in portals/badges.ts;
 * a source without a fetcher shows no badge until a screen agent adds one.
 */
export type BadgeSource =
  | 'login-codes'
  | 'review-flags'
  | 'refunds-due'
  | 'finance-refunds-open'
  | 'interviews-today'
  | 'callbacks-waiting'
  | 'requests-open'
  | 'calls-to-review'
  | 'registrations-to-check'
  | 'visit-proof-to-check'
  | 'bank-credits-unmatched'
  | 'invoices-unpaid'
  | 'payouts-due'
  | 'expenses-to-approve'
  | 'whatsapp-waiting'
  | 'app-chat-unread'
  | 'my-quality-new';

export interface NavItemDef {
  /** Design id of the screen the item opens (a ScreenDef id in the same portal). */
  screen: string;
  label: MessageKey;
  icon: NavIconName;
  /** `hint`: what the number counts, read by screen readers and shown on hover. */
  badge?: { tone: BadgeTone; source: BadgeSource; hint?: string };
  /** Shown only while the server is in test mode (GET /ceo/test-messages/status). */
  testOnly?: boolean;
  /** Shown only to a call agent on this call lane (set by the CEO, read from GET /call-work/home). No lane and the other lane do not see it. */
  onlyForLane?: 'matchmaker';
  /** Other screens (ScreenDef ids) whose pages also light this item (owner, 20 Dec 2026: one "Vacancies" item for two tabs). */
  alsoActiveFor?: string[];
}

export interface NavSectionDef {
  label: MessageKey;
  items: NavItemDef[];
}

export interface SidebarConfig {
  subtitle: MessageKey;
  sections: NavSectionDef[];
}

export interface ScreenDef {
  /** Design file name without .dc.html — also the screen's folder name. */
  id: string;
  /** Route path relative to the portal root ('' = the portal home). */
  path: string;
  title: MessageKey;
  /** Other designs of the same screen in other states. */
  variants?: readonly string[];
}
