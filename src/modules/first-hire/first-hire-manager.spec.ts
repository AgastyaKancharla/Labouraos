import 'reflect-metadata';
import { FirstHireController, firstHireForManager } from './first-hire.controller';
import { ROLES_METADATA_KEY } from '../../common/rbac/roles.decorator';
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

/**
 * 5 Dec (PR 273 review): POST /businesses/:id/first-hire/plan answers with the full status, so a
 * Manager choosing the plan gets the same redaction as GET; other roles get it unchanged. The
 * other first-hire writes (payment request, paid outside, guarantee upgrade) do not admit a Manager.
 */
describe('First hire plan choice answer for a Manager', () => {
  const full = {
    businessId: 'b1', plan: 'guarantee', paid: false, firstHireFeePaise: 49900, laterHireFeePercent: 15, gstPercent: 0,
    payment: { code: 'PY-1', status: 'pending', amountPaise: 49900, upiUri: 'upi://pay?am=499.00', qrSvg: '<svg>am=499.00</svg>' },
    firstPlacement: null,
  };
  const service = { choosePlan: jest.fn().mockResolvedValue(full) };
  const controller = new FirstHireController(service as never);
  const req = (role: string) => ({ user: { sub: 's1', role } }) as never;

  it('strips the percentages and the UPI link and QR for a Manager', async () => {
    const out = await controller.choosePlan('b1', { plan: 'guarantee' }, req('manager')) as Record<string, unknown>;
    expect(out).not.toHaveProperty('laterHireFeePercent');
    expect(out).not.toHaveProperty('gstPercent');
    expect(JSON.stringify(out)).not.toMatch(/upi:\/\/|<svg/);
    expect(service.choosePlan).toHaveBeenCalledWith('b1', 'guarantee', { id: 's1', role: 'manager' });
  });

  it('leaves the answer whole for the CEO and agents', async () => {
    await expect(controller.choosePlan('b1', { plan: 'guarantee' }, req('ceo'))).resolves.toEqual(full);
    await expect(controller.choosePlan('b1', { plan: 'guarantee' }, req('field_agent'))).resolves.toEqual(full);
  });

  it('no other first-hire write admits a Manager', () => {
    const proto = FirstHireController.prototype as unknown as Record<string, unknown>;
    for (const name of ['requestPayment', 'recordPaidOutside', 'requestUpgrade']) {
      const roles = Reflect.getMetadata(ROLES_METADATA_KEY, proto[name] as object) as string[] | undefined;
      expect(roles).toBeDefined();
      expect(roles).not.toContain('manager');
    }
  });
});

describe('First hire money writes by role (21 Dec 2026)', () => {
  const proto = FirstHireController.prototype as unknown as Record<string, unknown>;
  const rolesOf = (name: string) => Reflect.getMetadata(ROLES_METADATA_KEY, proto[name] as object) as string[];

  it('a Team Lead may send the ₹499 request and the guarantee-upgrade link', () => {
    expect(rolesOf('requestPayment')).toContain('team_lead');
    expect(rolesOf('requestUpgrade')).toContain('team_lead');
  });

  it('Manager, HR and Finance are refused on both sending routes', () => {
    for (const name of ['requestPayment', 'requestUpgrade']) {
      for (const role of ['manager', 'hr', 'finance']) expect(rolesOf(name)).not.toContain(role);
    }
  });

  it('a Team Lead sees the amount on the status (only a Manager is redacted)', async () => {
    const full = {
      businessId: 'b1', plan: 'starter', paid: false, firstHireFeePaise: 49900, laterHireFeePercent: 15, gstPercent: 0,
      payment: { code: 'PY-1', status: 'pending', amountPaise: 49900, upiUri: 'upi://pay?am=499.00', qrSvg: '<svg>am=499.00</svg>' },
      refund: { days: 15, turnDowns: 2, after: null }, firstPlacement: null,
    };
    const service = { status: jest.fn().mockResolvedValue(full) };
    const controller = new FirstHireController(service as never);
    await expect(controller.status('b1', { user: { sub: 't1', role: 'team_lead' } } as never)).resolves.toEqual(full);
    const mgr = await controller.status('b1', { user: { sub: 'm1', role: 'manager' } } as never);
    expect(JSON.stringify(stripMoney(mgr))).not.toMatch(/upi:\/\/|<svg|499|Paise/);
  });
});

