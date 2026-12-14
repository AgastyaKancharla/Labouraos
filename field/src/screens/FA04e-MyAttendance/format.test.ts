import { dayChip } from './format';
import type { AttendanceDayRow } from '@/api/endpoints';

function row(extra: Partial<AttendanceDayRow>): AttendanceDayRow {
  return {
    id: 'd-1', date: '2032-07-07', dayType: 'absent', loginAt: null, logoutAt: null, lateMinutes: 0,
    productionSeconds: 0, breakSeconds: 0, shortfallSeconds: 0, makeUpSeconds: 0, flagged: false,
    closedReason: null, leaveKind: null, leaveUnpaid: false, change: null, ...extra,
  };
}

describe('dayChip', () => {
  it('reads "Absent (unpaid)" for an ordinary absent day', () => {
    expect(dayChip(row({})).main.key).toBe('fa04e.absent');
  });

  // Field QA pass, 14 Dec 2026: a stray sign-in with no work kept the day `absent` even
  // though an approved leave covers it (LESSONS.md, "An approved leave day still read
  // 'Absent (unpaid)'"). The chip must say so plainly, without claiming paid or unpaid.
  it('reads "On approved leave" (neutral tone) when the server flags an unapplied approved leave, never "Absent (unpaid)"', () => {
    const chip = dayChip(row({ approvedLeaveNotApplied: { leaveRequestId: 'req-1', kind: 'casual' } }));
    expect(chip.main).toEqual({ key: 'fa04e.approvedLeaveNotApplied', tone: 'neutral' });
    expect(chip.extras).toEqual([]);
  });

  it('still reads "Absent (unpaid)" when no approved leave covers the day', () => {
    expect(dayChip(row({ approvedLeaveNotApplied: null })).main.key).toBe('fa04e.absent');
  });

  it('a real leave day (dayType leave) is unaffected by the new field', () => {
    const chip = dayChip(row({ dayType: 'leave', leaveKind: 'casual', leaveUnpaid: false }));
    expect(chip.main.key).toBe('fa04e.plannedLeave');
  });
});
