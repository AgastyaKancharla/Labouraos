import { moveCustomerAccountWithRecord } from './customer-phone-follow';

/** Staff finish a "lost old SIM" change (owner, 6 Dec 2026): the app account moves with the record. */
describe('moveCustomerAccountWithRecord', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');
  const OLD = '+918328444057';
  const NEW = '+919876543210';
  const input = { subjectType: 'job_seeker' as const, subjectId: 'js-1', subjectCode: 'JS-00013', oldPhone: OLD, newPhone: NEW, actorId: 'staff-ca-1', now: NOW };

  type Profile = { role?: string; jobSeeker?: unknown; referral?: unknown; business?: unknown; branch?: unknown };
  function setup(opts: { account?: boolean; other?: boolean; profiles?: Profile[]; clash?: 'referral' | 'business'; banned?: boolean } = {}) {
    const tx = {
      customerAccount: { update: jest.fn(async () => ({})) },
      customerIdentity: { updateMany: jest.fn(async () => ({ count: 1 })) },
      customerSession: { updateMany: jest.fn(async () => ({ count: 2 })) },
      jobSeeker: { update: jest.fn(async () => ({})) },
      referral: { update: jest.fn(async () => ({})) },
      business: { update: jest.fn(async () => ({})), updateMany: jest.fn(async () => ({ count: 0 })) },
      businessBranch: { updateMany: jest.fn(async () => ({ count: 1 })) },
      publicLink: { updateMany: jest.fn(async () => ({ count: 1 })) },
    };
    const findFirst = jest.fn()
      .mockResolvedValueOnce(opts.account === false ? null : { id: 'acc-1' })
      .mockResolvedValueOnce(opts.other ? { id: 'acc-9' } : null);
    const prisma = {
      customerAccount: { findFirst },
      customerProfile: {
        findMany: jest.fn(async () => opts.profiles ?? [
          // The record staff just changed (already on the new number).
          { jobSeeker: { id: 'js-1', code: 'JS-00013', phone: NEW }, referral: null, business: null, branch: null },
        ]),
      },
      jobSeeker: { findFirst: jest.fn(async () => null) },
      referral: { findFirst: jest.fn(async () => (opts.clash === 'referral' ? { id: 'rf-other' } : null)) },
      business: { findFirst: jest.fn(async () => (opts.clash === 'business' ? { id: 'b-other' } : null)) },
      permanentBan: { findFirst: jest.fn(async () => (opts.banned ? { id: 'ban-1' } : null)) },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const audit = { log: jest.fn(async () => undefined) };
    const messaging = { sendPreferWhatsApp: jest.fn(async () => undefined) };
    return { prisma, tx, audit, findFirst, messaging };
  }

  it('moves the account on the old number that has a profile on this record, and ends its sessions', async () => {
    const { prisma, tx, audit, findFirst } = setup();
    await expect(moveCustomerAccountWithRecord(prisma as never, audit as never, input)).resolves.toBe('moved');
    expect(findFirst.mock.calls[0][0]).toMatchObject({ where: { profiles: { some: { status: 'active', jobSeekerId: 'js-1' } } } });
    expect(tx.customerAccount.update).toHaveBeenCalledWith({ where: { id: 'acc-1' }, data: { phone: NEW, phoneVerifiedAt: NOW } });
    expect(tx.customerIdentity.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { subject: NEW, verifiedAt: NOW } }));
    expect(tx.customerSession.updateMany).toHaveBeenCalledWith({ where: { accountId: 'acc-1', revokedAt: null }, data: { revokedAt: NOW, endedReason: 'phone_changed_by_staff' } });
    const row = (audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(row).toMatchObject({ actorId: 'staff-ca-1', action: 'customer.phone_changed_by_staff', entityCode: 'acc-1', after: { record: 'JS-00013', sessionsEnded: 2, otherRecordsMoved: [] } });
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

  it("a business follows only its owner's profile (not a manager's or a branch's), a partner its own record", async () => {
    const business = setup();
    await moveCustomerAccountWithRecord(business.prisma as never, business.audit as never, { ...input, subjectType: 'business', subjectId: 'b-1', subjectCode: 'BZ-00013' });
    expect(business.findFirst.mock.calls[0][0]).toMatchObject({ where: { profiles: { some: { status: 'active', businessId: 'b-1', branchId: null, role: 'owner' } } } });
    const partner = setup();
    await moveCustomerAccountWithRecord(partner.prisma as never, partner.audit as never, { ...input, subjectType: 'referral', subjectId: 'rf-1', subjectCode: 'RF-00002' });
    expect(partner.findFirst.mock.calls[0][0]).toMatchObject({ where: { profiles: { some: { status: 'active', referralId: 'rf-1' } } } });
  });

  it('test doubles without the customer tables are left alone', async () => {
    await expect(moveCustomerAccountWithRecord({} as never, undefined, input)).resolves.toBe('no_account');
  });

  it("moves the account's OTHER records on the old number too (so no profile is revoked) and tells the old number", async () => {
    const { prisma, tx, audit, messaging } = setup({
      profiles: [
        { jobSeeker: { id: 'js-1', code: 'JS-00013', phone: NEW }, referral: null, business: null, branch: null },
        { jobSeeker: null, referral: { id: 'rf-1', code: 'RF-00002', phone: '8328444057' }, business: null, branch: null },
        { role: 'owner', jobSeeker: null, referral: null, business: { id: 'b-1', code: 'BZ-00013', phone: OLD }, branch: null },
        // A business where he is only the manager on the same number: its number stays (owner only), logged.
        { role: 'manager', jobSeeker: null, referral: null, business: { id: 'b-4', code: 'BZ-00040', phone: OLD }, branch: null },
        // Another business's branch where he is the contact.
        { jobSeeker: null, referral: null, business: { id: 'b-3', code: 'BZ-00030', phone: '+919000000003' }, branch: { id: 'br-1', contactPersonPhone: OLD } },
        // A business he was invited to keeps its own number.
        { jobSeeker: null, referral: null, business: { id: 'b-2', code: 'BZ-00020', phone: '+919000000001' }, branch: null },
      ],
    });
    await expect(moveCustomerAccountWithRecord(prisma as never, audit as never, { ...input, messaging: messaging as never })).resolves.toBe('moved');
    expect(tx.jobSeeker.update).not.toHaveBeenCalled();
    expect(tx.referral.update).toHaveBeenCalledWith({ where: { id: 'rf-1' }, data: { phone: NEW, phoneVerified: true } });
    expect(tx.business.update).toHaveBeenCalledTimes(1);
    expect(tx.business.update).toHaveBeenCalledWith({ where: { id: 'b-1' }, data: { phone: NEW, phoneVerified: true } });
    expect(tx.businessBranch.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { in: ['br-1'] } }), data: { contactPersonPhone: NEW } }));
    expect(tx.publicLink.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ purpose: 'referral_registration', subjectId: { in: ['rf-1'] } }) }));
    // One notice per OTHER record that moved (the edited record is told by its own edit).
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledTimes(2);
    expect((messaging.sendPreferWhatsApp.mock.calls as unknown as Array<[Record<string, unknown>]>).map((c) => [c[0].subjectType, c[0].recipientPhone])).toEqual([['referral', OLD], ['business', OLD]]);
    expect((audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ after: expect.objectContaining({ otherRecordsMoved: ['RF-00002', 'BZ-00013'], branches: 1 }) });
    expect((audit.log.mock.calls as unknown as Array<[Record<string, unknown>]>).map((c) => c[0])).toContainEqual(expect.objectContaining({ action: 'customer.phone_follow_record_skipped', entityCode: 'BZ-00040', after: expect.objectContaining({ reason: 'business_number_owner_only' }) }));
  });

  it('skips (and logs) another record whose move would clash or whose new number is banned; the account still moves', async () => {
    const profiles = [
      { jobSeeker: { id: 'js-1', code: 'JS-00013', phone: NEW }, referral: null, business: null, branch: null },
      { jobSeeker: null, referral: { id: 'rf-1', code: 'RF-00002', phone: OLD }, business: null, branch: null },
    ];
    const clash = setup({ profiles, clash: 'referral' });
    await expect(moveCustomerAccountWithRecord(clash.prisma as never, clash.audit as never, { ...input, messaging: clash.messaging as never })).resolves.toBe('moved');
    expect(clash.tx.customerAccount.update).toHaveBeenCalled();
    expect(clash.tx.referral.update).not.toHaveBeenCalled();
    expect(clash.messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
    const logged = (clash.audit.log.mock.calls as unknown as Array<[Record<string, unknown>]>).map((c) => c[0]);
    expect(logged).toContainEqual(expect.objectContaining({ action: 'customer.phone_follow_record_skipped', entityType: 'referral', entityCode: 'RF-00002', after: expect.objectContaining({ reason: 'new_number_on_another_record' }) }));
    const banned = setup({ profiles, banned: true });
    await moveCustomerAccountWithRecord(banned.prisma as never, banned.audit as never, input);
    expect(banned.tx.referral.update).not.toHaveBeenCalled();
    expect((banned.audit.log.mock.calls as unknown as Array<[Record<string, unknown>]>).map((c) => c[0])).toContainEqual(expect.objectContaining({ action: 'customer.phone_follow_record_skipped', after: expect.objectContaining({ reason: 'new_number_banned' }) }));
  });
});

