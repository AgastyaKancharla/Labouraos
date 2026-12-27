import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerProfileDetailsService } from './customer-profile-details.service';

/** "Edit my details" in the Laboura app (owner, 6 Dec 2026). */
describe('CustomerProfileDetailsService', () => {
  const NOW = new Date('2026-12-06T06:00:00.000Z');
  const clock = { now: () => NOW };
  const pricing = { current: jest.fn(async () => ({ adultMinimumAge: 18 })) };

  function seekerRow(over: Record<string, unknown> = {}) {
    return {
      code: 'JS-00013', name: 'Ravi Kumar', dateOfBirth: new Date('1995-04-02T00:00:00.000Z'), gender: 'male', messageLanguage: 'en',
      locality: 'JP Nagar', pincode: '560078', latitude: 12.9, longitude: 77.58, travelDistanceKm: 5,
      availableFrom: new Date('2026-12-10T00:00:00.000Z'), minSalary: 1500000, maxSalary: 1800000, salaryPeriod: 'monthly',
      shiftPreference: 'day', jobType: 'full_time', paymentReceivedAt: null, preferredLocalities: [] as string[],
      trades: [
        { trade: 'Helper', yearsExperience: 1, isPrimary: false, createdAt: new Date('2026-12-01T00:00:01Z') },
        { trade: 'Cook', yearsExperience: 3, isPrimary: true, createdAt: new Date('2026-12-01T00:00:00Z') },
      ],
      languages: [{ language: 'Kannada', createdAt: new Date('2026-12-01T00:00:00Z') }],
      identityVerifications: [] as Array<{ status: string }>,
      ...over,
    };
  }

  function setup(opts: {
    profile?: Record<string, unknown>; seeker?: Record<string, unknown>; referral?: Record<string, unknown>; business?: Record<string, unknown>; agreement?: boolean;
    idValues?: { name: string | null; dateOfBirth: string | null; gender: string | null } | null; pending?: Record<string, { requestedAt: Date }>;
  } = {}) {
    const tx = {
      jobSeeker: { updateMany: jest.fn(async () => ({ count: 1 })) },
      jobSeekerTrade: { deleteMany: jest.fn(async () => ({ count: 2 })), create: jest.fn(async () => ({})) },
      jobSeekerLanguage: { deleteMany: jest.fn(async () => ({ count: 1 })), create: jest.fn(async () => ({})) },
    };
    const prisma = {
      jobSeeker: { findUnique: jest.fn(async () => seekerRow(opts.seeker)) },
      area: {
        findMany: jest.fn(async ({ where }: { where: { nameKey: { in: string[] } } }) => [
          { name: 'Banashankari', nameKey: 'banashankari' }, { name: 'Jayanagar', nameKey: 'jayanagar' }, { name: 'BTM Layout', nameKey: 'btm layout' }, { name: 'HSR Layout', nameKey: 'hsr layout' },
        ].filter((row) => where.nameKey.in.includes(row.nameKey))),
      },
      referral: {
        findUnique: jest.fn(async () => ({
          code: 'RF-00002', name: 'Suresh', type: 'individual', language: 'en', individualRole: 'auto_driver', partnerBusinessType: null,
          partnerBusinessName: null, locality: 'BTM', pincode: '560076', latitude: null, longitude: null, identityVerifications: [], ...opts.referral,
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      business: {
        findUnique: jest.fn(async () => ({
          code: 'BZ-00013', name: 'Sri Sai Tea Stall', legalName: null, ownerName: 'Murugan S', additionalContactName: 'Murugan S',
          businessType: 'tea_shop', shopNumber: '12', street: '8th Phase', landmark: null, locality: 'JP Nagar', pincode: '560078',
          latitude: 12.9, longitude: 77.58, address: null, openingTime: '06:00', closingTime: '22:00', workingDays: ['mon'],
          employeeCountBand: '1-5', billingName: null, billingAddress: null, billingEmail: null, verificationStatus: 'lead', ...opts.business,
        })),
        findUniqueOrThrow: jest.fn(async () => ({ city: 'Bengaluru', minimumWageZone: 1, minimumWageZoneSource: 'auto', businessTypeOther: null })),
        update: jest.fn(async () => ({})),
      },
      businessAgreement: { findFirst: jest.fn(async () => (opts.agreement ? { id: 'ag-1' } : null)) },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const profile = { id: 'p-1', accountId: 'acc-1', kind: 'job_seeker', role: 'self', jobSeekerId: 'js-1', businessId: null, branchId: null, referralId: null, ...opts.profile };
    const scope = { profile: jest.fn(async () => profile) };
    const audit = { log: jest.fn(async () => undefined) };
    const jobSeekers = { recalculateGuaranteeFloor: jest.fn(async () => null) };
    const trades = { recordSuggestion: jest.fn(async () => undefined) };
    const detailChanges = {
      pendingFor: jest.fn(async () => opts.pending ?? {}),
      idCheckValues: jest.fn(async () => (opts.idValues === undefined ? null : opts.idValues)),
      request: jest.fn(async (_subject: unknown, _who: unknown, changes: Array<{ field: string }>) => changes.map((c) => c.field)),
      closeFor: jest.fn(async () => undefined),
    };
    const service = new CustomerProfileDetailsService(prisma as never, scope as never, clock as never, pricing as never, audit as never, detailChanges as never, jobSeekers as never, trades as never);
    return { service, prisma, tx, scope, audit, jobSeekers, detailChanges };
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

  describe('job seeker', () => {
    it('shows his details in the registration wire shape, primary trade first, nothing locked before ID and payment', async () => {
      const { service, scope } = setup();
      const details = await service.details('acc-1', 'p-1');
      expect(scope.profile).toHaveBeenCalledWith('acc-1', 'p-1');
      expect(details).toMatchObject({ profileId: 'p-1', kind: 'job_seeker', code: 'JS-00013', canEdit: true, locked: {}, pending: {}, checkedAgainstId: [] });
      expect(details.values).toMatchObject({
        name: 'Ravi Kumar', dateOfBirth: '1995-04-02', availableFrom: '2026-12-10', minSalary: 1500000,
        trades: [{ trade: 'Cook', yearsExperience: 3 }, { trade: 'Helper', yearsExperience: 1 }], spokenLanguages: ['Kannada'],
      });
    });

    it('7 Dec 2026: after payment only the salary range, period and available-from lock; after an ID check name, DOB and gender are checked against it', async () => {
      const requestedAt = new Date('2026-12-06T05:00:00Z');
      const { service, detailChanges } = setup({ seeker: { identityVerifications: [{ status: 'failed' }, { status: 'verified' }], paymentReceivedAt: new Date('2026-12-03T00:00:00Z') }, pending: { name: { requestedAt } } });
      const details = await service.details('acc-1', 'p-1');
      expect(details.locked).toEqual({ minSalary: 'paid', maxSalary: 'paid', salaryPeriod: 'paid', availableFrom: 'paid' });
      expect(details.checkedAgainstId).toEqual(['name', 'dateOfBirth', 'gender']);
      expect(details.pending).toEqual({ name: { requestedAt } });
      expect(detailChanges.pendingFor).toHaveBeenCalledWith('job_seeker', 'js-1');
    });

    it('an ID waiting for a Team Lead also checks the identity against it', async () => {
      const { service } = setup({ seeker: { identityVerifications: [{ status: 'pending' }] } });
      const details = await service.details('acc-1', 'p-1');
      expect(details.locked.name).toBeUndefined();
      expect(details.checkedAgainstId).toContain('name');
    });

    it('after an ID check: a name that matches the ID (case, spaces, dots) is applied at once', async () => {
      const { service, tx, audit, detailChanges } = setup({
        seeker: { identityVerifications: [{ status: 'verified' }] },
        idValues: { name: 'RAVI  KUMAR. GOWDA', dateOfBirth: '1995-04-03', gender: 'M' },
      });
      const out = await service.update('acc-1', 'p-1', { name: 'ravi kumar gowda', dateOfBirth: '1995-04-03' });
      // Written with no "no ID check" condition: it matches the check.
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'js-1' }, data: expect.objectContaining({ name: 'ravi kumar gowda', dateOfBirth: new Date('1995-04-03T00:00:00.000Z') }),
      }));
      expect(detailChanges.request).toHaveBeenCalledWith(expect.anything(), expect.anything(), []);
      expect(detailChanges.closeFor).toHaveBeenCalledWith(tx, 'job_seeker', 'js-1', ['name', 'dateOfBirth']);
      expect((audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ changedFields: ['name', 'dateOfBirth'] });
      expect(out.code).toBe('JS-00013');
    });

    it('after an ID check: a name that does not match is not applied; it waits for the team (200, in pending)', async () => {
      const requestedAt = new Date('2026-12-06T06:00:00Z');
      const { service, tx, audit, detailChanges } = setup({
        seeker: { identityVerifications: [{ status: 'verified' }] },
        idValues: { name: 'Ravi Kumar', dateOfBirth: '1995', gender: 'M' },
      });
      // A malformed date is still a 400 before anything is kept.
      await expect(errorOf(service.update('acc-1', 'p-1', { name: 'Ravi Shankar', dateOfBirth: '1995-04-02T' }))).resolves.toMatchObject({ status: 400, field: 'dateOfBirth' });
      expect(detailChanges.request).not.toHaveBeenCalled();
      detailChanges.pendingFor.mockResolvedValueOnce({}).mockResolvedValueOnce({ name: { requestedAt }, dateOfBirth: { requestedAt } });
      const done = await service.update('acc-1', 'p-1', { name: 'Ravi Shankar', dateOfBirth: '1995-05-02' });
      expect(tx.jobSeeker.updateMany).not.toHaveBeenCalled();
      // A card with only the year never matches a full date: it waits too.
      expect(detailChanges.request).toHaveBeenCalledWith(
        { type: 'job_seeker', id: 'js-1', code: 'JS-00013' },
        { accountId: 'acc-1', profileId: 'p-1' },
        [{ field: 'name', value: 'Ravi Shankar' }, { field: 'dateOfBirth', value: '1995-05-02' }],
      );
      expect(audit.log).not.toHaveBeenCalled();
      expect(done.pending).toEqual({ name: { requestedAt }, dateOfBirth: { requestedAt } });
    });

    it('after an ID check with nothing recorded to compare (another ID card), the change waits for the team', async () => {
      const { service, tx, detailChanges } = setup({ seeker: { identityVerifications: [{ status: 'pending' }] }, idValues: null });
      await service.update('acc-1', 'p-1', { gender: 'female' });
      expect(tx.jobSeeker.updateMany).not.toHaveBeenCalled();
      expect(detailChanges.request).toHaveBeenCalledWith(expect.anything(), expect.anything(), [{ field: 'gender', value: 'female' }]);
    });

    it('under 18 is still 422 after an ID check, and nothing is kept for the team', async () => {
      const { service, detailChanges } = setup({ seeker: { identityVerifications: [{ status: 'verified' }] }, idValues: { name: 'Ravi Kumar', dateOfBirth: '2010-01-01', gender: 'M' } });
      await expect(errorOf(service.update('acc-1', 'p-1', { dateOfBirth: '2010-01-01' }))).resolves.toMatchObject({ status: 422, code: 'UNDER_18' });
      expect(detailChanges.request).not.toHaveBeenCalled();
    });

    it('a matching change and a waiting one in the same save: the match and the other fields are written, the other waits', async () => {
      const { service, tx, detailChanges } = setup({
        seeker: { identityVerifications: [{ status: 'verified' }] },
        idValues: { name: 'Ravi Kumar', dateOfBirth: '1995-04-02', gender: 'M' },
      });
      await service.update('acc-1', 'p-1', { gender: 'male', name: 'Ravi K', spokenLanguages: ['Kannada', 'Tamil'] });
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'js-1' }, data: expect.objectContaining({ gender: 'male', name: 'Ravi Kumar' }) }));
      expect(tx.jobSeekerLanguage.create).toHaveBeenCalledTimes(2);
      expect(detailChanges.request).toHaveBeenCalledWith(expect.anything(), expect.anything(), [{ field: 'name', value: 'Ravi K' }]);
    });

    it('changes his name before the ID check, audited with the field names only', async () => {
      const { service, tx, audit } = setup();
      await service.update('acc-1', 'p-1', { name: '  Ravi   Kumar  Gowda ' });
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'js-1', identityVerifications: { none: { status: { in: ['verified', 'pending'] } } } }, data: expect.objectContaining({ name: 'Ravi Kumar Gowda' }) }));
      expect(audit.log).toHaveBeenCalledTimes(1);
      const row = (audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0];
      expect(row).toMatchObject({ actorId: 'customer:acc-1', action: 'customer.profile_updated', entityType: 'job_seeker', entityCode: 'JS-00013', changedFields: ['name'] });
      expect(JSON.stringify(row)).not.toContain('Gowda');
    });

    it('refuses a date of birth under 18 and saves nothing', async () => {
      const { service, tx, audit } = setup();
      const error = await errorOf(service.update('acc-1', 'p-1', { dateOfBirth: '2010-01-01' }));
      expect(error).toMatchObject({ status: 422, code: 'UNDER_18', field: 'dateOfBirth' });
      expect(tx.jobSeeker.updateMany).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('refuses a key that is not on the list (status, phone, payment…)', async () => {
      const { service } = setup();
      await expect(errorOf(service.update('acc-1', 'p-1', { status: 'active' }))).resolves.toMatchObject({ status: 400, code: 'VALIDATION_FAILED', field: 'status' });
      await expect(errorOf(service.update('acc-1', 'p-1', { phone: '+919999999999' }))).resolves.toMatchObject({ status: 400, field: 'phone' });
    });

    it('a locked field sent back unchanged is ignored (the whole form); after payment the salary is still 409 FIELD_LOCKED', async () => {
      const { service, tx, audit } = setup({ seeker: { identityVerifications: [{ status: 'verified' }], paymentReceivedAt: new Date('2026-12-03T00:00:00Z') } });
      const current = await service.details('acc-1', 'p-1');
      await expect(service.update('acc-1', 'p-1', { ...current.values })).resolves.toMatchObject({ code: 'JS-00013' });
      expect(tx.jobSeeker.updateMany).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
      for (const [field, value] of [['minSalary', 2000000], ['maxSalary', 2500000], ['salaryPeriod', 'daily'], ['availableFrom', '2026-12-20']] as const) {
        await expect(errorOf(service.update('acc-1', 'p-1', { [field]: value }))).resolves.toMatchObject({ status: 409, code: 'FIELD_LOCKED', field, reason: 'paid' });
      }
      expect(tx.jobSeeker.updateMany).not.toHaveBeenCalled();
    });

    it('7 Dec 2026: trades, travel distance, shift, job type and area change after payment (no "unpaid only" condition)', async () => {
      const { service, tx, jobSeekers } = setup({ seeker: { paymentReceivedAt: new Date('2026-12-03T00:00:00Z') } });
      await service.update('acc-1', 'p-1', { trades: [{ trade: 'Housekeeping', yearsExperience: 2 }], travelDistanceKm: 9, shiftPreference: 'night', locality: 'BTM', pincode: '560076' });
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'js-1' }, data: expect.objectContaining({ travelDistanceKm: 9, shiftPreference: 'night', locality: 'BTM', pincode: '560076', minSalary: 1500000 }),
      }));
      expect(tx.jobSeekerTrade.deleteMany).toHaveBeenCalledWith({ where: { jobSeekerId: 'js-1' } });
      expect(tx.jobSeekerTrade.create).toHaveBeenCalledWith({ data: expect.objectContaining({ jobSeekerId: 'js-1', trade: 'Housekeeping', isPrimary: true }) });
      // The guarantee floor itself stays frozen once paid (recalculateGuaranteeFloor refuses a paid row).
      expect(jobSeekers.recalculateGuaranteeFloor).toHaveBeenCalledWith('js-1', 'customer:acc-1');
    });

    it('owner, 21 Dec 2026: preferred work areas (up to 3, saved under our Area list names) stay editable after payment', async () => {
      const { service, tx, audit } = setup({ seeker: { paymentReceivedAt: new Date('2026-12-03T00:00:00Z') } });
      await service.update('acc-1', 'p-1', { preferredLocalities: ['banashankari ', 'JAYANAGAR'] });
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'js-1' }, data: expect.objectContaining({ preferredLocalities: ['Banashankari', 'Jayanagar'] }),
      }));
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ changedFields: ['preferredLocalities'] }));
    });

    it('refuses a fourth preferred area, a repeat and an area that is not in our list; nothing is saved', async () => {
      for (const list of [['Banashankari', 'Jayanagar', 'BTM Layout', 'HSR Layout'], ['Jayanagar', ' jayanagar'], ['Nowhere Nagar'], 'Jayanagar']) {
        const { service, tx } = setup();
        await expect(service.update('acc-1', 'p-1', { preferredLocalities: list as never })).rejects.toMatchObject({ status: 400 });
        expect(tx.jobSeeker.updateMany).not.toHaveBeenCalled();
      }
    });

    it('spoken languages stay editable after payment', async () => {
      const { service, tx } = setup({ seeker: { paymentReceivedAt: new Date('2026-12-03T00:00:00Z') } });
      await service.update('acc-1', 'p-1', { spokenLanguages: ['Kannada', 'Hindi'] });
      expect(tx.jobSeekerLanguage.deleteMany).toHaveBeenCalledWith({ where: { jobSeekerId: 'js-1' } });
      expect(tx.jobSeekerLanguage.create).toHaveBeenCalledTimes(2);
      // Not a matching change: no "unpaid only" condition on the row.
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'js-1' } }));
    });

    it('new trades before payment replace the old ones and the guarantee floor is worked out again', async () => {
      const { service, tx, jobSeekers } = setup();
      await service.update('acc-1', 'p-1', { trades: [{ trade: 'Housekeeping', yearsExperience: 2 }] });
      // 7 Dec 2026: trades are not paid-locked any more, so no "unpaid only" condition.
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'js-1' } }));
      expect(tx.jobSeekerTrade.deleteMany).toHaveBeenCalledWith({ where: { jobSeekerId: 'js-1' } });
      expect(tx.jobSeekerTrade.create).toHaveBeenCalledWith({ data: expect.objectContaining({ jobSeekerId: 'js-1', yearsExperience: 2, isPrimary: true }) });
      expect(jobSeekers.recalculateGuaranteeFloor).toHaveBeenCalledWith('js-1', 'customer:acc-1');
    });

    it('a payment landing meanwhile still refuses a salary change', async () => {
      const { service, tx, prisma } = setup();
      tx.jobSeeker.updateMany.mockResolvedValueOnce({ count: 0 });
      prisma.jobSeeker.findUnique
        .mockResolvedValueOnce(seekerRow())
        .mockResolvedValueOnce(seekerRow({ paymentReceivedAt: new Date('2026-12-06T05:59:00Z') }));
      await expect(errorOf(service.update('acc-1', 'p-1', { minSalary: 1600000 }))).resolves.toMatchObject({ status: 409, code: 'FIELD_LOCKED', field: 'minSalary', reason: 'paid' });
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'js-1', paymentReceivedAt: null } }));
    });

    it('an ID check landing between the read and the write still wins (Codex #291): the name is then checked against it', async () => {
      const { service, tx, prisma, detailChanges } = setup();
      tx.jobSeeker.updateMany.mockResolvedValueOnce({ count: 0 });
      // The first read has no check; the read after the refused write sees the waiting check.
      prisma.jobSeeker.findUnique
        .mockResolvedValueOnce(seekerRow())
        .mockResolvedValue(seekerRow({ identityVerifications: [{ status: 'pending' }] }));
      await service.update('acc-1', 'p-1', { name: 'Someone Else' });
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.jobSeeker.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'js-1', identityVerifications: { none: { status: { in: ['verified', 'pending'] } } } },
      }));
      expect(detailChanges.request).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), [{ field: 'name', value: 'Someone Else' }]);
    });

    it('checks the values like the registration form', async () => {
      const { service } = setup();
      await expect(errorOf(service.update('acc-1', 'p-1', { maxSalary: 1000000 }))).resolves.toMatchObject({ status: 400, field: 'maxSalary' });
      await expect(errorOf(service.update('acc-1', 'p-1', { pincode: '5600' }))).resolves.toMatchObject({ status: 400, field: 'pincode' });
      await expect(errorOf(service.update('acc-1', 'p-1', { shiftPreference: 'whenever' }))).resolves.toMatchObject({ status: 400, field: 'shiftPreference' });
      await expect(errorOf(service.update('acc-1', 'p-1', { trades: [] }))).resolves.toMatchObject({ status: 400, field: 'trades' });
      await expect(errorOf(service.update('acc-1', 'p-1', { name: 'R' }))).resolves.toMatchObject({ status: 400, field: 'name' });
    });
  });

  describe('business', () => {
    const owner = { kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'b-1' };

    it('a manager or branch profile sees every field locked owner_only and cannot change them', async () => {
      const { service, prisma } = setup({ profile: { ...owner, role: 'manager' } });
      const details = await service.details('acc-1', 'p-1');
      expect(details.canEdit).toBe(false);
      expect(details.locked).toMatchObject({ name: 'owner_only', openingTime: 'owner_only', billingEmail: 'owner_only' });
      await expect(errorOf(service.update('acc-1', 'p-1', { openingTime: '07:00' }))).resolves.toMatchObject({ status: 409, code: 'FIELD_LOCKED', reason: 'owner_only' });
      expect(prisma.business.update).not.toHaveBeenCalled();
      const branch = setup({ profile: { ...owner, branchId: 'br-1' } });
      expect((await branch.service.details('acc-1', 'p-1')).canEdit).toBe(false);
    });

    it('after the agreement the name and address lock; the hours and billing stay editable', async () => {
      const { service, prisma, audit } = setup({ profile: owner, agreement: true });
      const details = await service.details('acc-1', 'p-1');
      expect(details.locked).toMatchObject({ name: 'agreement_signed', businessType: 'agreement_signed', pincode: 'agreement_signed', street: 'agreement_signed' });
      expect(details.locked.openingTime).toBeUndefined();
      expect(details.values.contactPersonName).toBe('Murugan S');
      await expect(errorOf(service.update('acc-1', 'p-1', { name: 'Zoom Foods' }))).resolves.toMatchObject({ status: 409, reason: 'agreement_signed' });
      await service.update('acc-1', 'p-1', { openingTime: '07:00', billingEmail: 'accounts@example.com' });
      expect(prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'b-1' }, data: expect.objectContaining({ openingTime: '07:00', billingEmail: 'accounts@example.com', name: 'Sri Sai Tea Stall' }) }));
      expect((audit.log.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ entityType: 'business', changedFields: ['openingTime', 'billingEmail'] });
    });

    it('the one-line address follows the parts it was made from; one written by hand stays', async () => {
      const made = setup({ profile: owner, business: { address: '12, 8th Phase, JP Nagar, 560078' } });
      await made.service.update('acc-1', 'p-1', { street: '9th Phase' });
      expect(made.prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ street: '9th Phase', address: '12, 9th Phase, JP Nagar, 560078' }) }));
      const written = setup({ profile: owner, business: { address: 'Behind the temple, JP Nagar' } });
      await written.service.update('acc-1', 'p-1', { street: '9th Phase' });
      expect(written.prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ address: 'Behind the temple, JP Nagar' }) }));
    });

    it('never takes a GST or licence number, and refuses a household type', async () => {
      const { service } = setup({ profile: owner });
      await expect(errorOf(service.update('acc-1', 'p-1', { gstNumber: '29ABCDE1234F1Z5' }))).resolves.toMatchObject({ status: 400, field: 'gstNumber' });
      await expect(errorOf(service.update('acc-1', 'p-1', { businessType: 'household' }))).resolves.toMatchObject({ status: 400, field: 'businessType' });
    });

    it('before the agreement the owner can fix the shop name (the agreement then shows the new name)', async () => {
      const { service, prisma } = setup({ profile: owner });
      await service.update('acc-1', 'p-1', { name: 'Zoom Foods' });
      expect(prisma.business.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'Zoom Foods' }) }));
    });
  });

  describe('referral partner', () => {
    const partner = { kind: 'referral', jobSeekerId: null, referralId: 'rf-1' };

    it('7 Dec 2026: after the ID check a name that does not match waits for the team; a matching one is applied; the area stays editable', async () => {
      const { service, prisma, detailChanges } = setup({ profile: partner, referral: { identityVerifications: [{ status: 'verified' }] }, idValues: { name: 'Suresh B.', dateOfBirth: null, gender: null } });
      const details = await service.details('acc-1', 'p-1');
      expect(details.locked).toEqual({});
      expect(details.checkedAgainstId).toEqual(['name']);
      await service.update('acc-1', 'p-1', { name: 'Other Name' });
      expect(prisma.referral.updateMany).not.toHaveBeenCalled();
      expect(detailChanges.request).toHaveBeenCalledWith({ type: 'referral', id: 'rf-1', code: 'RF-00002' }, { accountId: 'acc-1', profileId: 'p-1' }, [{ field: 'name', value: 'Other Name' }]);
      await service.update('acc-1', 'p-1', { name: 'suresh b' });
      expect(prisma.referral.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'rf-1' }, data: expect.objectContaining({ name: 'suresh b' }) }));
      expect(detailChanges.closeFor).toHaveBeenCalledWith(prisma, 'referral', 'rf-1', ['name']);
      prisma.referral.updateMany.mockClear();
      await service.update('acc-1', 'p-1', { locality: 'Jayanagar', pincode: '560041' });
      expect(prisma.referral.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'rf-1' }, data: expect.objectContaining({ locality: 'Jayanagar', pincode: '560041', name: 'Suresh' }) }));
    });

    it("the partner's name is written only while no ID check passed or waits", async () => {
      const { service, prisma } = setup({ profile: partner });
      await service.update('acc-1', 'p-1', { name: 'Suresh Kumar' });
      expect(prisma.referral.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'rf-1', identityVerifications: { none: { status: { in: ['verified', 'pending'] } } } } }));
      prisma.referral.updateMany.mockResolvedValueOnce({ count: 0 });
      prisma.referral.findUnique.mockResolvedValueOnce({ code: 'RF-00002', name: 'Suresh', type: 'individual', language: 'en', individualRole: 'auto_driver', partnerBusinessType: null, partnerBusinessName: null, locality: 'BTM', pincode: '560076', latitude: null, longitude: null, identityVerifications: [] } as never);
      prisma.referral.findUnique.mockResolvedValue({ code: 'RF-00002', name: 'Suresh', type: 'individual', language: 'en', individualRole: 'auto_driver', partnerBusinessType: null, partnerBusinessName: null, locality: 'BTM', pincode: '560076', latitude: null, longitude: null, identityVerifications: [{ status: 'verified' }] } as never);
      // A check landed meanwhile: decided again, the name now waits for the team.
      const { detailChanges } = { detailChanges: (service as unknown as { detailChanges: { request: jest.Mock } }).detailChanges };
      await service.update('acc-1', 'p-1', { name: 'Other Name' });
      expect(detailChanges.request).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), [{ field: 'name', value: 'Other Name' }]);
    });

    it('a business detail on an individual partner is refused; the type itself never changes', async () => {
      const { service } = setup({ profile: partner });
      await expect(errorOf(service.update('acc-1', 'p-1', { partnerBusinessName: 'Shop' }))).resolves.toMatchObject({ status: 400, field: 'partnerBusinessName' });
      await expect(errorOf(service.update('acc-1', 'p-1', { type: 'business' }))).resolves.toMatchObject({ status: 400, field: 'type' });
    });
  });
});
