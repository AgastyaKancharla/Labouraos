import { moveCustomerAccountWithRecord } from './customer-phone-follow';

/** Staff finish a "lost old SIM" change (owner, 6 Dec 2026): the app account moves with the record. */
describe('moveCustomerAccountWithRecord', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');
  const OLD = '+918328444057';
  const NEW = '+919876543210';
  const input = { subjectType: 'job_seeker' as const, subjectId: 'js-1', subjectCode: 'JS-00013', oldPhone: OLD, newPhone: NEW, actorId: 'staff-ca-1', now: NOW };

  function setup(opts: { account?: boolean; other?: boolean } = {}) {
    const tx = {
      customerAccount: { update: jest.fn(async () => ({})) },
      customerIdentity: { updateMany: jest.fn(async () => ({ count: 1 })) },
      customerSession: { updateMany: jest.fn(async () => ({ count: 2 })) },
    };
    const findFirst = jest.fn()
      .mockResolvedValueOnce(opts.account === false ? null : { id: 'acc-1' })
      .mockResolvedValueOnce(opts.other ? { id: 'acc-9' } : null);
    const prisma = {
      customerAccount: { findFirst },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const audit = { log: jest.fn(async () => undefined) };
    return { prisma, tx, audit, findFirst };
  }

  it('moves the account on the old number that has a profile on this record, and ends its sessions', async () => {
    const { prisma, tx, audit, findFirst } = setup();
    await expect(moveCustomerAccountWithRecord(prisma as never, audit as never, input)).resolves.toBe('moved');
    expect(findFirst.mock.calls[0][0]).toMatchObject({ where: { profiles: { some: { status: 'active', jobSeekerId: 'js-1' } } } });
    expect(tx.customerAccount.update).toHaveBeenCalledWith({ where: { id: 'acc-1' }, data: { phone: NEW, phoneVerifiedAt: NOW } });
    expect(tx.customerIdentity.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { subject: NEW, verifiedAt: NOW } }));
    expect(tx.customerSession.updateMany).toHaveBeenCalledWith({ where: { accountId: 'acc-1', revokedAt: null }, data: { revokedAt: NOW, endedReason: 'phone_changed_by_staff' } });
    const row = (audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(row).toMatchObject({ actorId: 'staff-ca-1', action: 'customer.phone_changed_by_staff', entityCode: 'acc-1', after: { record: 'JS-00013', sessionsEnded: 2 } });
    expect(JSON.stringify(row)).not.toMatch(/9876543210|8328444057/);
  });

  it('no app account on that record: nothing happens', async () => {
    const { prisma, tx, audit } = setup({ account: false });
    await expect(moveCustomerAccountWithRecord(prisma as never, audit as never, input)).resolves.toBe('no_account');
    expect(tx.customerAccount.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('another app account already has the new number: the account is left alone and the skip is logged', async () => {
    const { prisma, tx, audit } = setup({ other: true });
    await expect(moveCustomerAccountWithRecord(prisma as never, audit as never, input)).resolves.toBe('skipped_new_number_has_account');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.customerSession.updateMany).not.toHaveBeenCalled();
    expect((audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ action: 'customer.phone_follow_skipped', after: expect.objectContaining({ reason: 'new_number_has_another_app_account' }) });
  });

  it('a business follows only an owner-level profile (not a branch), a partner its own record', async () => {
    const business = setup();
    await moveCustomerAccountWithRecord(business.prisma as never, business.audit as never, { ...input, subjectType: 'business', subjectId: 'b-1', subjectCode: 'BZ-00013' });
    expect(business.findFirst.mock.calls[0][0]).toMatchObject({ where: { profiles: { some: { status: 'active', businessId: 'b-1', branchId: null } } } });
    const partner = setup();
    await moveCustomerAccountWithRecord(partner.prisma as never, partner.audit as never, { ...input, subjectType: 'referral', subjectId: 'rf-1', subjectCode: 'RF-00002' });
    expect(partner.findFirst.mock.calls[0][0]).toMatchObject({ where: { profiles: { some: { status: 'active', referralId: 'rf-1' } } } });
  });

  it('test doubles without the customer tables are left alone', async () => {
    await expect(moveCustomerAccountWithRecord({} as never, undefined, input)).resolves.toBe('no_account');
  });
});
