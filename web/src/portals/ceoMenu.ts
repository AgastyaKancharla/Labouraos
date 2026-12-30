import { ceoScreens } from './screens';
import type { SidebarConfig } from './types';

/*
 * The CEO's regrouped menu (owner, 23 Dec 2026; plan "CEO console regroup"): 42 items became 17 in 7 groups
 * (18 since 26 Dec 2026: "Laboura app"; 19 since 29 Dec 2026: "Inyora").
 * The CEO's menu (the switch for it was removed on 23 Dec 2026). Nothing is removed: every old page is a tab of one of the
 * 17 items, and every old address still opens (no screen or path changed).
 *
 * A "hub" is one menu item and the tabs behind it. A tab opens one screen (a ScreenDef id of the CEO portal), on one
 * of that screen's own tabs when `tab` is set (?tab=…).
 */
export interface HubTab {
  screen: string;
  label: string;
  /** The screen's own tab (the query string "tab"), for a screen that holds several lists. */
  tab?: string;
  /** Shown only while the server is in test mode. */
  testOnly?: boolean;
}

export interface Hub {
  /** The menu item: a screen id, the first tab. */
  item: string;
  tabs: readonly HubTab[];
  /** The page already shows these tabs itself (Vacancies), so no strip is added above it. */
  noStrip?: boolean;
}

export const CEO_HUBS: readonly Hub[] = [
  { item: 'Main', tabs: [{ screen: 'Main', label: 'Home' }] },
  {
    item: 'C-Reports',
    tabs: [
      { screen: 'C-Reports', label: 'Reports' },
      { screen: 'CO-LeadsToday', label: 'Leads today' },
    ],
  },
  {
    // Owner, 26 Dec 2026: everything about the app in one place, an item of its own.
    item: 'C-AppSignups',
    tabs: [
      { screen: 'C-AppSignups', label: 'App numbers' },
      { screen: 'App-Chats', label: 'App chats' },
      { screen: 'App-SignInHelp', label: 'App sign-in help' },
    ],
  },
  {
    item: 'JobSeekers',
    tabs: [{ screen: 'JobSeekers', label: 'Job seekers' }],
  },
  { item: 'C-Businesses', tabs: [{ screen: 'C-Businesses', label: 'Businesses' }] },
  { item: 'C-Referrals', tabs: [{ screen: 'C-Referrals', label: 'Referral partners' }] },
  {
    item: 'CA-Vacancies',
    noStrip: true,
    tabs: [
      { screen: 'CA-Vacancies', label: 'To fill now' },
      { screen: 'C-Vacancies', label: 'Every vacancy (register)' },
    ],
  },
  { item: 'CA-Matches', tabs: [{ screen: 'CA-Matches', label: 'Matches' }] },
  {
    item: 'C-Interviews',
    tabs: [
      { screen: 'C-Interviews', label: 'Meetings' },
      { screen: 'C-Placements', label: 'Placements' },
    ],
  },
  {
    item: 'C-CallCenter',
    tabs: [
      { screen: 'C-CallCenter', label: 'Summary' },
      { screen: 'C-CallCenter', label: 'Missed calls', tab: 'missed' },
      { screen: 'C-CallCenter', label: 'Recordings to score', tab: 'recordings' },
      { screen: 'C-CallCenter', label: 'Follow-up calls', tab: 'followups' },
      { screen: 'C-CallCenter', label: 'Registered, not paid', tab: 'stuck' },
      { screen: 'CA19-Call', label: 'Dial' },
      { screen: 'IN-FloodBoard', label: 'People waiting' },
    ],
  },
  { item: 'CA18-WhatsApp', tabs: [{ screen: 'CA18-WhatsApp', label: 'WhatsApp' }] },
  // Owner, 29 Dec 2026: the WhatsApp sales bot, with every setting of hers, an item of its own.
  { item: 'C-Inyora', tabs: [{ screen: 'C-Inyora', label: 'Inyora' }] },
  {
    // "Who is doing what": the Attendance live board, first under Team today.
    item: 'C-Att-Live',
    tabs: [
      { screen: 'C-Att-Live', label: 'Who is doing what' },
      { screen: 'Agent-Day', label: 'Agent day' },
      { screen: 'C-Team-Attendance', label: 'Attendance' },
      { screen: 'C-Team-Targets', label: 'Targets' },
    ],
  },
  { item: 'C-FieldOps', tabs: [{ screen: 'C-FieldOps', label: 'Field' }] },
  {
    item: 'C-Team',
    tabs: [
      { screen: 'C-Team', label: 'Staff' },
      { screen: 'C-HrOpenings', label: 'Hiring' },
      { screen: 'C-HrJoiners', label: 'Joiners' },
      { screen: 'C-HrInsurance', label: 'Insurance' },
      { screen: 'C-HrLetters', label: 'HR letters' },
      { screen: 'C-LoginCodes', label: 'Login codes' },
      { screen: 'C-Queues', label: 'Queues' },
      { screen: 'C-CallAgents', label: 'Calling agents' },
    ],
  },
  {
    item: 'C-Quality',
    tabs: [
      { screen: 'C-Quality', label: 'Weekly call picks' },
      { screen: 'C-Audit-Flags', label: 'Flags' },
      { screen: 'C-Complaints', label: 'Complaints' },
    ],
  },
  {
    item: 'C-Payments',
    tabs: [
      { screen: 'C-Payments', label: 'Payments' },
      { screen: 'C-Refunds', label: 'Refund approvals' },
      { screen: 'C-Expenses', label: 'Expenses' },
      { screen: 'C-Team-Settlements', label: 'Settlements' },
      { screen: 'FN-Review', label: 'Month-end review' },
    ],
  },
  {
    item: 'C-Pricing',
    tabs: [
      { screen: 'C-Pricing', label: 'Pricing and policy' },
      { screen: 'CA-Playbook', label: 'Playbook' },
      { screen: 'C-QuickReplies', label: 'Quick replies' },
      { screen: 'C-Privacy', label: 'Consent and privacy' },
    ],
  },
  {
    item: 'C-System',
    tabs: [
      { screen: 'C-System', label: 'System health' },
      { screen: 'C-Audit', label: 'Audit log' },
      { screen: 'C-TestMessages', label: 'Test messages', testOnly: true },
    ],
  },
];

