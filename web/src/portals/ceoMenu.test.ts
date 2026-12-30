import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { findScreenModulePath } from '../screens/registry';
import { CEO_HUBS, ceoSidebarNew, hubForPath } from './ceoMenu';
import { portalByKey, screenPath } from './index';
import { ceoSidebar } from './sidebars';

/** CEO console regroup (owner, 23 Dec 2026): 17 items in 7 groups (the switch ceo_new_menu was removed); nothing removed. */
const ceo = portalByKey('ceo');

// The CEO's menu as it was before the regroup (screen ids, in order). Kept so the old menu definition cannot drift.
const OLD_MENU: Array<[string, string[]]> = [
  ['navSection.overview', ['Main', 'C-Att-Live', 'Agent-Day', 'C-Reports']],
  ['navSection.pipeline', ['JobSeekers', 'C-Referrals', 'C-Businesses', 'C-AppSignups', 'CA-Vacancies', 'CA-Matches', 'C-Interviews', 'C-Placements']],
  ['navSection.money', ['C-Payments', 'C-Refunds', 'C-Expenses', 'C-Team-Settlements', 'FN-Review', 'C-Pricing']],
  ['navSection.operations', ['C-CallCenter', 'CA18-WhatsApp', 'CA19-Call', 'C-FieldOps', 'C-Team-Attendance', 'C-Team-Targets', 'C-Quality']],
  ['navSection.admin', ['C-Team', 'C-HrOpenings', 'C-HrJoiners', 'C-HrInsurance', 'C-LoginCodes', 'C-Queues', 'C-CallAgents', 'C-Audit-Flags', 'C-Complaints', 'CA-Playbook', 'CO-LeadsToday', 'IN-FloodBoard', 'C-QuickReplies', 'C-Privacy', 'C-HrLetters', 'C-System', 'C-TestMessages', 'C-Audit']],
];

describe('CEO menu as before the regroup (kept, no longer shown)', () => {
  it('is exactly the menu from before the regroup', () => {
    expect(ceo.sidebar).toBe(ceoSidebar);
    expect(ceoSidebar.sections.map((s) => [s.label, s.items.map((i) => i.screen)])).toEqual(OLD_MENU);
    expect(ceoSidebar.bottomBar).toBeUndefined();
    expect(ceoSidebar.resolveActive).toBeUndefined();
  });
});

describe('CEO menu now', () => {
  const groups = ceoSidebarNew.sections.map((s) => ({ label: en[s.label], screens: s.items.map((i) => i.screen), names: s.items.map((i) => en[i.label]) }));

  it('has 7 groups in order', () => {
    expect(groups.map((g) => g.label)).toEqual(['Today', 'People and jobs', 'Calls and chats', 'Team', 'Quality', 'Money', 'Setup']);
  });

  it('has exactly 19 items, each once, with the agreed names', () => {
    expect(groups.map((g) => g.names)).toEqual([
      ['Home', 'Reports', 'Laboura app'],
      ['Job Seekers', 'Businesses', 'Referral partners', 'Vacancies', en['screen.CA-Matches'], 'Meetings and placements'],
      ['Calls', 'WhatsApp', 'Inyora'],
      ['Team today', 'Field', 'Staff and access'],
      ['Quality'],
      ['Money'],
      ['Prices and rules', 'System'],
    ]);
    const all = groups.flatMap((g) => g.screens);
    expect(all).toHaveLength(19);
    expect(new Set(all).size).toBe(19);
    const known = ceo.screens.map((s) => s.id);
    for (const id of all) expect(known).toContain(id);
  });

  it('Who is doing what (the live board) is the first tab under Team today', () => {
    const hub = CEO_HUBS.find((h) => h.item === 'C-Att-Live')!;
    expect(hub.tabs[0]).toMatchObject({ screen: 'C-Att-Live', label: 'Who is doing what' });
  });

  it('Calls has the six tabs the owner named', () => {
    const labels = CEO_HUBS.find((h) => h.item === 'C-CallCenter')!.tabs.map((t) => t.label);
    for (const wanted of ['Summary', 'Missed calls', 'Recordings to score', 'Follow-up calls', 'Dial', 'People waiting']) expect(labels).toContain(wanted);
  });

  it('everything about the app is one item, with App sign-in help beside it (owner, 26 Dec 2026)', () => {
    expect(CEO_HUBS.find((h) => h.item === 'C-AppSignups')!.tabs.map((t) => t.label)).toEqual(['App numbers', 'App chats', 'App sign-in help']);
  });

  it('Inyora is right under WhatsApp, with an address of its own, for the CEO only (owner, 29 Dec 2026)', () => {
    expect(screenPath(ceo, 'C-Inyora')).toBe('/ceo/inyora');
    expect(findScreenModulePath('ceo', 'C-Inyora')).toBe('./ceo/C-Inyora/index.tsx');
    expect(hubForPath('/ceo/inyora', ceo.screens, '?tab=people')?.hub.item).toBe('C-Inyora');
    for (const key of ['manager', 'team-lead', 'finance', 'call-agent'] as const) expect(portalByKey(key).screens.map((s) => s.id)).not.toContain('C-Inyora');
  });

  it('each menu item is the first tab of its own hub, and every hub is one menu item', () => {
    expect(CEO_HUBS.map((h) => h.item)).toEqual(groups.flatMap((g) => g.screens));
    for (const hub of CEO_HUBS) expect(hub.tabs[0]!.screen).toBe(hub.item);
  });

  it('the phone bottom bar is Home / People / Calls / Team', () => {
    expect(ceoSidebarNew.bottomBar!.map((b) => en[b.label])).toEqual(['Home', 'People', 'Calls', 'Team']);
    const known = ceo.screens.map((s) => s.id);
    for (const b of ceoSidebarNew.bottomBar!) expect(known).toContain(b.screen);
  });

  it('keeps no rupee totals out of anyone else: the menu is only ever given to the CEO portal', () => {
    expect(portalByKey('manager').sidebar).not.toBe(ceoSidebarNew);
    expect(portalByKey('team-lead').sidebar).not.toBe(ceoSidebarNew);
  });
});

