import { NoGrievanceOwner, canSeeGrievance, pickGrievanceOwner } from './grievance-routing';
import { LineRow, lineOf } from './reporting-line';

const row = (id: string, role: string, reportsToId: string | null, status = 'active'): LineRow => ({ id, role, status, reportsToId, teamLeadId: role === 'call_agent' || role === 'field_agent' ? reportsToId : null });

/**
 *            ceo1            ceo2
 *          /   |   \
 *      hr1   mgr1   hr2 (reports to mgr1: inside mgr1's line)
 *             |
 *            tl1
 *           /   \
 *       agent1  agent2
 */
const staff: LineRow[] = [
  row('ceo1', 'ceo', null),
  row('ceo2', 'ceo', null),
  row('hr1', 'hr', 'ceo1'),
  row('mgr1', 'manager', 'ceo1'),
  row('hr2', 'hr', 'mgr1'),
  row('tl1', 'team_lead', 'mgr1'),
  row('agent1', 'call_agent', 'tl1'),
  row('agent2', 'call_agent', 'tl1'),
];
const byId = (id: string) => staff.find((s) => s.id === id) as LineRow;
const none = new Map<string, number>();

describe('the reporting line of a person', () => {
  it('holds the person, everyone above and everyone below, and nobody beside', () => {
    expect([...lineOf(staff, 'tl1')].sort()).toEqual(['agent1', 'agent2', 'ceo1', 'mgr1', 'tl1']);
    expect([...lineOf(staff, 'agent1')].sort()).toEqual(['agent1', 'ceo1', 'mgr1', 'tl1']);
    expect([...lineOf(staff, 'mgr1')].sort()).toEqual(['agent1', 'agent2', 'ceo1', 'hr2', 'mgr1', 'tl1']);
  });
});

describe('who owns a grievance', () => {
  it('goes to HR when it is about an agent', () => {
    expect(['hr1', 'hr2']).toContain(pickGrievanceOwner({ about: byId('agent1'), raisedByStaffId: 'agent2', staff, openCounts: none }));
  });

  it('never goes to HR inside the line of the person complained about', () => {
    // hr2 reports to mgr1: a complaint about mgr1 or tl1's boss goes to hr1.
    expect(pickGrievanceOwner({ about: byId('mgr1'), raisedByStaffId: 'agent1', staff, openCounts: none })).toBe('hr1');
    // hr2 is inside mgr1's line and is not offered even when hr1 has more work.
    expect(pickGrievanceOwner({ about: byId('mgr1'), raisedByStaffId: 'agent1', staff, openCounts: new Map([['hr1', 9]]) })).toBe('hr1');
  });

  it('falls back to the CEO when every HR person is the subject or in the line', () => {
    const lone = staff.filter((s) => s.id !== 'hr1');
    expect(pickGrievanceOwner({ about: byId('mgr1'), raisedByStaffId: 'agent1', staff: lone, openCounts: none })).toBe('ceo1');
  });

  it('goes to the CEO when there is no HR person at all, and when it is about HR', () => {
    expect(pickGrievanceOwner({ about: byId('agent1'), raisedByStaffId: 'agent2', staff: staff.filter((s) => s.role !== 'hr'), openCounts: none })).toBe('ceo1');
    expect(pickGrievanceOwner({ about: byId('hr1'), raisedByStaffId: 'agent2', staff, openCounts: none })).toBe('ceo1');
  });

  it('goes to the other CEO when it is about a CEO, and to nobody when there is no other', () => {
    expect(pickGrievanceOwner({ about: byId('ceo1'), raisedByStaffId: 'agent2', staff, openCounts: none })).toBe('ceo2');
    expect(() => pickGrievanceOwner({ about: byId('ceo1'), raisedByStaffId: 'agent2', staff: staff.filter((s) => s.id !== 'ceo2'), openCounts: none })).toThrow(NoGrievanceOwner);
  });

  it('never goes to the person who raised it, nor to an inactive person', () => {
    expect(pickGrievanceOwner({ about: byId('agent1'), raisedByStaffId: 'hr1', staff, openCounts: none })).toBe('hr2');
    const off = staff.map((s) => (s.id === 'hr1' || s.id === 'hr2' ? { ...s, status: 'deactivated' } : s));
    expect(pickGrievanceOwner({ about: byId('agent1'), raisedByStaffId: 'agent2', staff: off, openCounts: none })).toBe('ceo1');
  });

  it('shares the work by open complaints, then by id', () => {
    expect(pickGrievanceOwner({ about: byId('agent1'), raisedByStaffId: 'agent2', staff, openCounts: new Map([['hr1', 2], ['hr2', 1]]) })).toBe('hr2');
    expect(pickGrievanceOwner({ about: byId('agent1'), raisedByStaffId: 'agent2', staff, openCounts: new Map([['hr1', 1], ['hr2', 1]]) })).toBe('hr1');
  });

  it('routes a complaint about nobody in particular to HR, else the CEO', () => {
    expect(pickGrievanceOwner({ about: null, raisedByStaffId: 'agent1', staff, openCounts: none })).toBe('hr1');
    expect(pickGrievanceOwner({ about: null, raisedByStaffId: 'agent1', staff: staff.filter((s) => s.role !== 'hr'), openCounts: none })).toBe('ceo1');
  });
});

describe('who may open a grievance', () => {
  const view = (viewer: string, about: string | null, owner: string) => canSeeGrievance(byId(viewer), about ? byId(about) : null, staff, owner);

  it('never the person it is about, whoever they are', () => {
    expect(view('hr1', 'hr1', 'ceo1')).toBe(false);
    expect(view('ceo1', 'ceo1', 'ceo2')).toBe(false);
  });

  it('never an HR person inside the line of the person it is about', () => {
    expect(view('hr2', 'mgr1', 'hr1')).toBe(false);
    expect(view('hr2', 'agent1', 'hr1')).toBe(true); // hr2 sits beside tl1, not above or below agent1
    expect(view('hr1', 'agent1', 'hr1')).toBe(true);
  });

  it('a complaint about HR is the CEO\'s alone', () => {
    expect(view('hr2', 'hr1', 'ceo1')).toBe(false);
    expect(view('ceo1', 'hr1', 'ceo1')).toBe(true);
    expect(view('ceo2', 'hr1', 'ceo1')).toBe(true);
  });

  it('the CEO may open any complaint not about him', () => {
    expect(view('ceo1', 'agent1', 'hr1')).toBe(true);
  });

  it('a complaint about nobody in particular is for HR and the CEO', () => {
    expect(view('hr2', null, 'hr1')).toBe(true);
    expect(canSeeGrievance({ id: 'agent1', role: 'call_agent' }, null, staff, 'hr1')).toBe(false);
  });
});
