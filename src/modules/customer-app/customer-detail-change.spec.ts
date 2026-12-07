import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ROLES_METADATA_KEY } from '../../common/rbac/roles.decorator';
import { CustomerDetailChangeController } from './customer-detail-change.controller';
import { CustomerDetailChangeService, matchesIdCheck, normalisedName } from './customer-detail-change.service';

/** "Change of details" waiting for the Laboura team (owner, 7 Dec 2026). */
describe('matchesIdCheck', () => {
  const id = { name: 'R.K. Ravi  Kumar', dateOfBirth: '1995-04-02', gender: 'M' };

  it('name: the same after case, spaces and dots', () => {
    expect(normalisedName(' r. k.  RAVI kumar ')).toBe('r k ravi kumar');
    expect(matchesIdCheck('name', 'r k ravi kumar', id)).toBe(true);
    expect(matchesIdCheck('name', 'RK Ravi Kumar', id)).toBe(false);
    expect(matchesIdCheck('name', 'Ravi Kumar', id)).toBe(false);
  });

  it('date of birth exactly; a card with only the year never matches', () => {
    expect(matchesIdCheck('dateOfBirth', '1995-04-02', id)).toBe(true);
    expect(matchesIdCheck('dateOfBirth', '1995-04-03', id)).toBe(false);
    expect(matchesIdCheck('dateOfBirth', '1995-01-01', { ...id, dateOfBirth: '1995' })).toBe(false);
  });

  it('gender: the typed value against the card letter', () => {
    expect(matchesIdCheck('gender', 'male', id)).toBe(true);
    expect(matchesIdCheck('gender', 'female', id)).toBe(false);
  });

  it('nothing recorded: no match', () => {
    expect(matchesIdCheck('name', 'Ravi Kumar', null)).toBe(false);
    expect(matchesIdCheck('gender', 'male', { name: 'Ravi', dateOfBirth: null, gender: null })).toBe(false);
  });
});

