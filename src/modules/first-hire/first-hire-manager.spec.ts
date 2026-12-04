import { firstHireForManager } from './first-hire.controller';
import { stripMoney } from '../../common/rbac/money-visibility';

/**
 * A Manager sees no money and no pricing (AGENTS.md §7; 4 Dec 2026: no fee percentages for a
 * Manager). GET /businesses/:id/first-hire keeps the plan, paid yes/no and dates, nothing else.
 */
describe('First hire status for a Manager', () => {
  const status = {
    businessId: 'b1',
    plan: 'starter',
    paid: false,
    firstHireFeePaise: 49900,
    laterHireFeePercent: 15,
    gstPercent: 0,
    payment: { code: 'PY-1', status: 'pending', amountPaise: 49900, upiUri: 'upi://pay?pa=x@bank&am=499.00&tr=AB12', qrSvg: '<svg>am=499.00</svg>' },
    refund: { days: 15, turnDowns: 2, after: null },
    firstPlacement: {
      code: 'PL-00001',
      plan: 'starter',
      upgradeDuePaise: 100,
      upgradePayment: { code: 'PY-2', status: 'pending', amountPaise: 100, upiUri: 'upi://pay?am=1.00', qrSvg: '<svg/>' },
    },
  };

  it('drops the fee and GST percentages and the UPI link and QR (which carry the amount)', () => {
    const out = stripMoney(firstHireForManager(status)) as { payment: unknown; firstPlacement: { upgradePayment: unknown } };
    const text = JSON.stringify(out);
    expect(out).not.toHaveProperty('laterHireFeePercent');
    expect(out).not.toHaveProperty('gstPercent');
    expect(text).not.toMatch(/upi:\/\/|<svg|499|Paise/);
    expect(out.payment).toEqual({ code: 'PY-1', status: 'pending' });
    expect(out.firstPlacement.upgradePayment).toEqual({ code: 'PY-2', status: 'pending' });
    expect(out).toMatchObject({ businessId: 'b1', plan: 'starter', paid: false, refund: { days: 15 } });
  });

  it('keeps nulls as they are', () => {
    const out = firstHireForManager({ ...status, payment: null, firstPlacement: null });
    expect(out.payment).toBeNull();
    expect(out.firstPlacement).toBeNull();
  });
});
