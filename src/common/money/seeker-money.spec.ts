import { SEEDED_PRICING_POLICY } from '../../test-support/seeded-pricing';
import { seekerMoneyView, type SeekerMoneyPayment } from './seeker-money';

describe('seekerMoneyView (the money on the app Home)', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 11, day));
  let n = 0;
  const pay = (type: string, amount: number, day: number, extra: Partial<SeekerMoneyPayment> = {}): SeekerMoneyPayment => ({
    id: `p${(n += 1)}`, type, amount, status: 'succeeded', createdAt: at(day), confirmedAt: at(day), ...extra,
  });
  const active = { status: 'active', paymentReceivedAt: at(1) };
  const view = (payments: SeekerMoneyPayment[], seeker: { status: string; paymentReceivedAt: Date | null } = active) => seekerMoneyView(seeker, payments, 49900, { paise: SEEDED_PRICING_POLICY.firstPaymentPaise, prices: [SEEDED_PRICING_POLICY.firstPaymentPaise] });
  const nothing = { state: 'unpaid', feePaise: 49900, paidPaise: 0, leftPaise: 0, paidAt: null, balanceRequest: null };

  it('nothing paid: no amount left is named', () => {
    expect(view([], { status: 'consented', paymentReceivedAt: null })).toEqual(nothing);
    expect(view([pay('activation', 9900, 1, { status: 'pending' })], { status: 'consented', paymentReceivedAt: null })).toEqual(nothing);
  });

  it('Rs 99 received: Rs 400 left', () => {
    expect(view([pay('activation', 9900, 1)])).toEqual({ state: 'first', feePaise: 49900, paidPaise: 9900, leftPaise: 40000, paidAt: at(1), balanceRequest: null });
  });

  it('Rs 99 and Rs 400 received, or Rs 499 at once: paid in full', () => {
    const full = { state: 'full', feePaise: 49900, paidPaise: 49900, leftPaise: 0, paidAt: at(1), balanceRequest: null };
    expect(view([pay('activation', 9900, 1), pay('activation_balance', 40000, 2)])).toEqual(full);
    expect(view([pay('activation', 49900, 1)])).toEqual(full);
  });

  it('given back after Rs 99: unpaid again', () => {
    const first = pay('activation', 9900, 1);
    expect(view([first, pay('refund', 9900, 3, { refundsPaymentId: first.id })])).toEqual(nothing);
  });

  it('a payment date with no payment row counts as paid in full', () => {
    expect(view([])).toEqual({ state: 'full', feePaise: 49900, paidPaise: 49900, leftPaise: 0, paidAt: null, balanceRequest: null });
  });

  it('an open Rs 400 request is offered with its own amount', () => {
    const request = pay('activation_balance', 40000, 2, { status: 'pending', expectedAmountPaise: 40000, confirmedAt: null });
    expect(view([pay('activation', 9900, 1), request])).toMatchObject({ state: 'first', leftPaise: 40000, balanceRequest: { paymentId: request.id, amountPaise: 40000 } });
  });

  it('a request of an earlier cycle is not offered', () => {
    const first = pay('activation', 9900, 1);
    const old = pay('activation_balance', 40000, 2, { status: 'pending' });
    const rows = [first, old, pay('refund', 9900, 3, { refundsPaymentId: first.id }), pay('activation', 9900, 5)];
    expect(view(rows)).toMatchObject({ state: 'first', paidPaise: 9900, balanceRequest: null });
  });

});