describe('CustomerDetailChangeService', () => {
  const NOW = new Date('2026-12-07T06:00:00.000Z');
  const seeker = { id: 'js-1', code: 'JS-00013', name: 'Ravi Kumar', registeredByStaffId: 'ca-1', assignedStaffId: null, anonymisedAt: null };

  function setup(opts: { pending?: Array<Record<string, unknown>>; openCallback?: { id: string } | null; change?: Record<string, unknown> | null; team?: string[]; seekerRow?: Record<string, unknown> } = {}) {
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      customerPendingDetailChange: {
        findMany: jest.fn()
          .mockResolvedValueOnce(opts.pending ?? [])
          .mockResolvedValue([{ field: 'name' }, { field: 'dateOfBirth' }]),
        updateMany: jest.fn(async () => ({ count: 1 })),
        create: jest.fn(async () => ({})),
      },
      customerCallbackRequest: {
        findFirst: jest.fn(async () => opts.openCallback ?? null),
        create: jest.fn(async () => ({ id: 'cb-1' })),
        update: jest.fn(async () => ({ id: 'cb-0' })),
      },
      jobSeeker: { update: jest.fn(async () => ({})) },
      referral: { update: jest.fn(async () => ({})) },
    };
    const prisma = {
      ...tx,
      jobSeeker: { findUnique: jest.fn(async () => ({ ...seeker, ...opts.seekerRow })), update: tx.jobSeeker.update, count: jest.fn(async () => 1) },
      referral: { findUnique: jest.fn(async () => null), update: tx.referral.update },
      customerPendingDetailChange: {
        ...tx.customerPendingDetailChange,
        findFirst: jest.fn(async () => (opts.change === undefined
          ? { id: 'chg-1', subjectType: 'job_seeker', subjectId: 'js-1', field: 'name', requestedValue: 'Ravi Shankar', status: 'pending' }
          : opts.change)),
        findMany: jest.fn(async () => []),
      },
      identityVerification: { findMany: jest.fn(async () => []) },
      referralIdentityVerification: { findMany: jest.fn(async () => []) },
      idCheckDetail: { findMany: jest.fn(async () => []) },
      signupTracker: { findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []) },
      staff: { findMany: jest.fn(async () => (opts.team ?? []).map((id) => ({ id }))) },
      $transaction: jest.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
    };
    const audit = { log: jest.fn(async () => undefined) };
    const pricing = { current: jest.fn(async () => ({ adultMinimumAge: 18 })) };
    const service = new CustomerDetailChangeService(prisma as never, { now: () => NOW } as never, audit as never, pricing as never);
    return { service, prisma, tx, audit };
  }

  describe('request (from the app)', () => {
    const subject = { type: 'job_seeker' as const, id: 'js-1', code: 'JS-00013' };
    const who = { accountId: 'acc-1', profileId: 'p-1' };

    it('keeps each value as a pending change and opens a "Change of details" call task with labels only', async () => {
      const { service, tx, audit } = setup();
      const added = await service.request(subject, who, [{ field: 'name', value: 'Ravi Shankar' }, { field: 'dateOfBirth', value: '1995-05-02' }]);
      expect(added).toEqual(['name', 'dateOfBirth']);
      expect(tx.$executeRaw).toHaveBeenCalled();
      expect(tx.customerPendingDetailChange.create).toHaveBeenCalledWith({ data: expect.objectContaining({ subjectType: 'job_seeker', subjectId: 'js-1', field: 'name', requestedValue: 'Ravi Shankar', status: 'pending', requestedAt: NOW }) });
      expect(tx.customerCallbackRequest.create).toHaveBeenCalledWith({
        data: { accountId: 'acc-1', profileId: 'p-1', topic: 'profile_change', note: 'Change of details to check: Name, Date of birth', preferredFrom: null, preferredTo: null },
        select: { id: true },
      });
      const row = (audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0];
      expect(row).toMatchObject({ actorId: 'customer:acc-1', action: 'customer.profile_change_requested', entityCode: 'JS-00013', changedFields: ['name', 'dateOfBirth'] });
      // No value in the note or the audit row.
      expect(JSON.stringify(row)).not.toContain('Shankar');
      expect(JSON.stringify(row)).not.toContain('1995');
      expect(JSON.stringify(tx.customerCallbackRequest.create.mock.calls)).not.toContain('Shankar');
    });

    it('the same value again changes nothing; a new value replaces the older pending one; an open task is reused', async () => {
      const same = setup({ pending: [{ id: 'old', field: 'name', requestedValue: 'Ravi Shankar' }] });
      await expect(same.service.request(subject, who, [{ field: 'name', value: 'Ravi Shankar' }])).resolves.toEqual([]);
      expect(same.tx.customerPendingDetailChange.create).not.toHaveBeenCalled();
      expect(same.audit.log).not.toHaveBeenCalled();

      const other = setup({ pending: [{ id: 'old', field: 'name', requestedValue: 'Ravi Shankar' }], openCallback: { id: 'cb-0' } });
      await other.service.request(subject, who, [{ field: 'name', value: 'Ravi S' }]);
      expect(other.tx.customerPendingDetailChange.updateMany).toHaveBeenCalledWith({ where: { id: 'old', status: 'pending' }, data: { status: 'replaced', decidedAt: NOW } });
      expect(other.tx.customerCallbackRequest.create).not.toHaveBeenCalled();
      expect(other.tx.customerCallbackRequest.update).toHaveBeenCalledWith({ where: { id: 'cb-0' }, data: { note: 'Change of details to check: Name, Date of birth' }, select: { id: true } });
    });
  });

  describe('idCheckValues', () => {
    it('prefers a passed check over one waiting, the newest first, and only an Aadhaar QR detail', async () => {
      const { service, prisma } = setup();
      prisma.identityVerification.findMany.mockResolvedValueOnce([
        { id: 'v-pending', status: 'pending', createdAt: new Date('2026-12-05T00:00:00Z') },
        { id: 'v-ok', status: 'verified', createdAt: new Date('2026-12-01T00:00:00Z') },
      ] as never);
      prisma.idCheckDetail.findMany.mockResolvedValueOnce([
        { verificationId: 'v-pending', nameOnId: 'Pending Name', dateOfBirth: null, gender: null },
        { verificationId: 'v-ok', nameOnId: 'Ravi Kumar', dateOfBirth: '1995-04-02', gender: 'M' },
      ] as never);
      await expect(service.idCheckValues('job_seeker', 'js-1')).resolves.toEqual({ name: 'Ravi Kumar', dateOfBirth: '1995-04-02', gender: 'M' });
      expect(prisma.idCheckDetail.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ kind: 'aadhaar_qr', subjectType: 'job_seeker', subjectId: 'js-1' }) }));
    });
  });

  describe('staff decision', () => {
    it('the CEO approves: the value is written, audited with the field name only', async () => {
      const { service, tx, audit } = setup();
      await service.decide({ id: 'ceo-1', role: 'ceo' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'approve' });
      expect(tx.customerPendingDetailChange.updateMany).toHaveBeenCalledWith({
        where: { id: 'chg-1', status: 'pending' },
        data: { status: 'approved', decidedAt: NOW, decidedByStaffId: 'ceo-1', decisionReason: null },
      });
      expect(tx.jobSeeker.update).toHaveBeenCalledWith({ where: { id: 'js-1' }, data: { name: 'Ravi Shankar' } });
      const row = (audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0];
      expect(row).toMatchObject({ actorId: 'ceo-1', action: 'customer.profile_change_approved', entityCode: 'JS-00013', changedFields: ['name'] });
      expect(JSON.stringify(row)).not.toContain('Shankar');
    });

    it('a rejection keeps the record as it is', async () => {
      const { service, tx, audit } = setup();
      await service.decide({ id: 'ceo-1', role: 'ceo' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'reject', reason: 'Name differs from his Aadhaar' });
      expect(tx.customerPendingDetailChange.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'rejected', decisionReason: 'Name differs from his Aadhaar' }) }));
      expect(tx.jobSeeker.update).not.toHaveBeenCalled();
      expect((audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ action: 'customer.profile_change_rejected', changedFields: [] });
    });

    it('approval runs the edit checks again: a date now under 18 is refused and nothing changes', async () => {
      const { service, tx } = setup({ change: { id: 'chg-2', field: 'dateOfBirth', requestedValue: '2010-01-01', status: 'pending' } });
      await expect(service.decide({ id: 'ceo-1', role: 'ceo' }, 'job_seeker', 'js-1', 'chg-2', { decision: 'approve' })).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.customerPendingDetailChange.updateMany).not.toHaveBeenCalled();
      expect(tx.jobSeeker.update).not.toHaveBeenCalled();
    });

    it('only a pending change, decided once', async () => {
      const done = setup({ change: { id: 'chg-1', field: 'name', requestedValue: 'X Y', status: 'approved' } });
      await expect(done.service.decide({ id: 'ceo-1', role: 'ceo' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'approve' })).rejects.toBeInstanceOf(ConflictException);
      const raced = setup();
      raced.tx.customerPendingDetailChange.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(raced.service.decide({ id: 'ceo-1', role: 'ceo' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'reject' })).rejects.toBeInstanceOf(ConflictException);
      expect(raced.audit.log).not.toHaveBeenCalled();
      const bad = setup();
      await expect(bad.service.decide({ id: 'ceo-1', role: 'ceo' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'maybe' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('a Team Lead decides only for his own team; another team is 404 and nothing changes', async () => {
      const own = setup({ team: ['ca-1'] });
      await own.service.decide({ id: 'tl-1', role: 'team_lead' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'approve' });
      expect(own.tx.jobSeeker.update).toHaveBeenCalled();

      const other = setup({ team: ['ca-9'] });
      // detail changes decide: another team's Team Lead gets 404
      await expect(other.service.decide({ id: 'tl-2', role: 'team_lead' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'approve' })).rejects.toBeInstanceOf(NotFoundException);
      // detail changes list: another team's Team Lead gets 404
      await expect(other.service.list({ id: 'tl-2', role: 'team_lead' }, 'job_seeker', 'js-1')).rejects.toBeInstanceOf(NotFoundException);
      expect(other.tx.customerPendingDetailChange.updateMany).not.toHaveBeenCalled();
      expect(other.tx.jobSeeker.update).not.toHaveBeenCalled();
    });

    it('a Manager decides only inside his own tree (another tree is 404)', async () => {
      const inTree = setup();
      await inTree.service.decide({ id: 'mg-1', role: 'manager' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'reject' });
      expect(inTree.tx.customerPendingDetailChange.updateMany).toHaveBeenCalled();

      const outside = setup();
      outside.prisma.jobSeeker.count.mockResolvedValue(0);
      await expect(outside.service.decide({ id: 'mg-2', role: 'manager' }, 'job_seeker', 'js-1', 'chg-1', { decision: 'reject' })).rejects.toBeInstanceOf(NotFoundException);
      expect(outside.tx.customerPendingDetailChange.updateMany).not.toHaveBeenCalled();
    });

    it('call agents, field agents and Finance are refused (the route allows only Team Lead, Manager, CEO; the service too)', async () => {
      for (const handler of ['list', 'decide'] as const) {
        const roles: string[] = Reflect.getMetadata(ROLES_METADATA_KEY, CustomerDetailChangeController.prototype[handler]);
        expect([...roles].sort()).toEqual(['ceo', 'manager', 'team_lead']);
      }
      for (const role of ['call_agent', 'field_agent', 'finance']) {
        const { service, tx } = setup();
        await expect(service.decide({ id: 'x-1', role }, 'job_seeker', 'js-1', 'chg-1', { decision: 'approve' })).rejects.toBeInstanceOf(NotFoundException);
        expect(tx.jobSeeker.update).not.toHaveBeenCalled();
      }
    });
  });
});
