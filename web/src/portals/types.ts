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
  | 'app-chats-waiting'
  | 'my-quality-new'
  // Team Lead redesign (owner, 21 Dec 2026): everything waiting for the Team Lead's decision, added up.
  | 'tl-approvals';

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
  /** Small links above the signed-in person's name (their own pages: My quality, Playbook, attendance, payslip). */
  personal?: Array<{ screen: string; label: MessageKey }>;
  /** Phone only: the items of the bottom bar (the last button, "More", opens the full menu). */
  bottomBar?: Array<{ screen: string; label: MessageKey; icon: NavIconName; badge?: BadgeSource }>;
  /** The CEO's regrouped menu: which item (a screen id) lights for this address, so one page never lights two items. */
  resolveActive?: (pathname: string) => string | null;
}

export interface ScreenDef {
  /** Design file name without .dc.html — also the screen's folder name. */
  id: string;
  /** Route path relative to the portal root ('' = the portal home). */
  path: string;
  title: MessageKey;
  /** Other designs of the same screen in other states. */
  variants?: readonly string[];
  /**
   * The page moved: this address now opens another screen (optionally on one of its tabs), keeping the query string,
   * so old bookmarks, bell links and `screenPath(…)` links still work (Team Lead redesign, 21 Dec 2026).
   */
  redirectTo?: { screen: string; tab?: string };
}
