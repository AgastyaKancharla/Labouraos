import { describe, expect, it } from 'vitest';
import { leaveKindColumn, leaveKindWord } from './leaveKind';

describe('leave kind words (menstrual leave, 11 Dec 2026)', () => {
  it('names menstrual for the people allowed to see it, and "Paid" for everyone else', () => {
    expect(leaveKindWord('menstrual')).toBe('Menstrual');
    expect(leaveKindWord('paid_other')).toBe('Paid');
    expect(leaveKindWord('casual')).toBe('Casual');
    expect(leaveKindWord(null)).toBe('Paid');
    expect(leaveKindColumn('casual')).toBe('Planned');
    expect(leaveKindColumn('emergency')).toBe('Emergency');
    expect(leaveKindColumn('paid_other')).toBe('Paid');
  });
});
