import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { portalByKey } from './index';
import { hrSidebar } from './sidebars';

/** HR plan P0-C (12 Dec 2026): the HR menu is 7 groups over the same 16 screens. Screen ids and routes are unchanged. */
describe('HR sidebar', () => {
  const groups = hrSidebar.sections.map((s) => ({ label: en[s.label], screens: s.items.map((i) => i.screen), names: s.items.map((i) => en[i.label]) }));

  it('has 7 groups in order', () => {
    expect(groups.map((g) => g.label)).toEqual(['Today', 'People', 'Hiring', 'Growth', 'Paperwork', 'Cases', 'Numbers']);
  });

  it('puts each screen in its group, in order', () => {
    expect(groups.map((g) => g.screens)).toEqual([
      ['HR-Home'],
      ['HR-People', 'HR-Joiners', 'HR-Onboarding', 'HR-Exits'],
      ['HR-Openings', 'HR-Candidates'],
      ['HR-Training', 'HR-Probation', 'HR-Reviews'],
      ['HR-Letters', 'HR-Policies'],
      ['HR-Complaints', 'HR-Grievances', 'HR-Discipline'],
      ['HR-Reports'],
    ]);
  });

  it('has 16 items, each once, and every one is a real HR screen', () => {
    const all = groups.flatMap((g) => g.screens);
    expect(all).toHaveLength(16);
    expect(new Set(all).size).toBe(16);
    const known = portalByKey('hr').screens.map((s) => s.id);
    for (const id of all) expect(known).toContain(id);
  });

  it('uses the new names', () => {
    const name = (screen: string) => groups.flatMap((g) => g.screens.map((s, i) => [s, g.names[i]] as const)).find(([s]) => s === screen)?.[1];
    expect(name('HR-Home')).toBe('Today');
    expect(name('HR-Joiners')).toBe('New joiners');
    expect(name('HR-Onboarding')).toBe('Onboarding and exit steps');
    expect(name('HR-Reviews')).toBe('Reviews and scorecards');
    expect(name('HR-Reports')).toBe('HR numbers');
    expect(en['screen.HR-Onboarding']).toBe('Onboarding and exit steps');
  });
});
