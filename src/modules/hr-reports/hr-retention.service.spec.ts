import { HR_ID_DOCUMENT_KINDS } from '../hr/hr-retention';
import { HR_RETENTION_AUDIT_ACTION, HrDocumentFileRemover, HrRetentionService } from './hr-retention.service';

const NOW = new Date('2026-12-10T10:00:00Z');

function build(options: { left?: string[]; rows?: { staffId: string }[]; files?: HrDocumentFileRemover; failFor?: string } = {}) {
  const prisma = {
    staff: { findMany: jest.fn().mockResolvedValue((options.left ?? []).map((id) => ({ id }))) },
    staffDocument: {
      findMany: jest.fn().mockResolvedValue(options.rows ?? []),
      updateMany: jest.fn().mockImplementation(({ where }: { where: { staffId: string } }) => (where.staffId === options.failFor ? Promise.reject(new Error('db')) : Promise.resolve({ count: 1 }))),
    },
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new HrRetentionService(prisma as never, audit as never, options.files);
  return { service, prisma, audit };
}

describe('HrRetentionService: ID, address and police papers after the person left', () => {
  it('asks only for people deactivated at or before the 6-month cutoff, and only for the listed kinds', async () => {
    const { service, prisma } = build({ left: ['a'], rows: [{ staffId: 'a' }] });
    await service.sweep(NOW, { dryRun: true });
    expect(prisma.staff.findMany).toHaveBeenCalledWith({
      where: { status: 'deactivated', deactivatedAt: { not: null, lte: new Date('2026-06-10T10:00:00.000Z') } },
      select: { id: true },
    });
    const docWhere = prisma.staffDocument.findMany.mock.calls[0][0].where;
    expect(docWhere.kind).toEqual({ in: [...HR_ID_DOCUMENT_KINDS] });
    expect(docWhere.staffId).toEqual({ in: ['a'] });
  });

  it('a dry run counts and deletes nothing, and still audits the run with counts only', async () => {
    const { service, prisma, audit } = build({ left: ['a', 'b'], rows: [{ staffId: 'a' }, { staffId: 'a' }, { staffId: 'b' }] });
    const result = await service.sweep(NOW, { dryRun: true });
    expect(result).toEqual({ dryRun: true, filesWired: 0, peopleDue: 2, documentRowsDue: 3, documentRowsCleared: 0, filesRemoved: 0, failed: 0 });
    expect(prisma.staffDocument.updateMany).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledTimes(1);
    const row = audit.log.mock.calls[0][0];
    expect(row).toMatchObject({ actorId: 'system', action: HR_RETENTION_AUDIT_ACTION, entityType: 'HrRetention', changedFields: [] });
    expect(JSON.stringify(row)).not.toMatch(/"a"|"b"/);
  });

  it('with dry run off, clears the note and expiry of each person\'s rows once, one person at a time, keeping kind and status', async () => {
    const { service, prisma, audit } = build({ left: ['a', 'b'], rows: [{ staffId: 'a' }, { staffId: 'a' }, { staffId: 'b' }] });
    const result = await service.sweep(NOW, { dryRun: false });
    expect(result).toMatchObject({ dryRun: false, peopleDue: 2, documentRowsDue: 3, documentRowsCleared: 3, failed: 0 });
    expect(prisma.staffDocument.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.staffDocument.updateMany).toHaveBeenCalledWith({
      where: { staffId: 'a', kind: { in: [...HR_ID_DOCUMENT_KINDS] } },
      data: { note: null, expiresOn: null },
    });
    expect(audit.log.mock.calls[0][0].changedFields).toEqual(['note', 'expiresOn']);
    expect(audit.log.mock.calls[0][0].after).toMatchObject({ dryRun: false, documentRowsCleared: 3 });
  });

  it('does nothing when no one has left long enough ago', async () => {
    const { service, prisma } = build();
    const result = await service.sweep(NOW, { dryRun: false });
    expect(result).toMatchObject({ peopleDue: 0, documentRowsDue: 0, documentRowsCleared: 0 });
    expect(prisma.staffDocument.findMany).not.toHaveBeenCalled();
    expect(prisma.staffDocument.updateMany).not.toHaveBeenCalled();
  });

  it('follows HR_RETENTION_DRY_RUN when no option is passed: on by default, off only at 0', async () => {
    const saved = process.env.HR_RETENTION_DRY_RUN;
    try {
      delete process.env.HR_RETENTION_DRY_RUN;
      const a = build({ left: ['a'], rows: [{ staffId: 'a' }] });
      expect((await a.service.sweep(NOW)).dryRun).toBe(true);
      expect(a.prisma.staffDocument.updateMany).not.toHaveBeenCalled();
      process.env.HR_RETENTION_DRY_RUN = '0';
      const b = build({ left: ['a'], rows: [{ staffId: 'a' }] });
      expect((await b.service.sweep(NOW)).dryRun).toBe(false);
      expect(b.prisma.staffDocument.updateMany).toHaveBeenCalledTimes(1);
    } finally {
      if (saved === undefined) delete process.env.HR_RETENTION_DRY_RUN;
      else process.env.HR_RETENTION_DRY_RUN = saved;
    }
  });

  it('isolates a failure to one person: the others are still cleared and the failure is counted', async () => {
    const { service } = build({ left: ['a', 'b'], rows: [{ staffId: 'a' }, { staffId: 'b' }], failFor: 'a' });
    const result = await service.sweep(NOW, { dryRun: false });
    expect(result).toMatchObject({ documentRowsCleared: 1, failed: 1 });
  });

  it('deletes stored files through the remover once it is wired (after #365), never in a dry run', async () => {
    const files: HrDocumentFileRemover = { wired: true, removeFiles: jest.fn().mockResolvedValue(2) };
    const dry = build({ left: ['a'], rows: [{ staffId: 'a' }], files });
    expect((await dry.service.sweep(NOW, { dryRun: true })).filesRemoved).toBe(0);
    expect(files.removeFiles).not.toHaveBeenCalled();
    const live = build({ left: ['a'], rows: [{ staffId: 'a' }], files });
    const result = await live.service.sweep(NOW, { dryRun: false });
    expect(files.removeFiles).toHaveBeenCalledWith('a', HR_ID_DOCUMENT_KINDS);
    expect(result).toMatchObject({ filesWired: 1, filesRemoved: 2 });
  });

  it('a failed audit write never fails the run', async () => {
    const { service, audit } = build({ left: ['a'], rows: [{ staffId: 'a' }] });
    audit.log.mockRejectedValue(new Error('audit down'));
    await expect(service.sweep(NOW, { dryRun: true })).resolves.toMatchObject({ peopleDue: 1 });
  });
});

describe('HrRetentionService: insurance nominees 12 months after the cover ended', () => {
  function buildInsurance(due: number) {
    const member = { count: jest.fn().mockResolvedValue(due), updateMany: jest.fn().mockResolvedValue({ count: due }) };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new HrRetentionService({ staffInsuranceMember: member } as never, audit as never);
    return { service, member, audit };
  }

  it('looks only at covers that ended on or before the 12-month cutoff and clears name and member reference', async () => {
    const { service, member, audit } = buildInsurance(2);
    const res = await service.sweepInsurance(NOW, false);
    expect(res).toEqual({ due: 2, cleared: 2 });
    expect(member.count.mock.calls[0][0].where.coveredTo).toEqual({ not: null, lte: new Date('2025-12-10T10:00:00.000Z') });
    expect(member.updateMany.mock.calls[0][0].data).toEqual({ nomineeNameEnc: null, memberRefEnc: null, memberRefLast4: null });
    expect(audit.log.mock.calls[0][0].changedFields).toEqual(['nomineeName', 'memberRef']);
    expect(JSON.stringify(audit.log.mock.calls[0][0])).not.toMatch(/[Ee]nc"/);
  });

  it('counts only in a dry run and writes nothing when nothing is due', async () => {
    const dry = buildInsurance(3);
    expect(await dry.service.sweepInsurance(NOW, true)).toEqual({ due: 3, cleared: 0 });
    expect(dry.member.updateMany).not.toHaveBeenCalled();
    const none = buildInsurance(0);
    await none.service.sweepInsurance(NOW, false);
    expect(none.audit.log).not.toHaveBeenCalled();
  });
});
