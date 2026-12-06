import { EditPolicyService } from '../../common/edit-policy/edit-policy.service';
import { OWNER_EDIT_REASON, VacancyService } from './vacancy.service';

/**
 * Customer app v3 (owner, 6 Dec 2026): the business owner edits and closes his own vacancy in the
 * app. The staff edit rules still apply (M2: back to "waiting for the owner", the minimum wage
 * check, the edit/confirm lock), only the staff permission check is skipped (the customer service
 * checked the vacancy is his), and no customer id is written where a staff id belongs.
 */
describe('VacancyService: the owner edits and closes in the app', () => {
  const record = {
    id: 'vac-1', code: 'VC-00018', status: 'open', businessId: 'biz-1', city: 'Bengaluru', tradeSkill: 'Housekeeping',
    headcount: 2, salaryMinPaise: 2_500_000, salaryMaxPaise: 3_000_000, salaryPeriod: 'monthly', confirmedAt: new Date('2026-12-05T00:00:00.000Z'),
  };

  function setup(opts: { locked?: { status: string; code: string; city: string } | null; hiring?: number; changed?: number } = {}) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue(opts.locked === null ? [] : [opts.locked ?? { status: 'open', code: 'VC-00018', city: 'Bengaluru' }]),
      vacancy: {
        update: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...record, ...data, updatedAt: new Date() })),
        updateMany: jest.fn().mockResolvedValue({ count: opts.changed ?? 1 }),
      },
      placement: { count: jest.fn().mockResolvedValue(opts.hiring ?? 0) },
      statusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(async (run: (t: typeof tx) => unknown) => run(tx)),
      vacancy: { findFirst: jest.fn(), findUniqueOrThrow: jest.fn().mockResolvedValue({ ...record, status: 'cancelled' }) },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    // The real diff (unknown keys, wrong types, a reason when a saved value changes), the rest mocked.
    const editPolicy = Object.create(EditPolicyService.prototype) as EditPolicyService;
    const assertCanEdit = jest.spyOn(editPolicy, 'assertCanEdit').mockRejectedValue(new Error('staff permission must not be asked'));
    jest.spyOn(editPolicy, 'loadEntity').mockResolvedValue({ ...record });
    const logEdit = jest.spyOn(editPolicy, 'logEdit').mockResolvedValue(undefined as never);
    const trades = { recordSuggestion: jest.fn() };
    const confirmation = {
      legalMinimumFields: jest.fn().mockResolvedValue({ belowLegalMinimum: false, ownerToldMinimumWage: false, legalMinimumPaise: 2_337_600 }),
      revokeLiveConfirmations: jest.fn().mockResolvedValue(undefined),
    };
    const service = new VacancyService(prisma as never, {} as never, audit as never, {} as never, {} as never, editPolicy, trades as never, confirmation as never);
    return { service, prisma, tx, audit, assertCanEdit, logEdit, confirmation, trades };
  }

  it('an owner edit skips only the staff permission: back to waiting for his confirmation, minimum wage checked, no staff id', async () => {
    const { service, tx, assertCanEdit, logEdit, confirmation, audit } = setup();
    const answer = await service.update('vac-1', { headcount: 3, salaryMinPaise: 2_600_000 }, 'customer:acc-1', { ownerAccountId: 'acc-1' }) as Record<string, unknown>;
    expect(assertCanEdit).not.toHaveBeenCalled();
    expect(confirmation.legalMinimumFields).toHaveBeenCalled();
    expect(tx.vacancy.update.mock.calls[0][0].data).toMatchObject({ headcount: 3, salaryMinPaise: 2_600_000, status: 'awaiting_confirmation', confirmedAt: null });
    expect(tx.statusHistory.create.mock.calls[0][0].data).toMatchObject({ changedByStaffId: null, toStatus: 'awaiting_confirmation', reason: 'details_changed_by_owner_in_app' });
    expect(confirmation.revokeLiveConfirmations).toHaveBeenCalledWith('vac-1');
    expect(logEdit.mock.calls[0][0]).toMatchObject({ actorId: 'customer:acc-1', reason: undefined });
    expect(audit.log.mock.calls[0][0]).toMatchObject({ actorId: 'customer:acc-1', action: 'vacancy.confirmation_reset' });
    expect(answer.ownerMustConfirmAgain).toBe(true);
    expect(OWNER_EDIT_REASON).toMatch(/owner/);
  });

  it('an owner edit still refuses an unknown key and a minimum above the maximum', async () => {
    const { service } = setup();
    await expect(service.update('vac-1', { status: 'open' }, 'customer:acc-1', { ownerAccountId: 'acc-1' })).rejects.toThrow();
    await expect(service.update('vac-1', { salaryMinPaise: 3_500_000 }, 'customer:acc-1', { ownerAccountId: 'acc-1' })).rejects.toThrow(/cannot be more than/);
  });

  it('an edit that crossed a confirm (status moved) is refused', async () => {
    const { service } = setup({ locked: { status: 'awaiting_confirmation', code: 'VC-00018', city: 'Bengaluru' } });
    await expect(service.update('vac-1', { headcount: 3 }, 'customer:acc-1', { ownerAccountId: 'acc-1' })).rejects.toMatchObject({ status: 409 });
  });

  it('closes his open vacancy: cancelled, no staff id in the history, audited as the customer', async () => {
    const { service, tx, audit } = setup();
    await service.closeByOwner('vac-1', 'acc-1', 'filled_elsewhere');
    expect(tx.vacancy.updateMany).toHaveBeenCalledWith({ where: { id: 'vac-1', status: 'open' }, data: { status: 'cancelled' } });
    expect(tx.statusHistory.create.mock.calls[0][0].data).toMatchObject({ changedByStaffId: null, toStatus: 'cancelled', reason: 'owner_closed_in_app:filled_elsewhere' });
    expect(audit.log.mock.calls[0][0]).toMatchObject({ actorId: 'customer:acc-1', action: 'vacancy.closed_by_owner', entityCode: 'VC-00018' });
  });

  it('refuses while someone selected or paid has not joined (409 VACANCY_NOT_CLOSABLE, hire_in_progress)', async () => {
    const { service, tx } = setup({ hiring: 1 });
    await expect(service.closeByOwner('vac-1', 'acc-1', 'not_needed')).rejects.toMatchObject({ status: 409, response: { code: 'VACANCY_NOT_CLOSABLE', why: 'hire_in_progress' } });
    expect(tx.vacancy.updateMany).not.toHaveBeenCalled();
    expect(tx.placement.count.mock.calls[0][0].where).toEqual({ vacancyId: 'vac-1', OR: [{ status: 'awaiting_payment' }, { status: 'confirmed', joinedDate: null }] });
  });

  it('refuses a vacancy already filled or closed (409, why: status)', async () => {
    const { service } = setup({ locked: { status: 'filled', code: 'VC-00018', city: 'Bengaluru' } });
    await expect(service.closeByOwner('vac-1', 'acc-1', 'other')).rejects.toMatchObject({ status: 409, response: { code: 'VACANCY_NOT_CLOSABLE', why: 'status' } });
  });
});
