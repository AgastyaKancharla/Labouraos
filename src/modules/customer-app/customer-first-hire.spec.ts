import { BadRequestException, ConflictException } from '@nestjs/common';
import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerFirstHireService } from './customer-first-hire.service';

/** The ₹499 first hire in the customer app (owner, 1–2 Dec 2026): own business only, never two requests. */
describe('CustomerFirstHireService', () => {
  const baseStatus = {
    businessId: 'biz-1',
    businessCode: 'BZ-00001',
    plan: 'starter',
    paid: false,
    payment: null as null | Record<string, unknown>,
    firstPlacement: null as null | Record<string, unknown>,
  };

  function make(overrides: { status?: Partial<typeof baseStatus>; profileError?: Error; role?: string; branchId?: string | null; accountStatus?: string; payOn?: boolean } = {}) {
    const status = { ...baseStatus, ...overrides.status };
    const scope = {
      profile: jest.fn(async (_account: string, _profile: string, kind?: string) => {
        if (overrides.profileError) throw overrides.profileError;
        return { id: 'p-biz', accountId: 'acc-1', kind: kind ?? 'business', role: overrides.role ?? 'owner', jobSeekerId: null, businessId: 'biz-1', branchId: overrides.branchId ?? null, referralId: null };
      }),
    };
    const firstHire = {
      status: jest.fn(async () => status),
      choosePlan: jest.fn(async (_id: string, plan: unknown) => {
        if (plan !== 'starter' && plan !== 'guarantee') throw new BadRequestException("plan must be 'starter' (₹499) or 'guarantee' (15%)");
        return { ...status, plan };
      }),
      requestPayment: jest.fn(async () => ({ status: { ...status, payment: { code: 'PAY-1', status: 'pending', amountPaise: 49900, upiUri: 'upi://pay?x', qrSvg: '<svg/>' } } })),
      requestUpgrade: jest.fn(async () => ({ ...status })),
    };
    const pricing = { current: jest.fn(async () => ({ replacementWindowDays: 60, maxFreeReplacements: 2, replacementSearchDays: 15 })) };
    const prisma = { customerAccount: { findUniqueOrThrow: jest.fn(async () => ({ status: overrides.accountStatus ?? 'active' })) } };
    // Paying in the app (switch app_upi_payment): on unless the test says off.
    const switches = { isOn: jest.fn(async () => overrides.payOn ?? true) };
    const service = new CustomerFirstHireService(scope as never, firstHire as never, pricing as never, prisma as never, switches as never);
    return { service, scope, firstHire };
  }

  const KEYS = ['COMPANY_UPI_VPA', 'COMPANY_UPI_PAYEE_NAME'] as const;
  const before = KEYS.map((key) => [key, process.env[key]] as const);
  beforeAll(() => {
    process.env.COMPANY_UPI_VPA = 'test@bank';
    process.env.COMPANY_UPI_PAYEE_NAME = 'Test Payee';
  });
  afterAll(() => {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('paying in the app switched off: no request is made, not even the one still waiting is shown again', async () => {
    const waiting = { code: 'PAY-1', status: 'pending', amountPaise: 49900, upiUri: 'upi://pay?x', qrSvg: '<svg/>' };
    const { service, firstHire } = make({ payOn: false, status: { payment: waiting, firstPlacement: { code: 'PL-00007', upgradePayment: { ...waiting, code: 'PAY-2' } } } });
    await expect(service.pay('acc-1', 'p-biz')).rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'PAYMENTS_OFF' }) });
    await expect(service.addGuarantee('acc-1', 'p-biz')).rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'PAYMENTS_OFF' }) });
    expect(firstHire.requestPayment).not.toHaveBeenCalled();
    expect(firstHire.requestUpgrade).not.toHaveBeenCalled();
    // The status still says what staff asked for, without a UPI link or QR code.
    const view = await service.status('acc-1', 'p-biz');
    expect(view.payment).toEqual({ code: 'PAY-1', status: 'pending', amountPaise: 49900 });
    expect(JSON.stringify(view)).not.toMatch(/upi:|<svg/);
  });

  it('shows the business its own first hire, without the internal business id', async () => {
    const { service, scope } = make();
    const view = await service.status('acc-1', 'p-biz');
    expect(scope.profile).toHaveBeenCalledWith('acc-1', 'p-biz', 'business');
    expect(view).not.toHaveProperty('businessId');
    expect(view).toMatchObject({ businessCode: 'BZ-00001', plan: 'starter', guarantee: { windowDays: 60, freeReplacements: 2, searchDays: 15 } });
  });

  it('another account\'s profile is refused before anything is read', async () => {
    const { service, firstHire } = make({ profileError: new CustomerApiError(404, 'PROFILE_NOT_FOUND', 'not yours') });
    await expect(service.status('acc-2', 'p-biz')).rejects.toBeInstanceOf(CustomerApiError);
    expect(firstHire.status).not.toHaveBeenCalled();
  });

  it('records the customer as the actor when choosing the plan; a wrong plan is a validation error', async () => {
    const { service, firstHire } = make();
    await expect(service.choosePlan('acc-1', 'p-biz', { plan: 'guarantee' })).resolves.toMatchObject({ plan: 'guarantee' });
    expect(firstHire.choosePlan).toHaveBeenCalledWith('biz-1', 'guarantee', { id: 'customer:acc-1', role: 'customer' });
    await expect(service.choosePlan('acc-1', 'p-biz', { plan: 'cheap' })).rejects.toMatchObject({ response: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
  });

  it('pays the ₹499: makes a request when none is waiting', async () => {
    const { service, firstHire } = make();
    const view = await service.pay('acc-1', 'p-biz');
    expect(firstHire.requestPayment).toHaveBeenCalledWith('biz-1', { id: 'customer:acc-1', role: 'customer' });
    expect(view.payment).toMatchObject({ amountPaise: 49900, upiUri: 'upi://pay?x' });
  });

  it('pressing Pay again shows the request still waiting instead of making a second one', async () => {
    const { service, firstHire } = make({ status: { payment: { code: 'PAY-1', status: 'pending', amountPaise: 49900, upiUri: 'upi://pay?x', qrSvg: '<svg/>' } } });
    await service.pay('acc-1', 'p-biz');
    expect(firstHire.requestPayment).not.toHaveBeenCalled();
  });

  it('a refusal from the rules (for example "sign the agreement first") reaches the app as NOT_ALLOWED', async () => {
    const { service, firstHire } = make();
    firstHire.requestPayment.mockRejectedValueOnce(new ConflictException('This business signed an earlier agreement'));
    await expect(service.pay('acc-1', 'p-biz')).rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'NOT_ALLOWED', message: 'This business signed an earlier agreement' }) });
  });

  it('adding the guarantee needs a first person; otherwise asks for the first placement\'s upgrade', async () => {
    const none = make();
    await expect(none.service.addGuarantee('acc-1', 'p-biz')).rejects.toMatchObject({ status: 409 });
    const withFirst = make({ status: { firstPlacement: { code: 'PL-00007', upgradePayment: null } } });
    await withFirst.service.addGuarantee('acc-1', 'p-biz');
    expect(withFirst.firstHire.requestUpgrade).toHaveBeenCalledWith('PL-00007', { id: 'customer:acc-1', role: 'customer' });
  });

  it('a manager or branch contact may look but not choose or pay (owner only)', async () => {
    const manager = make({ role: 'manager' });
    await expect(manager.service.status('acc-1', 'p-biz')).resolves.toMatchObject({ plan: 'starter' });
    await expect(manager.service.pay('acc-1', 'p-biz')).rejects.toMatchObject({ status: 403, response: expect.objectContaining({ code: 'NOT_ALLOWED' }) });
    await expect(manager.service.choosePlan('acc-1', 'p-biz', { plan: 'guarantee' })).rejects.toMatchObject({ status: 403 });
    const branch = make({ branchId: 'br-1' });
    await expect(branch.service.addGuarantee('acc-1', 'p-biz')).rejects.toMatchObject({ status: 403 });
    expect(manager.firstHire.requestPayment).not.toHaveBeenCalled();
  });

  it('an account being deleted cannot make a payment request', async () => {
    const deleting = make({ accountStatus: 'deletion_requested' });
    await expect(deleting.service.pay('acc-1', 'p-biz')).rejects.toMatchObject({ status: 409 });
    expect(deleting.firstHire.requestPayment).not.toHaveBeenCalled();
  });
});
