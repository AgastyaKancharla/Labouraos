import { describe, expect, it } from 'vitest';
import type { RequestView } from './api';
import { approveDescription } from './requests';

const leave = (details: Record<string, unknown>) =>
  ({ kind: 'leave', summary: 'Fri 4 Dec · 1 day', details: { leaveKind: 'casual', days: 1, ...details } }) as unknown as RequestView;

describe('approveDescription (29 Nov: unpaid leave in the approve box)', () => {
  it('says the day is unpaid when no leave of that kind is left', () => {
    expect(approveDescription(leave({ leaveLeftDays: 0, unpaidIfApproved: 1 }))).toBe('Fri 4 Dec · 1 day · This day is unpaid — 0 days of planned leave left');
  });
  it('gives the split when only part is covered', () => {
    expect(approveDescription(leave({ days: 3, leaveKind: 'emergency', leaveLeftDays: 1, unpaidIfApproved: 2 }))).toBe(
      'Fri 4 Dec · 1 day · 2 days of 3 days unpaid — 1 day of emergency leave left',
    );
  });
  it('is just the summary when the balance covers it, or for other requests', () => {
    expect(approveDescription(leave({ leaveLeftDays: 2, unpaidIfApproved: 0 }))).toBe('Fri 4 Dec · 1 day');
    expect(approveDescription({ kind: 'correction', summary: 'x', details: {} } as unknown as RequestView)).toBe('x');
  });
});