export const ceoSidebarNew: SidebarConfig = {
  subtitle: 'subtitle.ceo',
  sections: [
    {
      label: 'navSection.ceoToday',
      items: [
        { screen: 'Main', label: 'nav.ceoHome', icon: 'commandCenter' },
        { screen: 'C-Reports', label: 'nav.reports', icon: 'reports' },
        { screen: 'C-AppSignups', label: 'nav.ceoApp', icon: 'pipeline', badge: { tone: 'tomato', source: 'app-chats-waiting' } },
      ],
    },
    {
      label: 'navSection.ceoPeople',
      items: [
        { screen: 'JobSeekers', label: 'nav.jobSeekers', icon: 'jobSeekers' },
        { screen: 'C-Businesses', label: 'nav.businesses', icon: 'businesses' },
        { screen: 'C-Referrals', label: 'nav.ceoReferralPartners', icon: 'referrals' },
        { screen: 'CA-Vacancies', label: 'nav.vacancies', icon: 'vacancies' },
        { screen: 'CA-Matches', label: 'screen.CA-Matches', icon: 'pipeline' },
        { screen: 'C-Interviews', label: 'nav.ceoInterviewsPlacements', icon: 'interviews', badge: { tone: 'cyan', source: 'interviews-today' } },
      ],
    },
    {
      label: 'navSection.ceoCalls',
      items: [
        { screen: 'C-CallCenter', label: 'nav.ceoCalls', icon: 'callCenter', badge: { tone: 'gold', source: 'callbacks-waiting' } },
        { screen: 'CA18-WhatsApp', label: 'nav.ceoWhatsApp', icon: 'chat', badge: { tone: 'tomato', source: 'whatsapp-waiting' } },
        { screen: 'C-Inyora', label: 'nav.ceoInyora', icon: 'inyora' },
      ],
    },
    {
      label: 'navSection.ceoTeam',
      items: [
        { screen: 'C-Att-Live', label: 'nav.ceoTeamToday', icon: 'attendance' },
        { screen: 'C-FieldOps', label: 'nav.ceoField', icon: 'fieldOps' },
        { screen: 'C-Team', label: 'nav.ceoStaff', icon: 'teamAndAccess', badge: { tone: 'gold', source: 'login-codes' } },
      ],
    },
    {
      label: 'navSection.ceoQuality',
      items: [{ screen: 'C-Quality', label: 'nav.ceoQualityItem', icon: 'listenToCalls', badge: { tone: 'tomato', source: 'review-flags' } }],
    },
    {
      label: 'navSection.ceoMoney',
      items: [{ screen: 'C-Payments', label: 'nav.ceoMoney', icon: 'payments', badge: { tone: 'tomato', source: 'refunds-due' } }],
    },
    {
      label: 'navSection.ceoSetup',
      items: [
        { screen: 'C-Pricing', label: 'nav.ceoPrices', icon: 'pricingAndPolicy' },
        { screen: 'C-System', label: 'nav.ceoSystem', icon: 'systemHealth' },
      ],
    },
  ],
  // Phone bottom bar (owner): Home / People / Calls / Team, then "More" opens the full menu.
  bottomBar: [
    { screen: 'Main', label: 'nav.ceoHome', icon: 'commandCenter' },
    { screen: 'JobSeekers', label: 'nav.ceoPeopleBar', icon: 'jobSeekers' },
    { screen: 'C-CallCenter', label: 'nav.ceoCallsBar', icon: 'callCenter', badge: 'callbacks-waiting' },
    { screen: 'C-Att-Live', label: 'nav.ceoTeamBar', icon: 'teamAndAccess' },
  ],
  resolveActive: (pathname) => hubForPath(pathname)?.hub.item ?? null,
};

