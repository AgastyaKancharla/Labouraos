import { BadRequestException, ConflictException, HttpStatus } from '@nestjs/common';
import { codedError } from '../../common/http/coded-error';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { CustomerHiringService, interviewState, pipelineStage } from './customer-hiring.service';

/**
 * Customer app v3, business side (owner, 6 Dec 2026): the Hiring tab, the vacancy page and its
 * pipeline (first names only), the owner's edit / confirm / close, and the team. Owner-only actions
 * are refused for a manager; nothing reaches another business's vacancy.
 */
describe('CustomerHiringService (business: hiring, vacancy page, owner actions, team)', () => {
  const NOW = new Date('2026-12-06T05:30:00.000Z'); // 6 Dec, 11:00 IST
  const owner: { id: string; accountId: string; kind: string; role: string; jobSeekerId: null; businessId: string; branchId: string | null; referralId: null } = { id: 'prof-1', accountId: 'acc-1', kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'biz-1', branchId: null, referralId: null };
  const manager = { ...owner, id: 'prof-2', role: 'manager', branchId: 'br-1' };

  function vacancyRow(extra: Record<string, unknown> = {}) {
    return { id: 'vac-1', code: 'VC-00018', status: 'open', updatedAt: new Date('2026-12-05T00:00:00.000Z'), belowLegalMinimum: false, legalMinimumPaise: null, ...extra };
  }
  function jobSeeker(name = 'Ravi Kumar') {
    return { name, dateOfBirth: new Date('2000-01-01T00:00:00.000Z'), photoStoragePath: null, trades: [{ trade: 'Housekeeping', yearsExperience: 2, isPrimary: true }], languages: [{ language: 'Kannada' }] };
  }
  function interview(extra: Record<string, unknown> = {}) {
    return {
      id: 'iv-1', status: 'confirmed', slotStartsAt: new Date('2026-12-06T08:00:00.000Z'), slotEndsAt: new Date('2026-12-06T09:00:00.000Z'),
      result: null, resultReason: null, resultRecordedAt: null, needsNewTimeAt: null, candidateArrivedAt: null, cancelledAt: null, cancelReason: null,
      jobSeekerId: 'js-1', interviewType: 'at_shop', vacancy: { code: 'VC-00018', tradeSkill: 'Housekeeping', interviewType: 'scheduled' }, jobSeeker: jobSeeker(), ...extra,
    };
  }

  function setup(opts: { profile?: typeof owner; vacancy?: ReturnType<typeof vacancyRow> | null; accountPhone?: string; contactPhone?: string; members?: unknown[] } = {}) {
    const profile = opts.profile ?? owner;
    const prisma = {
      customerAccount: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ status: 'active', phone: opts.accountPhone ?? '+919876543210' }),
        findUnique: jest.fn().mockResolvedValue({ phone: opts.accountPhone ?? '+919876543210' }),
      },
      vacancy: {
        findFirst: jest.fn().mockResolvedValue(opts.vacancy === undefined ? vacancyRow() : opts.vacancy),
        findMany: jest.fn().mockResolvedValue([{
          id: 'vac-1', code: 'VC-00018', tradeSkill: 'Housekeeping', roleTitle: null, headcount: 2, salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000,
          salaryPeriod: 'monthly', status: 'open', startDate: new Date('2026-12-04T00:00:00.000Z'), createdAt: NOW,
          _count: { candidateIntroductions: 3 },
          interviews: [{ id: 'iv-1' }, { id: 'iv-2' }],
          placements: [{ status: 'active', joinedDate: new Date('2026-12-05T00:00:00.000Z') }, { status: 'awaiting_payment', joinedDate: null }],
        }]),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'vac-1', code: 'VC-00018', tradeSkill: 'Housekeeping', roleTitle: null, headcount: 2, experienceRequiredYears: 1,
          salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly', shift: 'General 9–6', businessShiftId: 'sh-1',
          shiftStartTime: '09:00', shiftEndTime: '18:00', startDate: new Date('2026-12-04T00:00:00.000Z'), description: null,
          status: (opts.vacancy ?? vacancyRow()).status, belowLegalMinimum: true, legalMinimumPaise: 2_337_600,
          placements: [{ id: 'pl-1', status: 'confirmed', jobSeekerId: 'js-2', interviewId: 'iv-2', joinedDate: null, joiningDate: new Date('2026-12-10T00:00:00.000Z'), agreedSalary: 1_800_000, paidAt: NOW }],
        }),
        findUnique: jest.fn().mockResolvedValue({ id: 'vac-1', capturedByStaffId: 'fa-1', business: { accountAgentId: 'fa-1', leadCreatedByStaffId: 'ca-1' } }),
      },
      interview: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn()
          // upcoming, past (vacancy page)
          .mockResolvedValueOnce([interview()])
          .mockResolvedValueOnce([interview({ id: 'iv-2', jobSeekerId: 'js-2', status: 'completed', result: 'selected', resultRecordedAt: NOW, jobSeeker: jobSeeker('Suma Devi') })])
          .mockResolvedValue([{ id: 'iv-1' }]),
      },
      candidateIntroduction: {
        findMany: jest.fn().mockResolvedValue([
          { jobSeekerId: 'js-1', shownAt: new Date('2026-12-03T00:00:00.000Z'), jobSeeker: jobSeeker() },
          { jobSeekerId: 'js-3', shownAt: new Date('2026-12-03T00:00:00.000Z'), jobSeeker: jobSeeker('Prakash Rao') },
        ]),
      },
      followUpTask: { findMany: jest.fn().mockResolvedValue([]) },
      staff: { findMany: jest.fn().mockResolvedValue([{ id: 'fa-1', role: 'field_agent' }, { id: 'ca-1', role: 'call_agent' }]) },
      customerProfile: {
        findMany: jest.fn().mockResolvedValue(opts.members ?? [
          { id: 'prof-1', role: 'owner', createdAt: NOW, accountId: 'acc-1', branch: null, account: { displayName: 'Murugan S' } },
          { id: 'prof-9', role: 'manager', createdAt: NOW, accountId: 'acc-9', branch: { name: 'JP Nagar' }, account: { displayName: 'Lakshmi N' } },
        ]),
        findFirst: jest.fn().mockResolvedValue({ id: 'prof-9', role: 'manager' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      business: { findUniqueOrThrow: jest.fn().mockResolvedValue({ code: 'BZ-00013', city: 'Bengaluru' }) },
    };
    const scope = new CustomerScopeService(prisma as never);
    jest.spyOn(scope, 'profile').mockResolvedValue(profile as never);
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const vacancies = {
      update: jest.fn().mockResolvedValue({ id: 'vac-1', updatedAt: NOW, ownerMustConfirmAgain: true }),
      closeByOwner: jest.fn().mockResolvedValue({ id: 'vac-1', status: 'cancelled' }),
    };
    const confirmation = {
      contactFor: jest.fn().mockResolvedValue({ phone: opts.contactPhone ?? '+919876543210', name: 'Murugan', role: 'owner' }),
      confirmInApp: jest.fn().mockResolvedValue({ code: 'VC-00018', status: 'open' }),
    };
    const interviewChanges = { cancelForOwner: jest.fn().mockResolvedValue({ skipped: false }) };
    const signIn = { consumeStepUp: jest.fn().mockResolvedValue(undefined) };
    const workers = { staff: jest.fn().mockResolvedValue([{ state: 'working', guarantee: { plan: 'guarantee', ended: false, day: 12 } }, { state: 'working', guarantee: { plan: 'starter', ended: false, day: null } }]) };
    const notifications = { open: jest.fn().mockResolvedValue(null) };
    const service = new CustomerHiringService(
      prisma as never, { now: () => NOW } as never, scope, audit as never, vacancies as never, confirmation as never,
      interviewChanges as never, signIn as never, workers as never, notifications as never,
    );
    return { service, prisma, vacancies, confirmation, interviewChanges, signIn, notifications, audit };
  }

  it('Hiring tab: each vacancy with openings filled and its counts, interviews today and staff under guarantee', async () => {
    const { service } = setup();
    const answer = await service.hiring('acc-1', 'prof-1');
    expect(answer.vacancies[0]).toMatchObject({ code: 'VC-00018', openings: 2, filled: 1, counts: { shown: 3, interviews: 2, selected: 2, joined: 1 }, startDate: '2026-12-04' });
    expect(answer.interviewsToday).toBe(1);
    expect(answer.staffUnderGuarantee).toBe(1);
  });

  it('a branch profile sees only its branch’s vacancies', async () => {
    const { service, prisma } = setup({ profile: manager });
    await service.hiring('acc-1', 'prof-2');
    expect(prisma.vacancy.findMany.mock.calls[0][0].where).toEqual({ businessId: 'biz-1', branchId: 'br-1' });
  });

  it('a vacancy of another business is 404 VACANCY_NOT_FOUND', async () => {
    const { service } = setup({ vacancy: null });
    await expect(service.vacancy('acc-1', 'prof-1', 'vac-other')).rejects.toMatchObject({ response: { code: 'VACANCY_NOT_FOUND' } });
  });

  it('vacancy page: the pipeline per person (first name only), interviews upcoming and past, owner and contact buttons', async () => {
    const { service } = setup();
    const page = await service.vacancy('acc-1', 'prof-1', 'vac-1');
    expect(page).toMatchObject({ code: 'VC-00018', filled: 1, canEdit: true, canClose: true, canConfirm: false, shift: { id: 'sh-1', startTime: '09:00' }, legalMinimumPaise: 2_337_600 });
    const byName = Object.fromEntries(page.pipeline.map((p) => [p.candidate.firstName, p.stage]));
    expect(byName).toEqual({ Ravi: 'interview_booked', Prakash: 'shown', Suma: 'fee_paid' });
    expect(page.pipeline[0]!.stage).toBe('fee_paid');
    expect(page.interviews.upcoming[0]).toMatchObject({ id: 'iv-1', state: 'upcoming', interviewType: 'in_person', candidate: { firstName: 'Ravi', trade: 'Housekeeping' } });
    expect(page.interviews.past[0]).toMatchObject({ id: 'iv-2', state: 'result_sent', result: 'selected' });
    expect(JSON.stringify(page)).not.toMatch(/Kumar|Devi|Rao|98765/);
  });

  it('a manager sees the page but no Edit or Close', async () => {
    const { service } = setup({ profile: manager });
    const page = await service.vacancy('acc-1', 'prof-2', 'vac-1');
    expect(page.canEdit).toBe(false);
    expect(page.canClose).toBe(false);
  });

  describe('owner edits his vacancy', () => {
    it('maps the app fields to the vacancy columns and runs the staff edit rules as the owner', async () => {
      const { service, vacancies, notifications } = setup();
      const answer = await service.editVacancy('acc-1', 'prof-1', 'vac-1', { openings: 3, salaryMinPaise: 1_800_000, shiftId: 'sh-2', startDate: '2026-12-10', ownerToldMinimumWage: true });
      expect(vacancies.update).toHaveBeenCalledWith('vac-1', {
        headcount: 3, salaryMinPaise: 1_800_000, businessShiftId: 'sh-2', startDate: '2026-12-10T00:00:00.000Z', ownerToldMinimumWage: true,
      }, 'customer:acc-1', { ownerAccountId: 'acc-1' });
      expect(answer.ownerMustConfirmAgain).toBe(true);
      // The agent who captured it and the account agent (one person) and the lead's creator: one bell each.
      expect(notifications.open).toHaveBeenCalledTimes(2);
      expect(notifications.open.mock.calls[0][0]).toMatchObject({ kind: 'vacancy_owner_changed', subjectType: 'vacancy', subjectId: 'vac-1' });
      expect(notifications.open.mock.calls[0][0].body).toContain('openings');
    });

    it('a field the owner may not change is 400 with the field', async () => {
      const { service, vacancies } = setup();
      await expect(service.editVacancy('acc-1', 'prof-1', 'vac-1', { tradeSkill: 'Cook' })).rejects.toMatchObject({ response: { code: 'VALIDATION_FAILED', field: 'tradeSkill' } });
      expect(vacancies.update).not.toHaveBeenCalled();
    });

    it('a manager cannot edit (403 NOT_ALLOWED)', async () => {
      const { service, vacancies } = setup({ profile: manager });
      await expect(service.editVacancy('acc-1', 'prof-2', 'vac-1', { openings: 3 })).rejects.toMatchObject({ response: { code: 'NOT_ALLOWED' } });
      expect(vacancies.update).not.toHaveBeenCalled();
    });

    it('below the legal minimum without the tick: 409 BELOW_MINIMUM_WAGE_TICK_REQUIRED with the amount', async () => {
      const { service, vacancies } = setup();
      vacancies.update.mockRejectedValueOnce(new BadRequestException({ statusCode: 400, code: 'MINIMUM_WAGE_TICK_REQUIRED', message: 'below', legalMinimumPaise: 2_337_600 }));
      await expect(service.editVacancy('acc-1', 'prof-1', 'vac-1', { salaryMinPaise: 1_000_000 })).rejects.toMatchObject({
        status: 409, response: { code: 'BELOW_MINIMUM_WAGE_TICK_REQUIRED', legalMinimumPaise: 2_337_600 },
      });
    });
  });

  describe('confirm in the app', () => {
    it('only while waiting for a confirmation', async () => {
      const { service, signIn } = setup();
      await expect(service.confirmVacancy('acc-1', 'sess-1', 'prof-1', 'vac-1', {})).rejects.toMatchObject({ status: 409 });
      expect(signIn.consumeStepUp).not.toHaveBeenCalled();
    });

    it('someone who is not the contact person is refused before the fresh code is used up', async () => {
      const { service, signIn } = setup({ vacancy: vacancyRow({ status: 'awaiting_confirmation' }), contactPhone: '+919000000001' });
      await expect(service.confirmVacancy('acc-1', 'sess-1', 'prof-1', 'vac-1', {})).rejects.toMatchObject({ response: { code: 'NOT_ALLOWED' } });
      expect(signIn.consumeStepUp).not.toHaveBeenCalled();
    });

    it('below the legal minimum, the tick is needed before the code is used up', async () => {
      const { service, signIn } = setup({ vacancy: vacancyRow({ status: 'awaiting_confirmation', belowLegalMinimum: true, legalMinimumPaise: 2_337_600 }) });
      await expect(service.confirmVacancy('acc-1', 'sess-1', 'prof-1', 'vac-1', {})).rejects.toMatchObject({ response: { code: 'BELOW_MINIMUM_WAGE_TICK_REQUIRED' } });
      expect(signIn.consumeStepUp).not.toHaveBeenCalled();
    });

    it('the contact person confirms with a fresh step-up; the details loaded are the ones confirmed', async () => {
      const row = vacancyRow({ status: 'awaiting_confirmation' });
      const { service, signIn, confirmation } = setup({ vacancy: row });
      await service.confirmVacancy('acc-1', 'sess-1', 'prof-1', 'vac-1', {});
      expect(signIn.consumeStepUp).toHaveBeenCalledWith('sess-1', 'confirm_vacancy');
      expect(confirmation.confirmInApp).toHaveBeenCalledWith('vac-1', '+919876543210', 'customer:acc-1', row.updatedAt);
    });
  });

  describe('owner closes his vacancy', () => {
    it('needs a reason from the list', async () => {
      const { service, vacancies } = setup();
      await expect(service.closeVacancy('acc-1', 'prof-1', 'vac-1', { reason: 'bored' })).rejects.toMatchObject({ response: { field: 'reason' } });
      expect(vacancies.closeByOwner).not.toHaveBeenCalled();
    });

    it('a manager cannot close', async () => {
      const { service } = setup({ profile: manager });
      await expect(service.closeVacancy('acc-1', 'prof-2', 'vac-1', { reason: 'not_needed' })).rejects.toMatchObject({ response: { code: 'NOT_ALLOWED' } });
    });

    it('closes it, cancels its open interviews with the matching reason (no hit) and tells the agents', async () => {
      const { service, vacancies, interviewChanges, notifications, prisma } = setup();
      prisma.interview.findMany.mockReset().mockResolvedValueOnce([{ id: 'iv-1' }, { id: 'iv-3' }]).mockResolvedValue([]);
      const answer = await service.closeVacancy('acc-1', 'prof-1', 'vac-1', { reason: 'filled_elsewhere', note: 'Took my cousin 9876543210' });
      expect(vacancies.closeByOwner).toHaveBeenCalledWith('vac-1', 'acc-1', 'filled_elsewhere');
      expect(interviewChanges.cancelForOwner).toHaveBeenCalledWith('acc-1', 'iv-1', 'business_filled_elsewhere');
      expect(interviewChanges.cancelForOwner).toHaveBeenCalledWith('acc-1', 'iv-3', 'business_filled_elsewhere');
      expect(answer.interviewsCancelled).toBe(2);
      const body = notifications.open.mock.calls[0][0].body as string;
      expect(body).toContain('filled elsewhere');
      expect(body).not.toContain('9876543210');
    });

    it('while someone selected has not joined: 409 VACANCY_NOT_CLOSABLE (why: hire_in_progress), nothing cancelled', async () => {
      const { service, vacancies, interviewChanges } = setup();
      vacancies.closeByOwner.mockRejectedValueOnce(codedError(HttpStatus.CONFLICT, 'VACANCY_NOT_CLOSABLE', 'not joined yet', { why: 'hire_in_progress' }));
      await expect(service.closeVacancy('acc-1', 'prof-1', 'vac-1', { reason: 'not_needed' })).rejects.toMatchObject({
        status: 409, response: { code: 'VACANCY_NOT_CLOSABLE', why: 'hire_in_progress' },
      });
      expect(interviewChanges.cancelForOwner).not.toHaveBeenCalled();
    });

    it('a status conflict from the vacancy service stays a 409', async () => {
      const { service, vacancies } = setup();
      vacancies.closeByOwner.mockRejectedValueOnce(new ConflictException('changed'));
      await expect(service.closeVacancy('acc-1', 'prof-1', 'vac-1', { reason: 'other' })).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('team', () => {
    it('the owner sees who uses the app for the business (first names), and cannot remove the owner', async () => {
      const { service } = setup();
      const answer = await service.team('acc-1', 'prof-1');
      expect(answer.members).toEqual([
        expect.objectContaining({ profileId: 'prof-1', firstName: 'Murugan', role: 'owner', isMe: true, canRemove: false }),
        expect.objectContaining({ profileId: 'prof-9', firstName: 'Lakshmi', role: 'manager', branchName: 'JP Nagar', canRemove: true }),
      ]);
    });

    it('a manager cannot see or change the team', async () => {
      const { service } = setup({ profile: manager });
      await expect(service.team('acc-1', 'prof-2')).rejects.toMatchObject({ response: { code: 'NOT_ALLOWED' } });
    });

    it('removing a member revokes only that profile, audited without a name', async () => {
      const { service, prisma, audit } = setup();
      await service.removeMember('acc-1', 'prof-1', 'prof-9');
      expect(prisma.customerProfile.updateMany).toHaveBeenCalledWith({ where: { id: 'prof-9', status: 'active' }, data: { status: 'revoked', revokedAt: NOW } });
      expect(audit.log.mock.calls[0][0]).toMatchObject({ action: 'customer.business_member_removed', entityCode: 'BZ-00013', after: { removedProfileRole: 'manager' } });
      expect(JSON.stringify(audit.log.mock.calls[0][0])).not.toMatch(/Lakshmi/);
    });

    it('the owner profile cannot be removed', async () => {
      const { service, prisma } = setup();
      prisma.customerProfile.findFirst.mockResolvedValueOnce({ id: 'prof-1', role: 'owner' });
      await expect(service.removeMember('acc-1', 'prof-1', 'prof-1')).rejects.toMatchObject({ response: { code: 'NOT_ALLOWED' } });
      expect(prisma.customerProfile.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('pipeline stage and interview state', () => {
    const iv = (extra: Record<string, unknown> = {}) => ({ status: 'confirmed', result: null, resultRecordedAt: null, candidateArrivedAt: null, ...extra });
    it.each([
      [null, null, 'shown'],
      [iv(), null, 'interview_booked'],
      [iv({ candidateArrivedAt: NOW }), null, 'came'],
      [iv({ status: 'no_show' }), null, 'did_not_come'],
      [iv({ result: 'not_selected', resultRecordedAt: NOW }), null, 'not_selected'],
      [iv({ result: 'selected', resultRecordedAt: NOW }), null, 'selected'],
      [iv(), { status: 'awaiting_payment', joinedDate: null }, 'selected'],
      [iv(), { status: 'confirmed', joinedDate: null }, 'fee_paid'],
      [iv(), { status: 'active', joinedDate: NOW }, 'joined'],
      [iv(), { status: 'dropped_out', joinedDate: NOW }, 'left'],
      [iv({ status: 'declined' }), null, 'shown'],
    ])('%o + %o → %s', (interviewRow, placement, stage) => {
      expect(pipelineStage(interviewRow as never, placement as never)).toBe(stage);
    });

    it('states: waiting, upcoming, result due an hour after the start, cancelled, did not come, result sent', () => {
      const base = { slotStartsAt: new Date('2026-12-06T08:00:00.000Z'), slotEndsAt: new Date('2026-12-06T09:00:00.000Z'), resultRecordedAt: null };
      expect(interviewState({ ...base, status: 'offered' }, NOW)).toBe('waiting_for_candidate');
      expect(interviewState({ ...base, status: 'confirmed' }, NOW)).toBe('upcoming');
      expect(interviewState({ ...base, status: 'confirmed' }, new Date('2026-12-06T12:00:00.000Z'))).toBe('result_due');
      expect(interviewState({ ...base, status: 'cancelled' }, NOW)).toBe('cancelled');
      expect(interviewState({ ...base, status: 'no_show' }, NOW)).toBe('did_not_come');
      expect(interviewState({ ...base, status: 'completed', resultRecordedAt: NOW }, NOW)).toBe('result_sent');
    });
  });
});
