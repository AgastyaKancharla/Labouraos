import { firstHireBalanceInvoice, firstHireFee, firstHirePaidOutsideAmount, gstInside, splitFirstHireCredit } from '../first-hire/first-hire.rules';
import { PlacementService } from '../placement/placement.service';
import { syncVacancyFill, AUTO_FILLED_REASON } from '../placement/vacancy-fill';
import { funnelCohort, jobSeekerFunnel } from './job-seeker-funnel';
import { CeoJobSeekersService, inPool } from './ceo-job-seekers.service';
import { CeoBreachService } from './ceo-breach.service';
import { businessAuditHistoryRow, jobSeekerNameCorrected } from './audit-history';
import { RetentionService, RETENTION_DRY_RUN_JOB_NAME, RETENTION_JOB_NAME } from '../retention/retention.service';
import { InterviewService } from '../vacancy/interview.service';
import { PricingService } from '../pricing/pricing.service';
import { PaymentSucceededHooks } from '../payment/payment-succeeded-hooks';

/** CEO record-changing test, phase 2 (5 Dec 2026): C2-xx fixes. Money in paise. */
describe('CEO phase 2 fixes, 5 Dec 2026', () => {
  const placementService = (deps: Record<string, unknown>) => {
    const service = Object.create(PlacementService.prototype) as PlacementService;
    Object.assign(service, { logger: { warn: jest.fn(), log: jest.fn() }, ...deps });
    return service;
  };

  describe('C2-30: a ₹499 paid outside the app is the money received, GST inside it', () => {
    it('GST is 0 until Laboura is GST-registered (Settings rate 0), then the agreement\'s rate', async () => {
      const { paidOutsideGstPercent } = await import('../first-hire/first-hire.rules');
      expect(paidOutsideGstPercent(0, 18)).toBe(0);
      expect(paidOutsideGstPercent(18, 18)).toBe(18);
      expect(paidOutsideGstPercent(18, null)).toBe(18);
      expect(paidOutsideGstPercent(null, 18)).toBe(0);
    });

    it('₹499 at 18% is ₹422.88 + ₹76.12; at 0% all fee; never ₹588.82', () => {
      expect(firstHirePaidOutsideAmount(49_900, 18)).toEqual({ feePaise: 42_288, gstPaise: 7_612, amountPaise: 49_900 });
      expect(firstHirePaidOutsideAmount(49_900, 0)).toEqual({ feePaise: 49_900, gstPaise: 0, amountPaise: 49_900 });
      expect(gstInside(49_900, 18).feePaise + gstInside(49_900, 18).gstPaise).toBe(49_900);
    });

    it('the credit a paid-outside ₹499 carries splits with GST inside; an in-app ₹499 + GST keeps the fee first', () => {
      expect(splitFirstHireCredit(49_900, 49_900, 18)).toEqual({ feePaise: 42_288, gstPaise: 7_612 });
      expect(splitFirstHireCredit(58_882, 49_900, 18)).toEqual({ feePaise: 49_900, gstPaise: 8_982 });
      expect(splitFirstHireCredit(49_900, 49_900)).toEqual({ feePaise: 49_900, gstPaise: 0 });
    });

    it('the ₹499 plan on a paid-outside ₹499 asks nothing more (no ₹89.82 balance), and the guarantee invoice does not count its GST twice', () => {
      expect(firstHireFee({ plan: 'starter', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 49_900, firstHireFeePaise: 49_900 }))
        .toEqual({ placementFee: 42_288, gstAmount: 7_612, creditPaise: 49_900, dueNow: 0 });
      // In-app ₹499 + 18% (₹588.82) is unchanged.
      expect(firstHireFee({ plan: 'starter', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 58_882, firstHireFeePaise: 49_900 }))
        .toEqual({ placementFee: 49_900, gstAmount: 8_982, creditPaise: 58_882, dueNow: 0 });
      // 15% of ₹20,000 = ₹3,000 + ₹540 GST, less the ₹499 paid (₹422.88 + ₹76.12) = ₹2,577.12 + ₹463.88.
      const g = firstHireFee({ plan: 'guarantee', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 49_900, firstHireFeePaise: 49_900 });
      expect(g.dueNow).toBe(354_000 - 49_900);
      expect(firstHireBalanceInvoice({ placementFee: g.placementFee, gstAmount: g.gstAmount, creditPaise: 49_900, firstHireFeePaise: 49_900, amountPaise: g.dueNow, gstPercent: 18 }))
        .toEqual({ feePaise: 257_712, gstPaise: 46_388 });
    });

    it.each([
      ['not GST-registered (Settings GST 0): exactly ₹499, no GST', 0, { invoiceFeePaise: 49_900, invoiceGstPaise: 0 }],
      ['GST-registered: GST at the agreement\'s 18% inside the ₹499', 18, { invoiceFeePaise: 42_288, invoiceGstPaise: 7_612 }],
    ])('the older paid-outside backfill records ₹499 (not ₹499 + GST) at an 18% agreement — %s', async (_label, settingsGst, invoice) => {
      const created: Array<Record<string, unknown>> = [];
      const tx = {
        payment: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(({ data }) => { created.push(data); return Promise.resolve({ id: 'p', code: data.code, amount: data.amount }); }) },
        statusHistory: { create: jest.fn().mockResolvedValue({}) },
      };
      const service = placementService({
        prisma: {
          business: { findMany: jest.fn().mockResolvedValue([{ id: 'b10', code: 'BZ-00010', city: 'Bengaluru', firstHirePaidAt: new Date('2026-12-02T09:58:00Z'), firstHireFeePaise: 49_900 }]) },
          businessAgreement: { findFirst: jest.fn().mockResolvedValue({ gstPercent: 18 }) },
          $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
        },
        auditService: { log: jest.fn() },
        idService: { generateCode: jest.fn((k: string) => Promise.resolve(k === 'invoice' ? 'INV-00005' : 'PAY-00020')) },
        pricingService: { current: jest.fn().mockResolvedValue({ firstHireFeePaise: 49_900, gstPercent: settingsGst }) },
      });
      expect(await service.recordEarlierPaidOutsideFirstHires()).toBe(1);
      expect(created[0]).toMatchObject({ amount: 49_900, expectedAmountPaise: 49_900, ...invoice });
    });

    it('corrects the existing ₹588.82 row to exactly ₹499 with no GST while Laboura is not GST-registered, as the System, once', async () => {
      const row = { id: 'pay5', code: 'PAY-00020', amount: 58_882, invoiceCode: 'INV-00005', invoiceFeePaise: 49_900, invoiceGstPaise: 8_982, confirmedAt: new Date('2026-12-02T09:58:00Z'), paidAt: null, city: 'Bengaluru', bankCredit: null, business: { id: 'b10', code: 'BZ-00010', firstHireFeePaise: 49_900 } };
      const updates: Array<Record<string, unknown>> = [];
      const tx = {
        payment: { updateMany: jest.fn(({ data }) => { updates.push(data); return Promise.resolve({ count: 1 }); }) },
        placement: { findMany: jest.fn().mockResolvedValue([{ id: 'pl9', code: 'PL-00009', firstHirePlan: 'starter', placementFee: 49_900, gstAmount: 8_982, firstHireCreditPaise: 58_882 }]), update: jest.fn() },
      };
      const audit = { log: jest.fn() };
      const prisma = {
        payment: { findMany: jest.fn().mockResolvedValue([row]) },
        businessAgreement: { findFirst: jest.fn().mockResolvedValue({ gstPercent: 18 }) },
        monthClose: { findUnique: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
      };
      const service = placementService({ prisma, auditService: audit, pricingService: { current: jest.fn().mockResolvedValue({ firstHireFeePaise: 49_900, gstPercent: 0 }) } });
      expect(await service.correctPaidOutsideFirstHireAmounts()).toBe(1);
      expect(updates[0]).toEqual({ amount: 49_900, expectedAmountPaise: 49_900, invoiceFeePaise: 49_900, invoiceGstPaise: 0 });
      expect(tx.placement.update).toHaveBeenCalledWith({ where: { id: 'pl9' }, data: { firstHireCreditPaise: 49_900, placementFee: 49_900, gstAmount: 0 } });
      // The placement change is in the audit row too (Codex on #287).
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        actorId: 'system', action: 'payment.first_hire_paid_outside_corrected', entityCode: 'PAY-00020',
        before: expect.objectContaining({ amountPaise: 58_882, placements: [{ id: 'pl9', code: 'PL-00009', firstHireCreditPaise: 58_882, placementFee: 49_900, gstAmount: 8_982 }] }),
        after: expect.objectContaining({ amountPaise: 49_900, invoiceGstPaise: 0, placements: [{ id: 'pl9', code: 'PL-00009', firstHireCreditPaise: 49_900, placementFee: 49_900, gstAmount: 0 }] }),
        changedFields: expect.arrayContaining(['amount', 'placement.firstHireCreditPaise']),
      }));
      tx.placement.findMany.mockResolvedValue([]);
      // Run again: the row is ₹499 now, so nothing changes.
      prisma.payment.findMany.mockResolvedValueOnce([{ ...row, amount: 49_900 }]);
      updates.length = 0;
      expect(await service.correctPaidOutsideFirstHireAmounts()).toBe(0);
      expect(updates).toHaveLength(0);
      // A row a person typed differently, one linked to a bank credit, or one in a closed month is left alone.
      prisma.payment.findMany.mockResolvedValueOnce([{ ...row, amount: 50_000 }, { ...row, id: 'x', bankCredit: { id: 'bc' } }]);
      expect(await service.correctPaidOutsideFirstHireAmounts()).toBe(0);
      prisma.payment.findMany.mockResolvedValueOnce([row]);
      prisma.monthClose.findUnique.mockResolvedValueOnce({ status: 'closed' });
      expect(await service.correctPaidOutsideFirstHireAmounts()).toBe(0);
    });

    it('once GST-registered, the corrected ₹499 carries the agreement\'s GST inside it (₹422.88 + ₹76.12)', async () => {
      const row = { id: 'pay5', code: 'PAY-00020', amount: 58_882, invoiceCode: 'INV-00005', invoiceFeePaise: 49_900, invoiceGstPaise: 8_982, confirmedAt: new Date('2026-12-02T09:58:00Z'), paidAt: null, city: 'Bengaluru', bankCredit: null, business: { id: 'b10', code: 'BZ-00010', firstHireFeePaise: 49_900 } };
      const updates: Array<Record<string, unknown>> = [];
      const tx = { payment: { updateMany: jest.fn(({ data }) => { updates.push(data); return Promise.resolve({ count: 1 }); }) }, placement: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() } };
      const service = placementService({
        prisma: { payment: { findMany: jest.fn().mockResolvedValue([row]) }, businessAgreement: { findFirst: jest.fn().mockResolvedValue({ gstPercent: 18 }) }, monthClose: { findUnique: jest.fn().mockResolvedValue(null) }, $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)) },
        auditService: { log: jest.fn() },
        pricingService: { current: jest.fn().mockResolvedValue({ firstHireFeePaise: 49_900, gstPercent: 18 }) },
      });
      expect(await service.correctPaidOutsideFirstHireAmounts()).toBe(1);
      expect(updates[0]).toEqual({ amount: 49_900, expectedAmountPaise: 49_900, invoiceFeePaise: 42_288, invoiceGstPaise: 7_612 });
    });

    it('records a new paid-outside ₹499 as ₹499 too (FirstHireService.recordPaidOutside)', async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { FirstHireService } = require('../first-hire/first-hire.service');
      const created: Array<Record<string, unknown>> = [];
      const tx = {
        business: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        payment: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn(), create: jest.fn(({ data }) => { created.push(data); return Promise.resolve({ id: 'p', code: data.code, amount: data.amount }); }) },
        statusHistory: { create: jest.fn() },
      };
      const service = Object.create(FirstHireService.prototype);
      Object.assign(service, {
        prisma: {
          business: { findFirst: jest.fn().mockResolvedValue({ id: 'b', code: 'BZ-1', city: 'Bengaluru', firstHirePaidAt: null, firstHireFeePaise: 49_900 }), findUnique: jest.fn().mockResolvedValue({ id: 'b', code: 'BZ-1', city: 'Bengaluru', firstHirePaidAt: null, firstHireFeePaise: 49_900 }) },
          businessAgreement: { findFirst: jest.fn().mockResolvedValue({ gstPercent: 18 }) },
          $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
        },
        pricing: { current: jest.fn().mockResolvedValue({ firstHireFeePaise: 49_900, gstPercent: 0 }) },
        ids: { generateCode: jest.fn().mockResolvedValue('X-1') },
        audit: { log: jest.fn() },
        business: jest.fn().mockResolvedValue({ id: 'b', code: 'BZ-1', city: 'Bengaluru', firstHirePaidAt: null, firstHireFeePaise: 49_900 }),
        status: jest.fn().mockResolvedValue({}),
      });
      await service.recordPaidOutside('BZ-1', { note: 'cash to Sanket, 2 Dec', method: 'cash' }, { id: 'ceo', role: 'ceo' });
      // Not GST-registered (Settings GST 0): exactly ₹499, no GST, whatever the agreement froze.
      expect(created[0]).toMatchObject({ amount: 49_900, expectedAmountPaise: 49_900, invoiceFeePaise: 49_900, invoiceGstPaise: 0, method: 'cash' });
    });
  });

  it('C2-31: every received ₹499 first hire without an invoice gets exactly one, as the System', async () => {
    const audit = { log: jest.fn() };
    const prisma = {
      payment: {
        findMany: jest.fn().mockResolvedValue([{ id: 'p2', code: 'PAY-00011', amount: 49_900, confirmedAt: new Date('2026-12-02T05:00:00Z'), paidAt: null, createdAt: new Date('2026-12-02T05:00:00Z'), confirmedBy: 'bank', city: 'Bengaluru', business: { id: 'b13', code: 'BZ-00013', firstHireFeePaise: 49_900 } }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      monthClose: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = placementService({ prisma, auditService: audit, idService: { generateCode: jest.fn().mockResolvedValue('INV-00006') } });
    expect(await service.issueMissingFirstHireInvoices()).toBe(1);
    expect(prisma.payment.findMany.mock.calls[0][0].where).toMatchObject({ type: 'first_hire_fee', invoiceCode: null });
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({ where: { id: 'p2', invoiceCode: null }, data: { invoiceCode: 'INV-00006', invoiceFeePaise: 49_900, invoiceGstPaise: 0 } });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'system', action: 'payment.first_hire_invoice_issued' }));
    // Claimed meanwhile by another run: no second invoice.
    prisma.payment.updateMany.mockResolvedValueOnce({ count: 0 });
    audit.log.mockClear();
    expect(await service.issueMissingFirstHireInvoices()).toBe(0);
    expect(audit.log).not.toHaveBeenCalled();
  });

  describe('C2-34 and the pool: one cohort rule, paid means a payment row, TEST records only on the test site', () => {
    const range = { from: new Date('2026-11-30T18:30:00Z'), to: new Date('2026-12-31T18:29:59Z') };
    it('the funnel counts the same people at every step, each a part of the one before', async () => {
      const prisma = {
        jobSeeker: { count: jest.fn().mockResolvedValueOnce(8).mockResolvedValueOnce(2).mockResolvedValueOnce(3) },
        interview: {
          findMany: jest.fn().mockResolvedValueOnce([{ jobSeekerId: 'a' }, { jobSeekerId: 'b' }]).mockResolvedValueOnce([{ jobSeekerId: 'a' }]),
          count: jest.fn().mockResolvedValue(1),
        },
        placement: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const out = await jobSeekerFunnel(prisma as never, range, { LABOURA_SETUP: 'production' } as NodeJS.ProcessEnv);
      expect(out).toMatchObject({ registered: 8, paid: 3, paidPercent: 38, offered: 2, offeredPercent: 67, accepted: 1, acceptedPercent: 50, joined: 0, joinedPercent: 0, cohort: 'registered_in_period' });
      const paidWhere = prisma.jobSeeker.count.mock.calls[2][0].where;
      expect(paidWhere).toMatchObject({ phoneVerified: true, NOT: { code: { startsWith: 'JS-T' } }, payments: { some: { type: { in: ['activation', 'reactivation'] }, status: { in: ['succeeded', 'completed'] } } } });
      expect(prisma.interview.findMany.mock.calls[0][0].where.jobSeeker).toEqual(paidWhere);
    });

    it('TEST records stay on the test site and leave on the live site; the pool needs a received ₹499', () => {
      expect(funnelCohort(range, { LABOURA_SETUP: 'test' } as NodeJS.ProcessEnv)).not.toHaveProperty('NOT');
      expect(inPool({ LABOURA_SETUP: 'test' } as NodeJS.ProcessEnv)).toEqual({
        status: 'active',
        placements: { none: { status: { in: ['awaiting_payment', 'confirmed', 'active'] } } },
        payments: { some: { type: { in: ['activation', 'reactivation'] }, status: { in: ['succeeded', 'completed'] } } },
      });
      expect(inPool({} as NodeJS.ProcessEnv)).toMatchObject({ NOT: { code: { startsWith: 'JS-T' } } });
    });

    it('13 Dec: the in_pool list filter is the same group the "Active in pool" tile counts; "active" stays the wider status list', () => {
      const seekers = new CeoJobSeekersService({} as never, {} as never, {} as never, {} as never);
      const query = { range: {}, page: { page: 1, pageSize: 50, skip: 0 } };
      const pool = seekers['listWhere']({ ...query, status: 'in_pool' }, { maxHits: 3 });
      expect(pool).toEqual({ AND: [{ anonymisedAt: null }, inPool()] });
      const wide = seekers['listWhere']({ ...query, status: 'active' }, { maxHits: 3 });
      expect(wide).toEqual({ AND: [{ anonymisedAt: null }, { status: 'active' }] });
    });
  });

  describe('C2-28: a drill closes without a false "Board told"', () => {
    const open = { id: 'br1', code: 'BR-00001', discoveredAt: new Date('2026-12-05T10:29:00Z'), reportDueAt: new Date('2026-12-08T10:29:00Z'), summary: 'drill', dataAffected: 'none', peopleAffected: 0, status: 'open', steps: [], told: [], boardToldAt: null, createdByStaffId: 'ceo', closedAt: null, closedByStaffId: null, createdAt: new Date(), updatedAt: new Date() };
    it('closes with a reason, records nobody as told, stops the alarm and is audited', async () => {
      const prisma = { dataBreach: { findUnique: jest.fn().mockResolvedValue(open), update: jest.fn(({ data }) => Promise.resolve({ ...open, ...data })) } };
      const audit = { log: jest.fn() };
      const service = new CeoBreachService(prisma as never, audit as never, {} as never);
      const now = new Date('2026-12-09T00:00:00Z'); // past the 72 hours
      const view = await service.closeWithoutNotice('ceo', 'br1', { outcome: 'drill', reason: 'TEST drill on the test site' }, now);
      expect(view).toMatchObject({ status: 'closed', boardToldAt: null, overdue: false, hoursLeft: null, closedAs: 'drill', closedAsLabel: 'Drill / test' });
      expect(prisma.dataBreach.update.mock.calls[0][0].data).not.toHaveProperty('told');
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'privacy.breach_closed_without_notice', entityCode: 'BR-00001' }));
      await expect(service.closeWithoutNotice('ceo', 'br1', { outcome: 'drill', reason: 'no' }, now)).rejects.toThrow(/few words/);
      await expect(service.closeWithoutNotice('ceo', 'br1', { outcome: 'other', reason: 'a long enough reason' }, now)).rejects.toThrow(/outcome/);
      prisma.dataBreach.findUnique.mockResolvedValueOnce({ ...open, boardToldAt: new Date() });
      await expect(service.closeWithoutNotice('ceo', 'br1', { reason: 'a long enough reason' }, now)).rejects.toThrow(/Board was told/);
    });
  });

  describe('C2-05: a full vacancy closes as filled, and opens again when a seat frees', () => {
    const db = (vacancy: Record<string, unknown>, counts: { filled?: number; held?: number; replacing?: number }, last?: Record<string, unknown> | null) => ({
      vacancy: {
        findUnique: jest.fn().mockResolvedValue(vacancy),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(counts.replacing ?? 0),
      },
      placement: { count: jest.fn(({ where }) => Promise.resolve(where.paidAt ? counts.filled ?? 0 : counts.held ?? 0)) },
      statusHistory: { findFirst: jest.fn().mockResolvedValue(last ?? null), create: jest.fn() },
    });
    it('2 of 2 filled closes it; 1 of 2 does not; a replacement vacancy keeps its own rule', async () => {
      const full = db({ id: 'v18', status: 'open', headcount: 2, replacementForPlacementId: null }, { filled: 2 });
      expect(await syncVacancyFill(full as never, 'v18')).toBe('filled');
      expect(full.vacancy.updateMany).toHaveBeenCalledWith({ where: { id: 'v18', status: 'open' }, data: { status: 'filled' } });
      expect(full.statusHistory.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ toStatus: 'filled', reason: AUTO_FILLED_REASON }) }));
      expect(await syncVacancyFill(db({ id: 'v', status: 'open', headcount: 2, replacementForPlacementId: null }, { filled: 1 }) as never, 'v')).toBeNull();
      expect(await syncVacancyFill(db({ id: 'v', status: 'open', headcount: 1, replacementForPlacementId: 'pl' }, { filled: 1 }) as never, 'v')).toBeNull();
    });
    it('reopens only a vacancy it closed, when fewer seats are held and no replacement search took over', async () => {
      const auto = { toStatus: 'filled', reason: AUTO_FILLED_REASON };
      const freed = db({ id: 'v', status: 'filled', headcount: 2, replacementForPlacementId: null }, { held: 1 }, auto);
      expect(await syncVacancyFill(freed as never, 'v')).toBe('reopened');
      expect(await syncVacancyFill(db({ id: 'v', status: 'filled', headcount: 2, replacementForPlacementId: null }, { held: 1, replacing: 1 }, auto) as never, 'v')).toBeNull();
      expect(await syncVacancyFill(db({ id: 'v', status: 'filled', headcount: 2, replacementForPlacementId: null }, { held: 1 }, { toStatus: 'filled', reason: 'closed by hand' }) as never, 'v')).toBeNull();
      expect(await syncVacancyFill(db({ id: 'v', status: 'filled', headcount: 2, replacementForPlacementId: null }, { held: 2 }, auto) as never, 'v')).toBeNull();
    });
    it('a payment hook may have several listeners (the fee and the vacancy rule)', async () => {
      const hooks = new PaymentSucceededHooks();
      const a = jest.fn().mockRejectedValue(new Error('x'));
      const b = jest.fn().mockResolvedValue(undefined);
      hooks.on('placement_fee', a);
      hooks.on('placement_fee', b);
      await hooks.succeeded('placement_fee', 'p', new Date());
      expect(a).toHaveBeenCalled();
      expect(b).toHaveBeenCalled();
    });
  });

  it('C2-16 / C2-19: pause, suspension, zone and name changes reach the History card from the audit trail', () => {
    const base = { before: {}, after: {}, reason: 'TEST', changedFields: [], createdAt: new Date('2026-12-05T10:00:00Z'), actor: { name: 'Agastya' } };
    expect(businessAuditHistoryRow({ ...base, action: 'business.paused' })).toMatchObject({ status: 'Paused', by: 'Agastya', reason: 'TEST' });
    expect(businessAuditHistoryRow({ ...base, action: 'business.unpaused' })?.status).toBe('Unpaused');
    expect(businessAuditHistoryRow({ ...base, action: 'business.suspended', after: { suspendedUntil: '2027-01-04T10:00:00Z', permanent: false } })?.status).toBe('Suspended until 4 Jan 2027');
    expect(businessAuditHistoryRow({ ...base, action: 'business.suspension_lifted' })?.status).toBe('Suspension lifted');
    expect(businessAuditHistoryRow({ ...base, action: 'business.minimum_wage_zone_set', before: { minimumWageZone: 1 }, after: { minimumWageZone: 2 } })?.status).toBe('Minimum wage zone 1 → 2');
    expect(businessAuditHistoryRow({ ...base, action: 'business.update', changedFields: ['name'], before: { name: 'Annapurna' }, after: { name: 'Annapoorna' } })?.status).toBe('Name corrected (Annapurna → Annapoorna)');
    expect(businessAuditHistoryRow({ ...base, action: 'business.update', changedFields: ['pincode'] })).toBeNull();
    const js = jobSeekerNameCorrected({ ...base, action: 'job_seeker.update', changedFields: ['name'], before: { name: 'secret' }, after: { name: 'secret2' } });
    expect(js).toEqual({ at: '2026-12-05T10:00:00.000Z', kind: 'name_corrected', text: 'name_corrected', by: 'Agastya', detail: 'TEST' });
    expect(JSON.stringify(js)).not.toContain('secret');
  });

  it('C2-11: a dry run never becomes the last run; it is shown apart', async () => {
    const real = { jobName: RETENTION_JOB_NAME, details: { executedAt: '2026-12-04T20:30:00Z', dryRun: false, profilesAnonymised: { total: 0 } } };
    const oldDry = { jobName: RETENTION_JOB_NAME, details: { executedAt: '2026-12-05T10:10:00Z', dryRun: true, profilesAnonymised: { total: 0 } } };
    const newDry = { jobName: RETENTION_DRY_RUN_JOB_NAME, createdAt: new Date('2026-12-05T09:00:00Z'), details: { executedAt: '2026-12-05T09:00:00Z', dryRun: true, profilesAnonymised: { total: 0 } } };
    const older = { ...oldDry, createdAt: new Date('2026-12-05T10:10:00Z') };
    const prisma = {
      jobRun: {
        findFirst: jest.fn(({ where }) => Promise.resolve(where.jobName === RETENTION_DRY_RUN_JOB_NAME ? newDry : where.details ? older : real)),
      },
    };
    const service = Object.create(RetentionService.prototype) as RetentionService;
    Object.assign(service, { prisma });
    expect((await service.getLatestSummary())?.executedAt.toISOString()).toBe('2026-12-04T20:30:00.000Z');
    // The real run is the newest row that is not a dry run, queried directly (no window).
    expect(prisma.jobRun.findFirst.mock.calls[0][0].where).toEqual({ jobName: RETENTION_JOB_NAME, outcome: 'success', NOT: { details: { path: ['dryRun'], equals: true } } });
    // The last dry run: its own row, or an older one logged under the nightly name — the newer of the two.
    expect((await service.getLatestDryRun())?.executedAt.toISOString()).toBe('2026-12-05T10:10:00.000Z');
  });

  it('C2-07: open result-due reminders whose interview already has a result (or was moved) close, once', async () => {
    const reviewFlags = { resolveAutomatically: jest.fn().mockResolvedValue(undefined) };
    const prisma = {
      reviewFlag: { findMany: jest.fn().mockResolvedValue([{ id: 'fl70', subjectId: 'i1' }, { id: 'fl71', subjectId: 'i2' }, { id: 'fl72', subjectId: 'i3' }]) },
      interview: { findMany: jest.fn().mockResolvedValue([
        { id: 'i1', status: 'completed', result: 'selected', resultRecordedAt: new Date() },
        { id: 'i2', status: 'rescheduled', result: null, resultRecordedAt: null },
        { id: 'i3', status: 'confirmed', result: null, resultRecordedAt: null },
      ]) },
    };
    const service = Object.create(InterviewService.prototype) as InterviewService;
    Object.assign(service, { prisma, reviewFlags, resultReminderLogger: { warn: jest.fn() } });
    expect(await service.closeAnsweredResultReminders()).toBe(2);
    expect(reviewFlags.resolveAutomatically).toHaveBeenCalledWith('fl70', 'The interview result was recorded (selected)');
    expect(reviewFlags.resolveAutomatically).toHaveBeenCalledWith('fl71', 'The interview was moved to a new time');
    expect(reviewFlags.resolveAutomatically).not.toHaveBeenCalledWith('fl72', expect.anything());
  });

  it('C2-07: the cleanup pages through every open reminder (500 at a time), not only the first page', async () => {
    const page1 = Array.from({ length: 500 }, (_, i) => ({ id: `f${String(i).padStart(4, '0')}`, subjectId: 'i-open' }));
    const page2 = [{ id: 'f9999', subjectId: 'i-done' }];
    const reviewFlags = { resolveAutomatically: jest.fn().mockResolvedValue(undefined) };
    const prisma = {
      reviewFlag: { findMany: jest.fn().mockResolvedValueOnce(page1).mockResolvedValueOnce(page2) },
      interview: { findMany: jest.fn(({ where }) => Promise.resolve(where.id.in.includes('i-done') ? [{ id: 'i-done', status: 'completed', result: 'not_selected', resultRecordedAt: new Date() }] : [{ id: 'i-open', status: 'confirmed', result: null, resultRecordedAt: null }])) },
    };
    const service = Object.create(InterviewService.prototype) as InterviewService;
    Object.assign(service, { prisma, reviewFlags, resultReminderLogger: { warn: jest.fn() } });
    expect(await service.closeAnsweredResultReminders()).toBe(1);
    expect(prisma.reviewFlag.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.reviewFlag.findMany.mock.calls[1][0].where.id).toEqual({ gt: 'f0499' });
    expect(reviewFlags.resolveAutomatically).toHaveBeenCalledWith('f9999', 'The interview result was recorded (not selected)');
  });

  it('C2-13: a fee or GST over 100% is refused by the server', async () => {
    const prisma = { pricingPolicy: { findFirst: jest.fn().mockResolvedValue({ id: 'pp', placementFeePercent: 15, gstPercent: 0 }), create: jest.fn() } };
    const service = new PricingService(prisma as never, { log: jest.fn() } as never);
    jest.spyOn(service, 'current').mockResolvedValue({ id: 'pp', placementFeePercent: 15, gstPercent: 0 } as never);
    await expect(service.createVersion({ placementFeePercent: 101 } as never, 'ceo')).rejects.toThrow(/0 to 100/);
    await expect(service.createVersion({ gstPercent: -1 } as never, 'ceo')).rejects.toThrow(/0 to 100/);
    expect(prisma.pricingPolicy.create).not.toHaveBeenCalled();
  });
});
