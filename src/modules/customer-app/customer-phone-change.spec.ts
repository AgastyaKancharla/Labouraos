import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerPhoneChangeService, PHONE_CHANGE_IN_USE_MESSAGE } from './customer-phone-change.service';

/** "Change my mobile number" in the Laboura app (owner, 6 Dec 2026). */
describe('CustomerPhoneChangeService', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');
  const OLD = '+918328444057';
  const NEW = '+919876543210';
  const ctx = { ip: '1.2.3.4', installationId: 'inst-1' };

  function setup(opts: { taken?: 'account' | 'jobSeeker' | 'referral' | 'business'; banned?: boolean; status?: string; stepUp?: boolean; openRequest?: boolean; businessRole?: string } = {}) {
    const tx = {
      customerAccount: { update: jest.fn(async () => ({})) },
      customerIdentity: { updateMany: jest.fn(async () => ({ count: 1 })) },
      jobSeeker: { update: jest.fn(async () => ({})) },
      referral: { update: jest.fn(async () => ({})) },
      business: { update: jest.fn(async () => ({})), updateMany: jest.fn(async () => ({ count: 1 })) },
      businessBranch: { updateMany: jest.fn(async () => ({ count: 0 })) },
      customerSession: { updateMany: jest.fn(async () => ({ count: 2 })) },
      $executeRaw: jest.fn(async () => 1),
      callbackTask: {
        findFirst: jest.fn(async () => (opts.openRequest ? { id: 'cb-1' } : null)),
        create: jest.fn(async () => ({ id: 'cb-new' })),
      },
    };
    const found = (kind: string) => jest.fn(async () => (opts.taken === kind ? { id: 'someone-else' } : null));
    const prisma = {
      customerAccount: {
        findUniqueOrThrow: jest.fn(async () => ({ phone: OLD, phoneVerifiedAt: new Date('2026-11-30T00:00:00Z'), status: opts.status ?? 'active' })),
        findFirst: found('account'),
      },
      jobSeeker: { findFirst: found('jobSeeker') },
      referral: { findFirst: found('referral') },
      business: { findFirst: found('business') },
      permanentBan: { findFirst: jest.fn(async () => (opts.banned ? { id: 'ban-1' } : null)), findMany: jest.fn(async () => (opts.banned ? [{ id: 'ban-1' }] : [])) },
      customerProfile: {
        findMany: jest.fn(async () => [
          { id: 'p-js', role: 'self', jobSeekerId: 'js-1', jobSeeker: { id: 'js-1', code: 'JS-00013', phone: OLD }, referral: null, business: null, branch: null },
          { id: 'p-rf', role: 'self', jobSeeker: null, referral: { id: 'rf-1', code: 'RF-00002', phone: '8328444057' }, business: null, branch: null },
          { id: 'p-bz', role: opts.businessRole ?? 'owner', jobSeeker: null, referral: null, business: { id: 'b-1', code: 'BZ-00013', phone: OLD, additionalContactPhone: OLD }, branch: null },
          // A business this person was invited to keeps its own number.
          { id: 'p-other', role: 'manager', jobSeeker: null, referral: null, business: { id: 'b-2', code: 'BZ-00020', phone: '+919000000001', additionalContactPhone: null }, branch: null },
        ]),
      },
      callbackTask: tx.callbackTask,
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const signIn = {
      assertFreshStepUp: jest.fn(async () => {
        if (opts.stepUp === false) throw new CustomerApiError(403, 'STEP_UP_REQUIRED', 'Confirm with a fresh code sent to your mobile', { purpose: 'change_phone' });
      }),
      sendChangePhoneCode: jest.fn(async () => ({ requestId: 'req-new', resendAvailableAt: NOW, resendsLeft: 3 })),
      checkChangePhoneCode: jest.fn(async () => undefined),
      consumeStepUp: jest.fn(async () => undefined),
    };
    const accounts = { me: jest.fn(async () => ({ id: 'acc-1', phone: NEW })) };
    const audit = { log: jest.fn(async () => undefined) };
    const publicLinks = { revokeActive: jest.fn(async () => ({ count: 1 })) };
    const messaging = { sendPreferWhatsApp: jest.fn(async () => undefined) };
    const service = new CustomerPhoneChangeService(prisma as never, { now: () => NOW } as never, signIn as never, accounts as never, audit as never, publicLinks as never, messaging as never);
    return { service, prisma, tx, signIn, accounts, audit, publicLinks, messaging };
  }

  async function errorOf(promise: Promise<unknown>): Promise<Record<string, unknown>> {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(CustomerApiError);
      return { status: (error as CustomerApiError).getStatus(), ...((error as CustomerApiError).getResponse() as Record<string, unknown>) };
    }
    throw new Error('expected an error');
  }

  it('needs the code to the current number first (step-up change_phone)', async () => {
    const { service, signIn } = setup({ stepUp: false });
    await expect(errorOf(service.send('acc-1', 'sess-1', { newPhone: '9876543210' }, ctx))).resolves.toMatchObject({ status: 403, code: 'STEP_UP_REQUIRED', purpose: 'change_phone' });
    expect(signIn.sendChangePhoneCode).not.toHaveBeenCalled();
    await expect(errorOf(service.verify('acc-1', 'sess-1', { newPhone: '9876543210', requestId: 'req-new', code: '123456' }, ctx))).resolves.toMatchObject({ status: 403 });
  });

  it('then sends a code to the new number', async () => {
    const { service, signIn } = setup();
    await expect(service.send('acc-1', 'sess-1', { newPhone: '98765 43210' }, ctx)).resolves.toMatchObject({ requestId: 'req-new' });
    expect(signIn.assertFreshStepUp).toHaveBeenCalledWith('sess-1', 'change_phone');
    expect(signIn.sendChangePhoneCode).toHaveBeenCalledWith('acc-1', NEW, expect.any(Object), ctx);
  });

  it('refuses the same number and a number that is not a mobile', async () => {
    const { service } = setup();
    await expect(errorOf(service.send('acc-1', 'sess-1', { newPhone: '8328444057' }, ctx))).resolves.toMatchObject({ status: 400, field: 'newPhone' });
    await expect(errorOf(service.send('acc-1', 'sess-1', { newPhone: '12345' }, ctx))).resolves.toMatchObject({ status: 400, code: 'PHONE_INVALID', field: 'newPhone' });
  });

  it.each(['account', 'jobSeeker', 'referral', 'business'] as const)('a number already on another %s gets the one generic answer', async (taken) => {
    const { service, signIn } = setup({ taken });
    const error = await errorOf(service.send('acc-1', 'sess-1', { newPhone: NEW }, ctx));
    expect(error).toMatchObject({ status: 409, code: 'PHONE_IN_USE', message: PHONE_CHANGE_IN_USE_MESSAGE });
    expect(signIn.sendChangePhoneCode).not.toHaveBeenCalled();
  });

  it('a banned number gets the same generic answer (never the word ban)', async () => {
    const { service } = setup({ banned: true });
    const error = await errorOf(service.send('acc-1', 'sess-1', { newPhone: NEW }, ctx));
    expect(error).toMatchObject({ status: 409, code: 'PHONE_IN_USE', message: PHONE_CHANGE_IN_USE_MESSAGE });
  });

  it('an account being deleted cannot change its number', async () => {
    const { service } = setup({ status: 'deletion_requested' });
    await expect(errorOf(service.send('acc-1', 'sess-1', { newPhone: NEW }, ctx))).resolves.toMatchObject({ status: 409, code: 'DELETION_PENDING' });
  });

  it('the new code moves the account, its sign-in and every record on the old number, ends other sessions and tells the old number', async () => {
    const { service, tx, signIn, audit, publicLinks, messaging, accounts } = setup();
    await expect(service.verify('acc-1', 'sess-1', { newPhone: NEW, requestId: 'req-new', code: '123456' }, ctx)).resolves.toEqual({ account: { id: 'acc-1', phone: NEW } });
    expect(signIn.checkChangePhoneCode).toHaveBeenCalledWith('acc-1', NEW, 'req-new', '123456', ctx);
    expect(signIn.consumeStepUp).toHaveBeenCalledWith('sess-1', 'change_phone');
    expect(tx.customerAccount.update).toHaveBeenCalledWith({ where: { id: 'acc-1' }, data: { phone: NEW, phoneVerifiedAt: NOW } });
    expect(tx.customerIdentity.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ accountId: 'acc-1', provider: 'phone' }), data: { subject: NEW, verifiedAt: NOW } }));
    expect(tx.jobSeeker.update).toHaveBeenCalledWith({ where: { id: 'js-1' }, data: { phone: NEW, phoneVerified: true } });
    expect(tx.referral.update).toHaveBeenCalledWith({ where: { id: 'rf-1' }, data: { phone: NEW, phoneVerified: true } });
    expect(tx.business.update).toHaveBeenCalledTimes(1);
    expect(tx.business.update).toHaveBeenCalledWith({ where: { id: 'b-1' }, data: { phone: NEW, phoneVerified: true } });
    expect(tx.customerSession.updateMany).toHaveBeenCalledWith({ where: { accountId: 'acc-1', id: { not: 'sess-1' }, revokedAt: null }, data: { revokedAt: NOW, endedReason: 'phone_changed' } });
    expect(publicLinks.revokeActive).toHaveBeenCalledWith('registration', 'job_seeker', 'js-1', NOW);
    expect(publicLinks.revokeActive).toHaveBeenCalledWith('referral_registration', 'referral', 'rf-1', NOW);
    // The old number is told once per record that moved.
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledTimes(3);
    for (const call of messaging.sendPreferWhatsApp.mock.calls as unknown as Array<[Record<string, unknown>]>) {
      expect(call[0]).toMatchObject({ template: 'phone_number_changed', recipientPhone: OLD, variables: expect.objectContaining({ newLast4: '3210' }) });
    }
    const row = (audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(row).toMatchObject({ action: 'customer.phone_changed', entityType: 'customer_account', after: expect.objectContaining({ records: ['JS-00013', 'RF-00002', 'BZ-00013'], otherSessionsEnded: 2 }) });
    expect(JSON.stringify(row)).not.toMatch(/9876543210|8328444057/);
    expect(accounts.me).toHaveBeenCalledWith('acc-1');
  });

  it("a manager whose number is the business's contact number cannot move it (owner only, Codex #291)", async () => {
    const { service, prisma } = setup({ businessRole: 'manager' });
    const error = await errorOf(service.verify('acc-1', 'sess-1', { newPhone: NEW, requestId: 'req-new', code: '123456' }, ctx));
    expect(error).toMatchObject({ status: 409, code: 'NOT_ALLOWED' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a wrong code changes nothing and keeps the step-up', async () => {
    const { service, signIn, prisma } = setup();
    signIn.checkChangePhoneCode.mockRejectedValueOnce(new CustomerApiError(400, 'OTP_INVALID', 'Wrong code'));
    await expect(errorOf(service.verify('acc-1', 'sess-1', { newPhone: NEW, requestId: 'req-new', code: '000000' }, ctx))).resolves.toMatchObject({ code: 'OTP_INVALID' });
    expect(signIn.consumeStepUp).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a number taken between the check and the swap is the generic answer too', async () => {
    const { service, prisma } = setup();
    const { Prisma } = jest.requireActual('@prisma/client');
    prisma.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'x' }));
    await expect(errorOf(service.verify('acc-1', 'sess-1', { newPhone: NEW, requestId: 'req-new', code: '123456' }, ctx))).resolves.toMatchObject({ status: 409, code: 'PHONE_IN_USE' });
  });

  describe("I don't have my old number (lost SIM)", () => {
    it('needs no step-up, refuses an unusable number with the generic answer, and sends a code to the new number', async () => {
      const { service, signIn } = setup({ stepUp: false });
      await expect(service.lostOldSend('acc-1', { newPhone: '9876543210' }, ctx)).resolves.toMatchObject({ requestId: 'req-new' });
      expect(signIn.assertFreshStepUp).not.toHaveBeenCalled();
      expect(signIn.sendChangePhoneCode).toHaveBeenCalledWith('acc-1', NEW, expect.any(Object), ctx);
      const taken = setup({ taken: 'account' });
      await expect(errorOf(taken.service.lostOldSend('acc-1', { newPhone: NEW }, ctx))).resolves.toMatchObject({ status: 409, code: 'PHONE_IN_USE' });
      await expect(errorOf(taken.service.lostOldSend('acc-1', { newPhone: OLD }, ctx))).resolves.toMatchObject({ status: 400, field: 'newPhone' });
    });

    it('the new code puts the new number on the missed-call list and swaps nothing', async () => {
      const { service, prisma, tx, signIn, audit } = setup();
      await expect(service.lostOldVerify('acc-1', { newPhone: NEW, requestId: 'req-new', code: '123456' }, ctx)).resolves.toEqual({ requested: true });
      expect(signIn.checkChangePhoneCode).toHaveBeenCalledWith('acc-1', NEW, 'req-new', '123456', ctx);
      expect(prisma.callbackTask.create).toHaveBeenCalledWith({
        data: {
          callId: 'phone-change:acc-1:req-new',
          phone: NEW,
          jobSeekerId: 'js-1',
          callerName: 'Change of mobile (old SIM lost) · JS-00013, RF-00002, BZ-00013, BZ-00020',
          status: 'pending',
        },
      });
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
      expect(tx.customerAccount.update).not.toHaveBeenCalled();
      const row = (audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0];
      expect(row).toMatchObject({ action: 'customer.phone_change_requested', entityCode: 'acc-1' });
      expect(JSON.stringify(row)).not.toMatch(/9876543210|8328444057/);
    });

    it('one open request per account: a second one answers alreadyOpen without a new row', async () => {
      const { service, prisma, signIn } = setup({ openRequest: true });
      await expect(service.lostOldVerify('acc-1', { newPhone: NEW, requestId: 'req-2', code: '123456' }, ctx)).resolves.toEqual({ requested: true, alreadyOpen: true });
      expect(prisma.callbackTask.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { callId: { startsWith: 'phone-change:acc-1:' }, status: { in: ['pending', 'assigned'] } } }));
      expect(prisma.callbackTask.create).not.toHaveBeenCalled();
      expect(signIn.checkChangePhoneCode).not.toHaveBeenCalled();
    });

    it('two codes verified at once make one request: the open check runs again under the per-account lock (Codex #291)', async () => {
      const { service, tx } = setup();
      // Free at the first look, taken by the time this request holds the lock.
      tx.callbackTask.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'cb-raced' });
      await expect(service.lostOldVerify('acc-1', { newPhone: NEW, requestId: 'req-b', code: '123456' }, ctx)).resolves.toEqual({ requested: true, alreadyOpen: true });
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
      expect(tx.callbackTask.create).not.toHaveBeenCalled();
    });

    it('the same code sent twice is already on the list', async () => {
      const { service, prisma, audit } = setup();
      const { Prisma } = jest.requireActual('@prisma/client');
      prisma.callbackTask.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'x' }));
      await expect(service.lostOldVerify('acc-1', { newPhone: NEW, requestId: 'req-new', code: '123456' }, ctx)).resolves.toEqual({ requested: true, alreadyOpen: true });
      expect(audit.log).not.toHaveBeenCalled();
    });
  });
});
