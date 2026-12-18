import {
  HIRING_FUNNEL_STAGES,
  JOINING_SOON_DAYS,
  LEAVE_WAITING_HOURS,
  TODAY_PEOPLE_PER_ROW,
  TODAY_ROW_KEYS,
  TodayPerson,
  TodayRow,
  countRow,
  daysLeft,
  funnel,
  isJoiningSoon,
  isNotSignedInYet,
  isWorking,
  istDayText,
  leaveWaitingBefore,
  orderRows,
  peopleRow,
  pickTone,
  seatsOpen,
  sortPeople,
  withOpenExit,
} from './hr-today.rules';
import { istDate } from './staff-checklist';

const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const who = (name: string, left: number | null): TodayPerson => ({ id: name, code: name.toUpperCase(), name, role: 'call_agent', dueOn: null, daysLeft: left });

describe('HR Today rules', () => {
  describe('the IST day edge', () => {
    it('18:29 UTC is still the IST day before; 18:31 UTC is the next IST day', () => {
      expect(istDayText(new Date('2026-12-12T18:29:00.000Z'))).toBe('2026-12-12');
      expect(istDayText(new Date('2026-12-12T18:31:00.000Z'))).toBe('2026-12-13');
    });

    it('splits working from joining soon at the IST midnight', () => {
      const joinsOn13 = { status: 'active', joinedOn: day('2026-12-13') };
      const before = istDate(new Date('2026-12-12T18:29:00.000Z'));
      const after = istDate(new Date('2026-12-12T18:31:00.000Z'));
      expect(isJoiningSoon(joinsOn13, before)).toBe(true);
      expect(isWorking(joinsOn13, before)).toBe(false);
      expect(isJoiningSoon(joinsOn13, after)).toBe(false);
      expect(isWorking(joinsOn13, after)).toBe(true);
    });

    it('a person with no joining date is working once signed in, and never "soon"', () => {
      const today = day('2026-12-12');
      expect(isWorking({ status: 'active', joinedOn: null }, today)).toBe(true);
      expect(isJoiningSoon({ status: 'pending_invite', joinedOn: null }, today)).toBe(false);
      expect(isNotSignedInYet({ status: 'pending_invite', joinedOn: null }, today)).toBe(true);
    });

    it('a future joiner with a login is joining soon, not "not signed in yet"; a left person is neither', () => {
      const today = day('2026-12-12');
      const future = { status: 'pending_invite', joinedOn: day('2027-11-01') };
      expect(isJoiningSoon(future, today)).toBe(true);
      expect(isNotSignedInYet(future, today)).toBe(false);
      const left = { status: 'deactivated', joinedOn: day('2027-11-01') };
      expect(isJoiningSoon(left, today)).toBe(false);
      expect(isWorking(left, today)).toBe(false);
    });
  });

  describe('daysLeft', () => {
    const today = day('2026-12-12');
    it('counts whole days, negative when past, null without a date', () => {
      expect(daysLeft(day('2026-12-12'), today)).toBe(0);
      expect(daysLeft(day('2026-12-15'), today)).toBe(3);
      expect(daysLeft(day('2026-12-10'), today)).toBe(-2);
      expect(daysLeft(null, today)).toBeNull();
    });
  });

  describe('tone', () => {
    it('anything past is late, within the window is due, else the resting tone', () => {
      expect(pickTone([5, -1, null], 'info')).toBe('late');
      expect(pickTone([0, 4], 'info', 1)).toBe('due');
      expect(pickTone([3, 4], 'info', 1)).toBe('info');
      expect(pickTone([null], 'due')).toBe('due');
      expect(pickTone([], 'info')).toBe('info');
    });
  });

  describe('ordering', () => {
    const row = (key: TodayRow['key'], tone: TodayRow['tone'], count = 1): TodayRow => ({ key, tone, count, detail: null, people: [] });

    it('puts late first, then due, then info, and keeps the plan table order inside a tone', () => {
      const ordered = orderRows([row('insurance_renewal', 'info'), row('papers_missing', 'due'), row('esi_due', 'late'), row('joining_soon', 'info'), row('not_signed_in', 'due'), row('discipline_overdue', 'late'), row('week1_test_due', 'late')]);
      expect(ordered.map((r) => r.key)).toEqual(['week1_test_due', 'esi_due', 'discipline_overdue', 'not_signed_in', 'papers_missing', 'joining_soon', 'insurance_renewal']);
    });

    it('drops empty rows and nulls', () => {
      expect(orderRows([null, row('esi_due', 'late', 0), row('papers_missing', 'due')]).map((r) => r.key)).toEqual(['papers_missing']);
    });

    it('lists the row keys in the order of the plan table', () => {
      expect(TODAY_ROW_KEYS).toHaveLength(20);
      expect(TODAY_ROW_KEYS[0]).toBe('joining_soon');
      expect(TODAY_ROW_KEYS[TODAY_ROW_KEYS.length - 1]).toBe('insurance_not_enrolled');
    });
  });

  describe('people rows', () => {
    it('counts everyone but names only the first five, soonest first', () => {
      const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n, i) => who(n, 10 - i));
      const r = peopleRow('esi_due', 'due', all) as TodayRow;
      expect(r.count).toBe(7);
      expect(r.people).toHaveLength(TODAY_PEOPLE_PER_ROW);
      expect(r.people.map((p) => p.name)).toEqual(['g', 'f', 'e', 'd', 'c']);
    });

    it('sorts late before soon, undated last, then by name', () => {
      expect(sortPeople([who('zed', null), who('bob', 2), who('amy', 2), who('late', -3)]).map((p) => p.name)).toEqual(['late', 'amy', 'bob', 'zed']);
    });

    it('returns null when nobody is on it, and a count row never carries names', () => {
      expect(peopleRow('esi_due', 'due', [])).toBeNull();
      expect(countRow('leave_waiting', 'info', 0)).toBeNull();
      expect(countRow('leave_waiting', 'info', 4)).toEqual({ key: 'leave_waiting', tone: 'info', count: 4, detail: null, people: [] });
    });
  });

  describe('the numbers', () => {
    it('keeps the named windows from the plan', () => {
      expect(JOINING_SOON_DAYS).toBe(7);
      expect(LEAVE_WAITING_HOURS).toBe(48);
      expect(leaveWaitingBefore(new Date('2026-12-12T10:00:00.000Z')).toISOString()).toBe('2026-12-10T10:00:00.000Z');
    });

    it('the funnel always has every stage, zero when empty, and drops rejected and withdrawn', () => {
      const f = funnel({ applied: 3, rejected: 9, joined: 1 });
      expect(Object.keys(f)).toEqual([...HIRING_FUNNEL_STAGES]);
      expect(f.applied).toBe(3);
      expect(f.screening).toBe(0);
      expect(f.rejected).toBeUndefined();
    });

    it('open seats are headcount less those who joined, never below zero', () => {
      const openings = [{ id: 'a', headcount: 3 }, { id: 'b', headcount: 2 }, { id: 'c', headcount: 1 }];
      expect(seatsOpen(openings, new Map([['a', 1], ['b', 5], ['c', 0]]))).toEqual({ openings: 2, openSeats: 3 });
      expect(seatsOpen([], new Map())).toEqual({ openings: 0, openSeats: 0 });
    });
  });
});

describe('withOpenExit: Home counts only people whose exit was started', () => {
  const rows = [{ id: 'resigned', steps: [] }, { id: 'deactivated-for-testing', steps: [] }, { id: 'exit-closed', steps: [] }];

  it('leaves out a deactivated account that has no open exit record, so Home matches Settlements and the Exits page', () => {
    expect(withOpenExit(rows, new Set(['resigned'])).map((r) => r.id)).toEqual(['resigned']);
  });

  it('counts nobody when no exit is open (Settlements says "No one is leaving")', () => {
    expect(withOpenExit(rows, new Set())).toEqual([]);
  });
});