describe('every old CEO screen is still reachable', () => {
  it('every old menu item is a tab of exactly one new item', () => {
    for (const [, items] of OLD_MENU) {
      for (const screen of items) {
        const homes = CEO_HUBS.filter((h) => h.tabs.some((t) => t.screen === screen));
        expect(homes.length, screen).toBe(1);
      }
    }
  });

  it('every old CEO address still opens its own page (no moved or removed route) and has a screen file', () => {
    for (const [, items] of OLD_MENU) {
      for (const id of items) {
        const def = ceo.screens.find((s) => s.id === id);
        expect(def, id).toBeTruthy();
        expect(def!.redirectTo, id).toBeUndefined();
        expect(findScreenModulePath('ceo', id), id).not.toBeNull();
      }
    }
  });

  it('every CEO page of the old menu, and every page in a new tab, lights the right menu item', () => {
    for (const hub of CEO_HUBS) {
      for (const tab of hub.tabs) {
        const path = screenPath(ceo, tab.screen);
        const found = hubForPath(path, ceo.screens, tab.tab ? `?tab=${tab.tab}` : '');
        expect(found?.hub.item, `${tab.screen} ${tab.tab ?? ''}`).toBe(hub.item);
        expect(found?.tab, `${tab.screen} ${tab.tab ?? ''}`).toBe(tab);
      }
    }
  });

  it('pages under an item (detail pages, sub pages) stay under that item', () => {
    const item = (path: string, search = '') => hubForPath(path, ceo.screens, search)?.hub.item;
    expect(item('/ceo/job-seekers/JS-1')).toBe('JobSeekers');
    expect(item('/ceo/businesses/waiting')).toBe('C-Businesses');
    expect(item('/ceo/vacancies/new')).toBe('CA-Vacancies');
    expect(item('/ceo/vacancies/VC-1')).toBe('CA-Vacancies');
    expect(item('/ceo/placements/claims')).toBe('C-Interviews');
    expect(item('/ceo/payments/out')).toBe('C-Payments');
    expect(item('/ceo/team/settlements')).toBe('C-Payments');
    expect(item('/ceo/team/salaries')).toBe('C-Team');
    expect(item('/ceo/attendance/live')).toBe('C-Att-Live');
    expect(item('/ceo/attendance/ST-1')).toBe('C-Att-Live');
    expect(item('/ceo/agent-day/ST-1')).toBe('C-Att-Live');
    expect(item('/ceo/targets/scorecard')).toBe('C-Att-Live');
    expect(item('/ceo/pricing/trades')).toBe('C-Pricing');
    expect(item('/ceo')).toBe('Main');
    expect(item('/ceo/person/JS-1')).toBeUndefined();
  });

  it('the Calls tabs open the Call center list they name', () => {
    const tab = (search: string) => hubForPath('/ceo/call-center', ceo.screens, search)?.tab.label;
    expect(tab('')).toBe('Summary');
    expect(tab('?tab=missed')).toBe('Missed calls');
    expect(tab('?tab=recordings')).toBe('Recordings to score');
    expect(tab('?tab=followups')).toBe('Follow-up calls');
  });
});
