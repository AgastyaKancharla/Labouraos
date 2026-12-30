import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import {
  changePercent,
  daysLeft,
  daysSince,
  istDayKey,
  istStartOfMonth,
  monthBuckets,
  parsePage,
  parseRange,
  percent,
  previousRange,
  refundBucket,
  sumPaise,
  weekBuckets,
  mondayWeekBuckets,
  countBy,
  median,
} from './ceo-common';
import { gstDueDates, MONEY_IN_TYPES, summariseReceived, withBypassCharges } from './ceo-money.service';
import { placementStage } from './ceo-placements.service';
import { CeoJobSeekersService, NearRefundRow } from './ceo-job-seekers.service';
import { CeoPortalController } from './ceo-portal.controller';
import { ROLES_METADATA_KEY } from '../../common/rbac/roles.decorator';

describe('CEO portal helpers', () => {
  const now = new Date('2026-11-11T06:30:00.000Z'); // 12:00 IST

  it('works in IST calendar days', () => {
    expect(istDayKey(new Date('2026-10-31T19:00:00.000Z'))).toBe('2026-11-01');
    expect(istStartOfMonth(now).toISOString()).toBe('2026-10-31T18:30:00.000Z');
  });

  it('defaults the period to this month so far and refuses a backwards range', () => {
    const range = parseRange(undefined, undefined, now);
    expect(range.from.toISOString()).toBe('2026-10-31T18:30:00.000Z');
    expect(range.to).toBe(now);
    expect(() => parseRange('2026-11-10T00:00:00Z', '2026-11-01T00:00:00Z', now)).toThrow(BadRequestException);
    expect(() => parseRange('nonsense', undefined, now)).toThrow(BadRequestException);
  });

  it('pages from 1 and caps a download at 5,000 rows', () => {
    expect(parsePage(undefined, undefined)).toEqual({ page: 1, pageSize: 25, skip: 0 });
    expect(parsePage('3', '10')).toEqual({ page: 3, pageSize: 10, skip: 20 });
    expect(parsePage('0', '999999').pageSize).toBe(5000);
  });

  it('counts guarantee days left and puts them in the 0–5, 6–10, 11–15 groups', () => {
    const paid = new Date(now.getTime() - 28 * 24 * 3600 * 1000);
    expect(daysLeft(paid, 30, now)).toBe(2);
    expect(daysSince(paid, now)).toBe(28);
    expect(refundBucket(0, 15)).toBe('0-5');
    expect(refundBucket(5, 15)).toBe('0-5');
    expect(refundBucket(6, 15)).toBe('6-10');
    expect(refundBucket(11, 15)).toBe('11-15');
    expect(refundBucket(15, 15)).toBe('11-15');
    expect(refundBucket(16, 15)).toBeNull();
    expect(refundBucket(-1, 15)).toBeNull();
  });

  it('compares with the period just before, without dividing by zero', () => {
    const range = { from: new Date('2026-11-01T00:00:00Z'), to: new Date('2026-11-10T23:59:59Z') };
    const before = previousRange(range);
    expect(before.to.getTime()).toBe(range.from.getTime() - 1);
    expect(before.to.getTime() - before.from.getTime()).toBe(range.to.getTime() - range.from.getTime());
    expect(changePercent(118, 100)).toBe(18);
    expect(changePercent(5, 0)).toBeNull();
    expect(percent(1, 3)).toBe(33);
    expect(percent(1, 0)).toBe(0);
  });

  it('builds six 7-day weeks and five calendar months ending on the period end', () => {
    const weeks = weekBuckets(now, 6);
    expect(weeks).toHaveLength(6);
    expect(weeks[5].start).toBe('2026-11-05');
    expect(weeks[0].start).toBe('2026-10-01');
    const months = monthBuckets(now, 5);
    expect(months.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(monthBuckets(new Date('2026-01-15T00:00:00Z'), 2).map((m) => m.month)).toEqual(['2025-12', '2026-01']);
  });

  it('builds real weeks, Monday to Sunday in IST, the running one marked', () => {
    // Wednesday 11 Nov 2026, 12:00 IST: this week is Mon 9 to Sun 15 Nov and is still running.
    const weeks = mondayWeekBuckets(now, 6);
    expect(weeks).toHaveLength(6);
    expect(weeks.map((w) => w.start)).toEqual(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09']);
    expect(weeks.map((w) => w.end)).toEqual(['2026-10-11', '2026-10-18', '2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15']);
    expect(weeks.map((w) => w.running)).toEqual([false, false, false, false, false, true]);
    // whole weeks run from 00:00 IST Monday to 23:59:59.999 IST Sunday; the running one stops at "now"
    expect(weeks[4].from.toISOString()).toBe('2026-11-01T18:30:00.000Z');
    expect(weeks[4].to.toISOString()).toBe('2026-11-08T18:29:59.999Z');
    expect(weeks[5].to.toISOString()).toBe(now.toISOString());
  });

  it('puts a Sunday in the week that ends on it and starts a new week at midnight IST on Monday', () => {
    const sundayNight = new Date('2026-12-27T17:00:00.000Z'); // Sun 27 Dec, 10:30 PM IST
    const sun = mondayWeekBuckets(sundayNight, 2);
    expect(sun.map((w) => [w.start, w.end, w.running])).toEqual([
      ['2026-12-14', '2026-12-20', false],
      ['2026-12-21', '2026-12-27', true],
    ]);
    const mondayAfterMidnight = new Date('2026-12-27T18:45:00.000Z'); // Mon 28 Dec, 00:15 IST
    const mon = mondayWeekBuckets(mondayAfterMidnight, 2);
    expect(mon.map((w) => [w.start, w.end, w.running])).toEqual([
      ['2026-12-21', '2026-12-27', false],
      ['2026-12-28', '2027-01-03', true],
    ]);
  });

  it('does not call a week running when the period ended in a finished week', () => {
    const past = new Date('2026-11-12T06:30:00.000Z');
    const weeks = mondayWeekBuckets(past, 1, new Date('2026-12-27T00:00:00.000Z'));
    expect(weeks[0].running).toBe(false);
  });

  it('adds money only as integer paise', () => {
    expect(sumPaise([49900, 49900])).toBe(99800);
    expect(() => sumPaise([499.5])).toThrow(TypeError);
    expect(countBy(['a', 'b', 'a', null], (x) => x)).toEqual([
      { name: 'a', count: 2 },
      { name: 'b', count: 1 },
    ]);
    expect(median([3, 1, 2])).toBe(2);
  });

  it('counts placement fees without GST and ₹499s with none, minus refunds paid', () => {
    const totals = summariseReceived(
      [
        { type: 'activation', amount: 49900, placement: null },
        { type: 'activation', amount: 49900, placement: null },
        { type: 'placement_fee', amount: 1003000, placement: { placementFee: 850000, gstAmount: 153000 } },
      ],
      [{ amount: 49900 }],
    );
    expect(totals).toMatchObject({
      activationPaise: 99800,
      activationCount: 2,
      placementFeePaise: 850000,
      placementCount: 1,
      gstPaise: 153000,
      grossPaise: 949800,
      refundsPaidPaise: 49900,
      netPaise: 899900,
      receivedInclGstPaise: 1102800,
    });
  });

  it('counts a paid replacement salary-upgrade difference (D3) like a placement fee: fee in gross, GST with the GST', () => {
    const totals = summariseReceived(
      [
        { type: 'placement_fee', amount: 1003000, placement: { placementFee: 850000, gstAmount: 153000 } },
        { type: 'replacement_upgrade', amount: 118000, placement: { placementFee: 100000, gstAmount: 18000 } },
      ],
      [],
    );
    expect(totals).toMatchObject({ placementFeePaise: 950000, placementCount: 2, gstPaise: 171000, grossPaise: 950000 });
    expect(MONEY_IN_TYPES).toContain('replacement_upgrade');
  });

  it('counts a paid no-bypass charge: fee + penalty in gross and net, its GST with the GST, as FN-Tax and the books do', () => {
    const totals = summariseReceived(
      [
        { type: 'activation', amount: 49900, placement: null },
        { type: 'placement_fee', amount: 1003000, placement: { placementFee: 850000, gstAmount: 153000 } },
        // ₹15,000 salary: full fee ₹7,500 + 50% penalty ₹3,750 = ₹11,250, GST 18% ₹2,025, total ₹13,275.
        { type: 'bypass_charge', amount: 1327500, placement: null, bypass: { taxablePaise: 1125000, gstPaise: 202500 } },
      ],
      [],
    );
    expect(totals).toMatchObject({
      bypassChargePaise: 1125000,
      bypassChargeCount: 1,
      gstPaise: 153000 + 202500,
      grossPaise: 49900 + 850000 + 1125000,
      netPaise: 49900 + 850000 + 1125000,
      receivedInclGstPaise: 49900 + 1003000 + 1327500,
    });
  });

  it('a bypass payment whose charge is cancelled or missing counts nothing, never its gross amount', () => {
    const totals = summariseReceived(
      [
        { type: 'activation', amount: 49900, placement: null },
        { type: 'bypass_charge', amount: 1327500, placement: null, bypass: null },
      ],
      [],
    );
    expect(totals).toMatchObject({ bypassChargePaise: 0, bypassChargeCount: 0, gstPaise: 0, grossPaise: 49900, receivedInclGstPaise: 49900 });
  });

  it('withBypassCharges: a standing charge gives fee + penalty and GST; a cancelled or missing one gives nothing', async () => {
    const findMany = jest.fn().mockResolvedValue([
      { paymentId: 'p-ok', status: 'raised', feePaise: 750000, penaltyPaise: 375000, gstPaise: 202500 },
      { paymentId: 'p-cancelled', status: 'cancelled', feePaise: 750000, penaltyPaise: 375000, gstPaise: 202500 },
    ]);
    const rows = await withBypassCharges({ bypassCharge: { findMany } } as never, [
      { id: 'p-ok', type: 'bypass_charge' },
      { id: 'p-cancelled', type: 'bypass_charge' },
      { id: 'p-missing', type: 'bypass_charge' },
      { id: 'p-fee', type: 'placement_fee' },
    ]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { paymentId: { in: ['p-ok', 'p-cancelled', 'p-missing'] } } }));
    expect(rows.map((r) => r.bypass)).toEqual([{ taxablePaise: 1125000, gstPaise: 202500 }, null, null, null]);
  });

  it('dates GSTR-1 on the 11th and GSTR-3B on the 20th of the next month', () => {
    expect(gstDueDates(new Date('2026-10-20T10:00:00Z'))).toEqual({ gstr1: '2026-11-11', gstr3b: '2026-11-20' });
    expect(gstDueDates(new Date('2026-12-31T10:00:00Z'))).toEqual({ gstr1: '2027-01-11', gstr3b: '2027-01-20' });
  });

  it('names each placement stage', () => {
    const base = { paidAt: new Date(), joinedDate: new Date(), guaranteeEndedReason: null };
    expect(placementStage({ ...base, status: 'active' })).toBe('working');
    expect(placementStage({ ...base, status: 'confirmed', joinedDate: null })).toBe('paid_not_joined');
    expect(placementStage({ ...base, status: 'dropped_out' })).toBe('replacement');
    expect(placementStage({ ...base, status: 'completed' })).toBe('cleared');
    expect(placementStage({ ...base, status: 'dropped_out', guaranteeEndedReason: 'refunded' })).toBe('refunded');
    expect(placementStage({ ...base, status: 'awaiting_payment', paidAt: null, joinedDate: null })).toBe('awaiting_payment');
  });

  it('totals the close-to-a-refund rows per side and per group', () => {
    const row = (kind: NearRefundRow['kind'], bucket: NearRefundRow['bucket'], atStakePaise: number) =>
      ({ kind, bucket, atStakePaise }) as NearRefundRow;
    const summary = CeoJobSeekersService.summariseNearRefund([
      row('job_seeker', '0-5', 49900),
      row('job_seeker', '11-15', 49900),
      row('business', '6-10', 800000),
    ]);
    expect(summary.jobSeekers).toMatchObject({ count: 2, atStakePaise: 99800, buckets: { '0-5': 1, '6-10': 0, '11-15': 1 } });
    expect(summary.businesses).toMatchObject({ count: 1, atStakePaise: 800000, buckets: { '6-10': 1 } });
  });
});

