import { canBookOf, median, sortJobs, stepOf } from './vacancy-list.rules';
import type { CanBook } from './vacancy-list.types';

const ok = { status: 'open', signed: true, stopped: false, feeDue: false, ourPeople: 3 };

describe('Vacancies pages: the rules', () => {
  it('the first missing step, in order: an earlier gap wins over every later one', () => {
    const all = { status: 'draft', signed: false, stopped: true, feeDue: true, ourPeople: 0 };
    expect(stepOf(all)).toBe('draft');
    expect(stepOf({ ...all, status: 'awaiting_confirmation' })).toBe('owner_not_confirmed');
    expect(stepOf({ ...all, status: 'pending_tl_check' })).toBe('owner_not_confirmed');
    expect(stepOf({ ...all, status: 'open' })).toBe('not_signed');
    expect(stepOf({ ...all, status: 'open', signed: true })).toBe('business_stopped');
    expect(stepOf({ ...all, status: 'open', signed: true, stopped: false })).toBe('fee_needed');
    expect(stepOf({ ...ok, ourPeople: 0 })).toBe('nobody_of_ours');
    expect(stepOf(ok)).toBe('call_people');
  });

  it('can we book', () => {
    expect(canBookOf(ok)).toBe('can_book_now');
    expect(canBookOf({ ...ok, feeDue: true })).toBe('after_499');
    expect(canBookOf({ ...ok, signed: false, feeDue: true })).toBe('after_signing');
    expect(canBookOf({ ...ok, status: 'awaiting_confirmation' })).toBe('after_owner_confirms');
    expect(canBookOf({ ...ok, status: 'draft' })).toBe('draft');
    expect(canBookOf({ ...ok, stopped: true })).toBe('business_stopped');
  });

  const job = (code: string, distanceKm: number | null, canBook: CanBook, addedAt = '2026-12-20') => ({ code, distanceKm, canBook, addedAt });

  it('near a place: within 10 km, then 25 km, then far; inside a band can-book-now first, then nearest', () => {
    const jobs = [
      job('far-ok', 300, 'can_book_now'),
      job('near-unsigned', 3.3, 'after_signing'),
      job('near-fee', 4, 'after_499'),
      job('mid-ok', 14.5, 'can_book_now'),
      job('near-ok-9', 9.9, 'can_book_now'),
      job('near-owner', 3, 'after_owner_confirms'),
      job('unknown', null, 'can_book_now'),
      job('mid-unsigned', 11, 'after_signing'),
    ];
    expect(sortJobs(jobs, true).map((j) => j.code)).toEqual(['near-ok-9', 'near-fee', 'near-owner', 'near-unsigned', 'mid-ok', 'mid-unsigned', 'far-ok', 'unknown']);
  });

  it('with no place: can-book-now first, then oldest', () => {
    const jobs = [job('b', null, 'after_signing', '2026-12-01'), job('new', null, 'can_book_now', '2026-12-20'), job('old', null, 'can_book_now', '2026-12-10')];
    expect(sortJobs(jobs, false).map((j) => j.code)).toEqual(['old', 'new', 'b']);
  });

  it('median', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 4])).toBe(3);
  });
});