/** Fixed part of a screen path: 'attendance/:staffId' → 'attendance'. */
function fixedPart(path: string): string {
  return path.split('/:')[0] ?? '';
}

/**
 * Which hub (and which of its tabs) an address belongs to: the tab whose screen path is the longest start of the
 * address, so attendance/live is "Who is doing what" while attendance/AG1 stays under "Attendance". `screens` is
 * the CEO portal's screen list (id → path); tests may pass their own.
 */
export function hubForPath(
  pathname: string,
  screens: ReadonlyArray<{ id: string; path: string }> = ceoScreens,
  search = '',
): { hub: Hub; tab: HubTab } | null {
  const rel = pathname.replace(/^\/ceo\/?/, '').replace(/\/+$/, '');
  const params = new URLSearchParams(search);
  let best: { hub: Hub; tab: HubTab; len: number; exact: number } | null = null;
  for (const hub of CEO_HUBS) {
    for (const tab of hub.tabs) {
      const def = screens.find((s) => s.id === tab.screen);
      if (!def) continue;
      const fixed = fixedPart(def.path);
      const hit = fixed === '' ? rel === '' : rel === fixed || rel.startsWith(`${fixed}/`);
      if (!hit) continue;
      // A screen with several tabs of its own: the one named in the address wins; none named lights the first.
      const wanted = tab.tab ? params.get('tab') === tab.tab : !hub.tabs.some((o) => o.screen === tab.screen && o.tab && o.tab === params.get('tab'));
      const len = fixed.length;
      if (!best || len > best.len || (len === best.len && wanted && !best.exact)) best = { hub, tab, len, exact: wanted ? 1 : 0 };
    }
  }
  return best ? { hub: best.hub, tab: best.tab } : null;
}
