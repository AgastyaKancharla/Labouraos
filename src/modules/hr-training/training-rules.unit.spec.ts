import { addDays, outcome, statusOf } from './training-rules';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('training rules', () => {
  const today = d('2026-12-10');
  it('reads the status of a record', () => {
    expect(statusOf({ dueOn: d('2026-12-20'), completedOn: null, passed: null, validUntil: null }, today)).toBe('assigned');
    expect(statusOf({ dueOn: d('2026-12-09'), completedOn: null, passed: null, validUntil: null }, today)).toBe('overdue');
    expect(statusOf({ dueOn: d('2026-12-10'), completedOn: null, passed: null, validUntil: null }, today)).toBe('assigned');
    expect(statusOf({ dueOn: d('2026-11-01'), completedOn: d('2026-11-02'), passed: true, validUntil: null }, today)).toBe('completed');
    expect(statusOf({ dueOn: d('2026-11-01'), completedOn: d('2026-11-02'), passed: false, validUntil: null }, today)).toBe('failed');
    expect(statusOf({ dueOn: d('2025-01-01'), completedOn: d('2025-01-02'), passed: true, validUntil: d('2026-01-02') }, today)).toBe('expired');
  });
  it('works out the pass and the expiry', () => {
    expect(outcome({ passMarkPercent: 70, validForMonths: 12, scorePercent: 80, completedOn: d('2026-12-10') })).toEqual({ passed: true, validUntil: d('2027-12-10') });
    expect(outcome({ passMarkPercent: 70, validForMonths: 12, scorePercent: 60, completedOn: d('2026-12-10') })).toEqual({ passed: false, validUntil: null });
    expect(outcome({ passMarkPercent: null, validForMonths: null, scorePercent: null, completedOn: d('2026-12-10') })).toEqual({ passed: true, validUntil: null });
    expect(() => outcome({ passMarkPercent: 70, validForMonths: null, scorePercent: null, completedOn: d('2026-12-10') })).toThrow();
  });
  it('adds days', () => {
    expect(addDays(d('2026-12-10'), 14)).toEqual(d('2026-12-24'));
  });
});
