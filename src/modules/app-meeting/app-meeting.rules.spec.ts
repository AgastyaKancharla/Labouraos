import { afterMeeting, isPositionPlan, moneyBack, positionOpenForNext, positionPrice, waitingForSeekerAnswer } from './app-meeting.rules';

const now = new Date('2026-12-28T10:00:00Z');
const hoursAgo = (n: number) => new Date(now.getTime() - n * 3_600_000);
const pay = { fixedFeePaise: 49900, feePercent: 15, gstPercent: 18, monthlyPayPaise: 2000000 };

describe('Paid interviews in the app: the owner’s rules of 26 Dec 2026', () => {
  it('prices a position: Rs 499 or 15% of the monthly pay, GST on top', () => {
    expect(positionPrice('single', pay)).toEqual({ feePaise: 49900, gstPaise: 8982, totalPaise: 58882, feePercent: null, salaryBasisPaise: null });
    expect(positionPrice('full', pay)).toEqual({ feePaise: 300000, gstPaise: 54000, totalPaise: 354000, feePercent: 15, salaryBasisPaise: 2000000 });
    expect(positionPrice('full', { ...pay, monthlyPayPaise: 0 }).totalPaise).toBe(0);
    expect(['single', 'full', 'both', null, 1].map(isPositionPlan)).toEqual([true, true, false, false, false]);
  });

  it('Rs 499 is one person: whatever is tapped, the next person is another payment', () => {
    const single = { peopleAllowed: 1, peopleUsed: 1, rebookingsAllowed: 1, rebookingsUsed: 0 };
    expect(afterMeeting(single, 'not_selected').status).toBe('used');
    expect(afterMeeting(single, 'selected').status).toBe('filled');
  });

  it('15% is up to three people, one after the other; Selected closes the position', () => {
    const full = (peopleUsed: number) => ({ peopleAllowed: 3, peopleUsed, rebookingsAllowed: 1, rebookingsUsed: 0 });
    expect(afterMeeting(full(1), 'not_selected')).toMatchObject({ status: 'open', peopleUsed: 1 });
    expect(afterMeeting(full(3), 'not_selected').status).toBe('used');
    expect(afterMeeting(full(2), 'selected').status).toBe('filled');
  });

  it('a no-show gives one free rebooking for the position, on either plan; a cancelled interview costs nobody a place', () => {
    const single = { peopleAllowed: 1, peopleUsed: 1, rebookingsAllowed: 1, rebookingsUsed: 0 };
    const once = afterMeeting(single, 'no_show');
    expect(once).toEqual({ status: 'open', peopleUsed: 0, rebookingsUsed: 1 });
    expect(afterMeeting({ ...single, rebookingsUsed: 1 }, 'no_show')).toEqual({ status: 'used', peopleUsed: 1, rebookingsUsed: 1 });
    expect(afterMeeting(single, 'cancelled')).toEqual({ status: 'open', peopleUsed: 0, rebookingsUsed: 0 });
    expect(afterMeeting({ ...single, peopleUsed: 0 }, 'cancelled').peopleUsed).toBe(0);
  });

  it('the next person stays locked while an interview runs, is unanswered or is being checked, and for a day after "Not selected"', () => {
    const position = { status: 'open', peopleAllowed: 3, peopleUsed: 1 };
    const one = (status: string, seekerAnswer: string | null = null, businessAnsweredAt: Date | null = null) => [{ status, seekerAnswer, businessAnsweredAt }];
    for (const status of ['waiting_payment', 'needs_times', 'waiting_seeker', 'booked', 'check']) expect(positionOpenForNext(position, one(status), now)).toBe(false);
    expect(positionOpenForNext(position, one('not_selected', null, hoursAgo(2)), now)).toBe(false);
    expect(positionOpenForNext(position, one('not_selected', 'not_selected', hoursAgo(2)), now)).toBe(true);
    expect(positionOpenForNext(position, one('not_selected', null, hoursAgo(25)), now)).toBe(true);
    for (const status of ['not_taken', 'declined', 'no_show', 'cancelled']) expect(positionOpenForNext(position, one(status), now)).toBe(true);
    expect(positionOpenForNext({ ...position, status: 'waiting_payment' }, [], now)).toBe(false);
    expect(positionOpenForNext({ ...position, peopleUsed: 3 }, [], now)).toBe(false);
    expect(waitingForSeekerAnswer({ status: 'selected', seekerAnswer: null, businessAnsweredAt: hoursAgo(1) }, now)).toBe(false);
  });
});

describe('The 30-day money-back clock (owner, 27 Dec 2026)', () => {
  const paidAt = new Date('2026-12-27T06:00:00.000Z');
  const at = (iso: string) => new Date(iso);
  const open = { status: 'open', paidAt };

  it('counts from the payment and ends at 0', () => {
    expect(moneyBack(open, [], paidAt)).toEqual({ paidAt, until: at('2027-01-26T06:00:00.000Z'), days: 30, daysLeft: 30 });
    expect(moneyBack(open, [], at('2027-01-25T07:00:00.000Z'))?.daysLeft).toBe(1);
    expect(moneyBack(open, [], at('2027-02-10T06:00:00.000Z'))?.daysLeft).toBe(0);
  });

  it('runs on while nobody was met: not taken, did not come, or fixed for a later day', () => {
    const now = at('2026-12-30T06:00:00.000Z');
    expect(moneyBack(open, [{ status: 'not_taken', slotStartsAt: null }, { status: 'booked', slotStartsAt: at('2026-12-31T06:00:00.000Z') }], now)?.daysLeft).toBe(27);
    expect(moneyBack({ status: 'used', paidAt }, [{ status: 'no_show', slotStartsAt: null }], now)?.daysLeft).toBe(27);
  });

  it('stops when an interview took place, or when nothing is paid or the position is closed', () => {
    const now = at('2026-12-30T06:00:00.000Z');
    for (const status of ['selected', 'not_selected', 'check']) expect(moneyBack(open, [{ status, slotStartsAt: null }], now)).toBeNull();
    expect(moneyBack(open, [{ status: 'booked', slotStartsAt: at('2026-12-30T05:00:00.000Z') }], now)).toBeNull();
    expect(moneyBack({ status: 'waiting_payment', paidAt: null }, [], now)).toBeNull();
    expect(moneyBack({ status: 'cancelled', paidAt }, [], now)).toBeNull();
  });
});