describe('CEO money totals: the first hire (1 Dec 2026)', () => {
  it('counts the ₹499, a ₹0 covered selection, a balance and a guarantee once each, at what was received, with no GST', () => {
    const totals = summariseReceived(
      [
        { type: 'first_hire_fee', amount: 49900, placement: null },
        // ₹499 plan: the first selection is confirmed with a ₹0 request (fee 499 on the placement).
        { type: 'placement_fee', amount: 0, placement: { placementFee: 49900, gstAmount: 0, firstHirePlan: 'starter' } },
        // Guarantee added later: 15% of ₹20,000 less the ₹499 (the placement now shows the full ₹3,000).
        { type: 'guarantee_upgrade', amount: 250100, placement: { placementFee: 300000, gstAmount: 0, firstHirePlan: 'guarantee' } },
        // A second hire: the usual fee.
        { type: 'placement_fee', amount: 300000, placement: { placementFee: 300000, gstAmount: 0, firstHirePlan: null } },
      ],
      [],
    );
    expect(totals).toMatchObject({ placementFeePaise: 49900 + 0 + 250100 + 300000, gstPaise: 0, placementCount: 2, receivedInclGstPaise: 600000 });
  });

  it('with GST on, a 15% balance or a guarantee is split into its GST and the fee; the ₹499 stays without GST', () => {
    const totals = summariseReceived(
      [
        { type: 'first_hire_fee', amount: 49900, placement: null },
        // ₹3,000 fee + ₹540 GST − ₹499 = ₹3,041.
        { type: 'guarantee_upgrade', amount: 304100, placement: { placementFee: 300000, gstAmount: 54000, firstHirePlan: 'guarantee' } },
      ],
      [],
    );
    expect(totals).toMatchObject({ placementFeePaise: 49900 + 250100, gstPaise: 54000, receivedInclGstPaise: 354000 });
  });
});

describe('CEO portal routes are for the CEO only', () => {
  it('guards the controller and every route with the CEO role and nothing else', () => {
    expect(Reflect.getMetadata(ROLES_METADATA_KEY, CeoPortalController)).toEqual(['ceo']);
    const proto = CeoPortalController.prototype as unknown as Record<string, unknown>;
    const handlers = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
    expect(handlers.length).toBeGreaterThan(20);
    for (const name of handlers) {
      expect(Reflect.getMetadata(ROLES_METADATA_KEY, proto[name] as object)).toEqual(['ceo']);
    }
  });
});
