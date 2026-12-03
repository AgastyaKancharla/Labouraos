import { guaranteeDayOf } from './money';

// 3 Dec (bug 6 of 2 Dec): Lakshmi showed "day 3 of 30" on one screen and "Day 2 of 30" on another.
describe('guaranteeDayOf', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const start = new Date('2026-12-01T06:30:00.000Z');

  it('is day 1 in the first 24 hours and day 2 right after', () => {
    expect(guaranteeDayOf(start, 30, start)).toBe(1);
    expect(guaranteeDayOf(start, 30, new Date(start.getTime() + DAY - 1))).toBe(1);
    expect(guaranteeDayOf(start, 30, new Date(start.getTime() + DAY))).toBe(2);
    expect(guaranteeDayOf(start, 30, new Date(start.getTime() + 2.5 * DAY))).toBe(3);
  });

  it('never goes below 1 or above the number of days', () => {
    expect(guaranteeDayOf(start, 30, new Date(start.getTime() - DAY))).toBe(1);
    expect(guaranteeDayOf(start, 30, new Date(start.getTime() + 45 * DAY))).toBe(30);
  });
});
