import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ROLES_METADATA_KEY } from '../../common/rbac/roles.decorator';
import { CustomerDeletionDeskController } from './customer-deletion-desk.controller';
import { CustomerDeletionDeskService } from './customer-deletion-desk.service';

/** "Delete my account" from the app, handled by the CEO (docs/customer-app-api.md §11.1). */
describe('CustomerDeletionDeskService', () => {
  const NOW = new Date('2026-12-25T06:00:00.000Z');
  const ASKED = new Date('2026-12-20T05:00:00.000Z');
  const CEO = { id: 'ceo-1', role: 'ceo' };

  const seekerProfile = (extra: Record<string, unknown> = {}, record: Record<string, unknown> = {}) => ({
    id: 'p-js', kind: 'job_seeker', role: 'self', branchId: null, status: 'active', revokedAt: null, referral: null, business: null,
    jobSeeker: { id: 'js-1', code: 'JS-00013', name: 'Ravi Kumar', anonymisedAt: null, ...record }, ...extra,
  });
  const partnerProfile = (record: Record<string, unknown> = {}) => ({
    id: 'p-rf', kind: 'referral', role: 'self', branchId: null, status: 'active', revokedAt: null, jobSeeker: null, business: null,
    referral: { id: 'rf-1', code: 'RF-00007', name: 'Ravi Kumar', anonymisedAt: null, ...record },
  });
  const businessProfile = (role = 'owner') => ({
    id: 'p-bz', kind: 'business', role, branchId: null, status: 'active', revokedAt: null, jobSeeker: null, referral: null,
    business: { id: 'bz-1', code: 'BZ-00019', name: 'Test Bakery', anonymisedAt: null },
  });

  const requestRow = (extra: Record<string, unknown> = {}, profiles: unknown[] = [seekerProfile()]) => ({
    id: 'del-1', accountId: 'acc-1', status: 'in_progress', reason: 'Found a job', proof: 'pin', guaranteeRunning: false, refundLossAcknowledged: false,
    refundOwedAtRequest: false, dataRequestId: null, handledByStaffId: 'ceo-1', createdAt: ASKED,
    account: { id: 'acc-1', phone: '+910000000001', displayName: null, profiles }, ...extra,
  });

  function setup(opts: {
    row?: ReturnType<typeof requestRow> | null;
    flags?: { guaranteeRunning: boolean; refundOwed: boolean } | Error;
    counts?: { placement?: number; interview?: number; vacancy?: number; otherAccounts?: number };
    dataRequests?: Array<{ id: string; code: string; status: string }>;
    openDataRequest?: { id: string; code: string; status: string } | null;
    logged?: Record<string, unknown> | null;
    claimed?: number;
    refusal?: string;
  } = {}) {
    const row = opts.row === undefined ? requestRow() : opts.row;
    const prisma = {
      customerDeletionRequest: {
        findMany: jest.fn().mockResolvedValue(row ? [row] : []),
        findUnique: jest.fn().mockResolvedValue(row),
        updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      customerProfile: { count: jest.fn().mockResolvedValue(opts.counts?.otherAccounts ?? 0), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      customerIdentity: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      customerSession: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      customerDevice: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      appChat: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    customerWorkerLeftReport: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      customerReferralLead: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      customerAccount: { update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      placement: { count: jest.fn().mockResolvedValue(opts.counts?.placement ?? 0), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      // The shared erase check (erase-blockers.ts) reads the claim, the bypass flag and the unpaid money itself.
      replacementClaim: { findFirst: jest.fn().mockResolvedValue(null) },
      reviewFlag: { findFirst: jest.fn().mockResolvedValue(null) },
      payment: { findMany: jest.fn().mockResolvedValue(opts.refusal ? [{ type: 'activation' }] : []) },
      interview: { count: jest.fn().mockResolvedValue(opts.counts?.interview ?? 0) },
      vacancy: { count: jest.fn().mockResolvedValue(opts.counts?.vacancy ?? 0) },
      dataRequest: {
        findMany: jest.fn().mockResolvedValue(opts.dataRequests ?? []),
        findFirst: jest.fn().mockResolvedValue(opts.openDataRequest ?? null),
        findUnique: jest.fn().mockResolvedValue(opts.logged ?? null),
      },
      staff: { findUnique: jest.fn().mockResolvedValue({ id: 'ceo-1', name: 'Test CEO' }) },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(prisma));
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    let n = 0;
    const dataRequests = {
      create: jest.fn().mockImplementation(() => { n += 1; return Promise.resolve({ id: `dr-${n}`, code: `DR-0000${n}`, status: 'open' }); }),
      update: jest.fn().mockResolvedValue({}),
      close: jest.fn().mockResolvedValue({}),
    };
    const anonymisation = {
      anonymise: jest.fn().mockResolvedValue({}),
      canAnonymise: jest.fn().mockResolvedValue(opts.refusal ? { allowed: false, reason: opts.refusal } : { allowed: true }),
    };
    const flags = opts.flags ?? { guaranteeRunning: false, refundOwed: false };
    const requests = { deletionInfo: jest.fn().mockImplementation(() => (flags instanceof Error ? Promise.reject(flags) : Promise.resolve(flags))) };
    const service = new CustomerDeletionDeskService(prisma as never, { now: () => NOW } as never, audit as never, dataRequests as never, anonymisation as never, requests as never);
    return { service, prisma, audit, dataRequests, anonymisation, requests };
  }

  it('every route is for the CEO only, and the service refuses anyone else too', async () => {
    for (const handler of ['list', 'start', 'erase', 'close'] as const) {
      expect(Reflect.getMetadata(ROLES_METADATA_KEY, CustomerDeletionDeskController.prototype[handler])).toEqual(['ceo']);
    }
    const { service, prisma } = setup();
    for (const role of ['manager', 'finance', 'team_lead', 'call_agent']) {
      await expect(service.list({ id: 's', role })).rejects.toThrow(ForbiddenException);
      await expect(service.start({ id: 's', role }, 'del-1')).rejects.toThrow(ForbiddenException);
      await expect(service.erase({ id: 's', role }, 'del-1')).rejects.toThrow(ForbiddenException);
      await expect(service.close({ id: 's', role }, 'del-1', { outcome: 'done', outcomeNote: 'x' })).rejects.toThrow(ForbiddenException);
    }
    expect(prisma.customerDeletionRequest.findUnique).not.toHaveBeenCalled();
  });

  it('lists open requests oldest first, with the records, what they asked, the flags and the age', async () => {
    const { service, prisma } = setup({ row: requestRow({ status: 'requested', guaranteeRunning: true, refundLossAcknowledged: true, handledByStaffId: null }), flags: { guaranteeRunning: true, refundOwed: false } });
    const list = await service.list(CEO);
    expect(prisma.customerDeletionRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: { in: ['requested', 'in_progress'] } }, orderBy: { createdAt: 'asc' } }));
    expect(list.summary).toEqual({ open: 1, waiting: 1, inProgress: 0 });
    expect(list.rows[0]).toMatchObject({
      id: 'del-1', status: 'requested', ageDays: 5, reason: 'Found a job', handledBy: null, canErase: false,
      atRequest: { guaranteeRunning: true, refundOwed: false, refundLossAcknowledged: true }, now: { guaranteeRunning: true, refundOwed: false },
      profiles: [{ code: 'JS-00013', name: 'Ravi Kumar', kind: 'job_seeker', erasedAt: null, blockers: [] }],
    });
  });

  describe('start', () => {
    it('claims the request, logs an erasure request for each record and marks it in progress; audited without personal details', async () => {
      const { service, prisma, dataRequests, audit } = setup({ row: requestRow({ status: 'requested' }, [seekerProfile(), partnerProfile()]) });
      await service.start(CEO, 'del-1');
      expect(prisma.customerDeletionRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'del-1', status: 'requested' }, data: { status: 'in_progress', handledByStaffId: 'ceo-1' } });
      expect(dataRequests.create.mock.calls.map((c) => c[1])).toEqual([
        expect.objectContaining({ kind: 'erasure', subjectCode: 'JS-00013', receivedOn: '2026-12-20' }),
        expect.objectContaining({ kind: 'erasure', subjectCode: 'RF-00007', receivedOn: '2026-12-20' }),
      ]);
      expect(dataRequests.update).toHaveBeenCalledWith(CEO, 'dr-1', { status: 'in_progress' });
      expect(prisma.customerDeletionRequest.update).toHaveBeenCalledWith({ where: { id: 'del-1' }, data: { dataRequestId: 'dr-1' } });
      const row = audit.log.mock.calls.map((c) => c[0]).find((a) => a.action === 'customer.deletion_started');
      expect(row).toMatchObject({ actorId: 'ceo-1', entityCode: 'acc-1', after: { status: 'in_progress', dataRequests: ['DR-00001', 'DR-00002'] } });
      expect(JSON.stringify(row)).not.toMatch(/Ravi|0000000001|Found a job/);
    });

    it('takes an erasure request already open in the register instead of a second one', async () => {
      const { service, prisma, dataRequests } = setup({ row: requestRow({ status: 'requested' }), openDataRequest: { id: 'dr-9', code: 'DR-00009', status: 'in_progress' } });
      await service.start(CEO, 'del-1');
      expect(dataRequests.create).not.toHaveBeenCalled();
      expect(dataRequests.update).not.toHaveBeenCalled();
      expect(prisma.customerDeletionRequest.update).toHaveBeenCalledWith({ where: { id: 'del-1' }, data: { dataRequestId: 'dr-9' } });
    });

    it('a request cancelled or started meanwhile is refused and logs nothing', async () => {
      const { service, dataRequests, audit } = setup({ row: requestRow({ status: 'requested' }), claimed: 0 });
      await expect(service.start(CEO, 'del-1')).rejects.toThrow(ConflictException);
      expect(dataRequests.create).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('goes back to requested when the register refuses', async () => {
      const { service, prisma, dataRequests, audit } = setup({ row: requestRow({ status: 'requested' }) });
      dataRequests.create.mockRejectedValue(new Error('database down'));
      await expect(service.start(CEO, 'del-1')).rejects.toThrow('database down');
      expect(prisma.customerDeletionRequest.updateMany).toHaveBeenLastCalledWith({ where: { id: 'del-1', status: 'in_progress' }, data: { status: 'requested', handledByStaffId: null } });
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('an account with no record, or a business team member, starts with no DR- row', async () => {
      for (const profiles of [[], [businessProfile('manager')]]) {
        const { service, prisma, dataRequests } = setup({ row: requestRow({ status: 'requested' }, profiles) });
        await service.start(CEO, 'del-1');
        expect(dataRequests.create).not.toHaveBeenCalled();
        expect(prisma.customerDeletionRequest.update).not.toHaveBeenCalled();
      }
    });
  });

  describe('erase', () => {
    it('runs the shared anonymise service for every record, ends the links and is audited', async () => {
      const { service, prisma, anonymisation, audit } = setup({ row: requestRow({}, [seekerProfile(), partnerProfile()]) });
      await service.erase(CEO, 'del-1');
      expect(anonymisation.anonymise.mock.calls).toEqual([
        ['job_seeker', 'js-1', 'DPDP erasure request', 'ceo-1'],
        ['referral', 'rf-1', 'DPDP erasure request', 'ceo-1'],
      ]);
      expect(prisma.customerProfile.updateMany).toHaveBeenCalledWith({ where: { id: 'p-js', status: 'active' }, data: { status: 'revoked', revokedAt: NOW } });
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'customer.deletion_records_erased', after: { records: ['JS-00013', 'RF-00007'] } }));
    });

    it.each([
      ['a refund is owed', { flags: { guaranteeRunning: false, refundOwed: true } }, 'refund is still owed'],
      ['the refund check fails', { flags: new Error('database down') }, 'could not check if a refund is owed'],
      ['the guarantee runs and they did not accept losing it', { flags: { guaranteeRunning: true, refundOwed: false } }, 'has not confirmed'],
      ['a live placement (no rule yet)', { counts: { placement: 1 } }, 'live placement'],
      ['an open interview', { counts: { interview: 1 } }, 'open interview'],
      ['the anonymise service refuses', { refusal: 'Cannot anonymise: subject has unpaid money pending or approved' }, 'unpaid money'],
    ])('is refused, and erases nothing, while %s', async (_why, opts, message) => {
      const { service, anonymisation, audit } = setup({ ...opts, row: requestRow({}, [partnerProfile({ anonymisedAt: null }), seekerProfile()]) });
      await expect(service.erase(CEO, 'del-1')).rejects.toThrow(message);
      expect(anonymisation.anonymise).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('goes ahead while the guarantee runs when they accepted that deleting ends the refund', async () => {
      const { service, anonymisation } = setup({ row: requestRow({ guaranteeRunning: true, refundLossAcknowledged: true }), flags: { guaranteeRunning: true, refundOwed: false } });
      await service.erase(CEO, 'del-1');
      expect(anonymisation.anonymise).toHaveBeenCalledTimes(1);
    });

    it('never erases a business for a team member, while others use it, or with an open vacancy', async () => {
      const member = setup({ row: requestRow({}, [businessProfile('hr')]) });
      await expect(member.service.erase(CEO, 'del-1')).rejects.toThrow('not its owner');
      const shared = setup({ row: requestRow({}, [businessProfile()]), counts: { otherAccounts: 1 } });
      await expect(shared.service.erase(CEO, 'del-1')).rejects.toThrow('other people use this business');
      const hiring = setup({ row: requestRow({}, [businessProfile()]), counts: { vacancy: 2 } });
      await expect(hiring.service.erase(CEO, 'del-1')).rejects.toThrow('open vacancy');
      for (const t of [member, shared, hiring]) expect(t.anonymisation.anonymise).not.toHaveBeenCalled();
    });

    it('needs a started request', async () => {
      await expect(setup({ row: requestRow({ status: 'requested' }) }).service.erase(CEO, 'del-1')).rejects.toThrow('Start this request first');
      await expect(setup({ row: requestRow({ status: 'cancelled' }) }).service.erase(CEO, 'del-1')).rejects.toThrow(ConflictException);
      await expect(setup({ row: null }).service.erase(CEO, 'del-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('close', () => {
    const erased = () => seekerProfile({ status: 'revoked', revokedAt: NOW }, { name: 'Anonymised', anonymisedAt: NOW });

    it('done: closes the register, then the account with no personal data, sign-in, session, push token or link left', async () => {
      const { service, prisma, dataRequests, audit } = setup({ row: requestRow({ dataRequestId: 'dr-1' }, [erased()]), dataRequests: [{ id: 'dr-1', code: 'DR-00001', status: 'in_progress' }] });
      await expect(service.close(CEO, 'del-1', { outcome: 'done', outcomeNote: 'Erased and closed' })).resolves.toEqual({ id: 'del-1', status: 'done' });
      expect(dataRequests.close).toHaveBeenCalledWith(CEO, 'dr-1', { outcome: 'done', outcomeNote: 'Erased and closed' });
      expect(prisma.customerDeletionRequest.updateMany).toHaveBeenCalledWith({
        where: { id: 'del-1', status: 'in_progress' }, data: { status: 'done', handledByStaffId: 'ceo-1', handledAt: NOW, outcomeNote: 'Erased and closed' },
      });
      expect(prisma.customerIdentity.deleteMany).toHaveBeenCalledWith({ where: { accountId: 'acc-1' } });
      expect(prisma.customerSession.updateMany).toHaveBeenCalledWith({ where: { accountId: 'acc-1', revokedAt: null }, data: { revokedAt: NOW, endedReason: 'deleted' } });
      expect(prisma.customerDevice.updateMany.mock.calls[0][0].data).toMatchObject({ pushToken: null });
      expect(prisma.customerWorkerLeftReport.updateMany).toHaveBeenCalledWith({ where: { accountId: 'acc-1' }, data: { accountId: null } });
      expect(prisma.customerReferralLead.updateMany).toHaveBeenCalledWith({ where: { accountId: 'acc-1' }, data: { accountId: null } });
      expect(prisma.customerAccount.update).toHaveBeenCalledWith({
        where: { id: 'acc-1' }, data: expect.objectContaining({ status: 'deleted', deletedAt: NOW, phone: null, email: null, displayName: null, pinHash: null, pinSetAt: null }),
      });
      const row = audit.log.mock.calls.map((c) => c[0]).find((a) => a.action === 'customer.deletion_done');
      expect(row).toMatchObject({ after: { status: 'done', accountStatus: 'deleted' } });
      expect(JSON.stringify(row)).not.toContain('Erased and closed');
    });

    it('done is refused until every record is erased and no refund is owed', async () => {
      const notErased = setup();
      await expect(notErased.service.close(CEO, 'del-1', { outcome: 'done', outcomeNote: 'x' })).rejects.toThrow('Erase first: JS-00013');
      const owed = setup({ row: requestRow({}, [erased()]), flags: { guaranteeRunning: false, refundOwed: true } });
      await expect(owed.service.close(CEO, 'del-1', { outcome: 'done', outcomeNote: 'x' })).rejects.toThrow('refund is still owed');
      const unlinked = setup({ row: requestRow({ dataRequestId: 'dr-1' }, []), logged: { code: 'DR-00001', status: 'in_progress', subjectId: 'js-1', subjectCode: 'JS-00013' } });
      await expect(unlinked.service.close(CEO, 'del-1', { outcome: 'done', outcomeNote: 'x' })).rejects.toThrow('no longer linked');
      for (const t of [notErased, owed, unlinked]) {
        expect(t.dataRequests.close).not.toHaveBeenCalled();
        expect(t.prisma.customerAccount.update).not.toHaveBeenCalled();
      }
    });

    it('refused: the register says refused and the account works again; nothing is erased', async () => {
      const { service, prisma, dataRequests, anonymisation, audit } = setup({ dataRequests: [{ id: 'dr-1', code: 'DR-00001', status: 'in_progress' }] });
      await service.close(CEO, 'del-1', { outcome: 'refused', outcomeNote: 'Asked by mistake, told on a call' });
      expect(dataRequests.close).toHaveBeenCalledWith(CEO, 'dr-1', { outcome: 'refused', outcomeNote: 'Asked by mistake, told on a call' });
      expect(prisma.customerAccount.updateMany).toHaveBeenCalledWith({ where: { id: 'acc-1', status: 'deletion_requested' }, data: { status: 'active' } });
      expect(prisma.customerIdentity.deleteMany).not.toHaveBeenCalled();
      expect(anonymisation.anonymise).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'customer.deletion_refused' }));
    });

    it('cannot be refused once a record is erased', async () => {
      const { service, dataRequests } = setup({ row: requestRow({}, [erased(), partnerProfile()]) });
      await expect(service.close(CEO, 'del-1', { outcome: 'refused', outcomeNote: 'x' })).rejects.toThrow('already erased');
      expect(dataRequests.close).not.toHaveBeenCalled();
    });

    it('needs a known outcome and a note with no phone or ID number', async () => {
      const { service, prisma } = setup();
      for (const dto of [{ outcome: 'withdrawn', outcomeNote: 'x' }, { outcome: 'done' }, { outcome: 'done', outcomeNote: '  ' }, { outcome: 'done', outcomeNote: 'told on 00000 00001' }]) {
        await expect(service.close(CEO, 'del-1', dto)).rejects.toThrow(BadRequestException);
      }
      expect(prisma.customerDeletionRequest.findUnique).not.toHaveBeenCalled();
    });
  });
});
