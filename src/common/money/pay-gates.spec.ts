import {
  BUSINESS_DETAILS_HELD_REASON, NUMBERS_BUSINESS_UNPAID_REASON, NUMBERS_SEEKER_UNPAID_REASON, PayGatePayment, SEEKER_UNPAID_REASON,
  businessDetailsMayGo, payGateView, seekerPayState, whyDetailsHeld, whyNotBookable, whyNumbersHeld,
} from './pay-gates';

const at = (hour: number) => new Date(Date.UTC(2026, 11, 22, hour));
const pay = (over: Partial<PayGatePayment>): PayGatePayment => ({ id: 'p', type: 'activation', status: 'succeeded', amount: 9900, createdAt: at(1), ...over });

describe('pay gates: the three states', () => {
  it('nothing received is unpaid, whatever else is on the record', () => {
    expect(seekerPayState({ status: 'active' }, [])).toBe('unpaid');
    expect(seekerPayState({ status: 'active', paymentReceivedAt: null }, [])).toBe('unpaid');
    expect(seekerPayState({ status: 'active' }, [pay({ status: 'pending' }), pay({ status: 'failed' })])).toBe('unpaid');
  });

  it('the Rs 99 first payment is "first"; the Rs 400 received after it makes it "full"', () => {
    expect(seekerPayState({}, [pay({})])).toBe('first');
    expect(seekerPayState({}, [pay({}), pay({ id: 'b', type: 'activation_balance', amount: 40000, createdAt: at(5) })])).toBe('full');
    // A balance that is not received yet changes nothing.
    expect(seekerPayState({}, [pay({}), pay({ id: 'b', type: 'activation_balance', amount: 40000, status: 'pending', createdAt: at(5) })])).toBe('first');
  });

  it('an older record with a payment date but no payment row counts as paid in full (never held back)', () => {
    expect(seekerPayState({ status: 'active', paymentReceivedAt: at(1) }, [])).toBe('full');
    expect(seekerPayState({ status: 'refunded', paymentReceivedAt: at(1) }, [])).toBe('unpaid');
  });

  it('the whole Rs 499 is "full" at once', () => {
    expect(seekerPayState({}, [pay({ amount: 49900 })])).toBe('full');
    expect(seekerPayState({}, [pay({ type: 'reactivation', amount: 49900 })])).toBe('full');
  });

  it('a balance from an earlier cycle (before his latest payment) does not count', () => {
    expect(seekerPayState({}, [
      pay({ id: 'old', createdAt: at(1) }),
      pay({ id: 'oldb', type: 'activation_balance', amount: 40000, createdAt: at(2) }),
      pay({ id: 'new', createdAt: at(10) }),
    ])).toBe('first');
  });

  it('a refund of his latest payment puts him back to unpaid; a refund of an older payment does not', () => {
    expect(seekerPayState({}, [pay({ id: 'a' }), pay({ id: 'r', type: 'refund', amount: 9900, refundsPaymentId: 'a', createdAt: at(3) })])).toBe('unpaid');
    expect(seekerPayState({}, [
      pay({ id: 'a' }),
      pay({ id: 'r', type: 'refund', amount: 9900, refundsPaymentId: 'a', createdAt: at(3) }),
      pay({ id: 'a2', createdAt: at(8) }),
    ])).toBe('first');
    expect(seekerPayState({ status: 'refunded' }, [pay({ amount: 49900 })])).toBe('unpaid');
    // A refund that was turned down is not a refund.
    expect(seekerPayState({}, [pay({ id: 'a' }), pay({ id: 'r', type: 'refund', status: 'rejected', refundsPaymentId: 'a', createdAt: at(3) })])).toBe('first');
  });

  it('the same input always gives the same answer (repeated calls are harmless)', () => {
    const rows = [pay({}), pay({ id: 'b', type: 'activation_balance', amount: 40000, createdAt: at(5) })];
    expect([1, 2, 3].map(() => seekerPayState({}, rows))).toEqual(['full', 'full', 'full']);
    expect(rows).toHaveLength(2);
  });
});

describe('pay gates: the three rules', () => {
  it('rule 1: only an unpaid job seeker is refused, with a plain reason and no rupee amount of his own', () => {
    expect(whyNotBookable('unpaid')).toBe(SEEKER_UNPAID_REASON);
    expect(whyNotBookable('first')).toBeNull();
    expect(whyNotBookable('full')).toBeNull();
    expect(payGateView(true, 'unpaid')).toEqual({ on: true, state: 'unpaid', reason: SEEKER_UNPAID_REASON });
    expect(payGateView(false, 'unpaid')).toEqual({ on: false, state: 'unpaid', reason: null });
  });

  it('rule 2: the business details go only to a job seeker who paid the Rs 400 or the full Rs 499', () => {
    expect(businessDetailsMayGo('unpaid')).toBe(false);
    expect(businessDetailsMayGo('first')).toBe(false);
    expect(businessDetailsMayGo('full')).toBe(true);
    expect(whyDetailsHeld('first')).toBe(BUSINESS_DETAILS_HELD_REASON);
    expect(whyDetailsHeld('full')).toBeNull();
  });

  it('rule 3: numbers are exchanged only when both sides have paid', () => {
    expect(whyNumbersHeld('first', true)).toBe(NUMBERS_SEEKER_UNPAID_REASON);
    expect(whyNumbersHeld('unpaid', true)).toBe(NUMBERS_SEEKER_UNPAID_REASON);
    expect(whyNumbersHeld('full', false)).toBe(NUMBERS_BUSINESS_UNPAID_REASON);
    expect(whyNumbersHeld('full', true)).toBeNull();
  });
});
