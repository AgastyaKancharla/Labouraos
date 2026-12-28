import { ConflictException } from '@nestjs/common';
import { checkEraseBlockers, disputeAndMoneyBlockers, eraseBlockedError, jobSeekerMoneyFlags } from './erase-blockers';
import { chatPhoneForms } from './contact-traces';

/**
 * The one check of what stops a profile being deleted (26 Dec 2026): every reason comes back, in plain words,
 * for the direct erase, the CEO's approval of an "Ask to delete" and the app's delete-my-account desk.
 */
describe('checkEraseBlockers', () => {
  const NOW = new Date('2026-12-26T06:00:00.000Z');
  const DAY = 24 * 60 * 60 * 1000;

  function db(opts: {
    seeker?: Record<string, unknown> | null;
    placements?: number;
    interviews?: number;
    vacancies?: number;
    claim?: boolean;
    droppedOut?: boolean;
    flag?: boolean;
    payments?: Array<{ type: string }>;
    refundPayment?: { status: string } | null;
    hit?: boolean;
    consents?: Array<Record<string, unknown>>;
  } = {}) {
    return {
      jobSeeker: { findUnique: jest.fn().mockResolvedValue(opts.seeker ?? null) },
      jobSeekerHit: { findFirst: jest.fn().mockResolvedValue(opts.hit ? { id: 'h1' } : null) },
      consent: { findMany: jest.fn().mockResolvedValue(opts.consents ?? []) },
      placement: {
        count: jest.fn().mockResolvedValue(opts.placements ?? 0),
        findFirst: jest.fn().mockResolvedValue(opts.droppedOut ? { id: 'pl' } : null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      interview: { count: jest.fn().mockResolvedValue(opts.interviews ?? 0) },
      vacancy: { count: jest.fn().mockResolvedValue(opts.vacancies ?? 0) },
      replacementClaim: { findFirst: jest.fn().mockResolvedValue(opts.claim ? { id: 'c1' } : null) },
      reviewFlag: { findFirst: jest.fn().mockResolvedValue(opts.flag ? { id: 'f1' } : null) },
      payment: {
        findMany: jest.fn().mockResolvedValue(opts.payments ?? []),
        findFirst: jest.fn().mockResolvedValue(opts.refundPayment ?? null),
      },
    } as never;
  }
  const codes = (r: { reasons: Array<{ code: string }> }) => r.reasons.map((x) => x.code);
  const free = { flags: { guaranteeRunning: false, refundOwed: false }, now: NOW };

  it('a profile with nothing in the way is not blocked', async () => {
    expect(await checkEraseBlockers(db(), null, 'job_seeker', 'js-1', free)).toEqual({ blocked: false, reasons: [] });
    expect(await checkEraseBlockers(db(), null, 'business', 'bz-1', free)).toEqual({ blocked: false, reasons: [] });
  });

  it('returns EVERY reason, each in plain words', async () => {
    const result = await checkEraseBlockers(
      db({ placements: 1, interviews: 2, vacancies: 3, claim: true, flag: true, payments: [{ type: 'activation' }, { type: 'refund' }] }),
      null, 'business', 'bz-1', free,
    );
    expect(codes(result)).toEqual(['live_placement', 'open_interview', 'open_vacancy', 'open_claim', 'bypass_flag', 'money_pending', 'refund_pending']);
    expect(result.blocked).toBe(true);
    for (const r of result.reasons) {
      expect(r.text.length).toBeGreaterThan(20);
      expect(r.text).not.toMatch(/anonymis|null|undefined|_/i);
    }
  });

  it('money pending and a refund being paid are two reasons; a dropped-out placement counts as an open claim', async () => {
    expect(codes(await checkEraseBlockers(db({ payments: [{ type: 'placement_fee' }] }), null, 'business', 'b', free))).toEqual(['money_pending']);
    expect(codes(await checkEraseBlockers(db({ payments: [{ type: 'refund' }] }), null, 'job_seeker', 'j', free))).toEqual(['refund_pending']);
    expect(codes(await checkEraseBlockers(db({ droppedOut: true }), null, 'job_seeker', 'j', free))).toEqual(['open_claim']);
  });

  it('only a business has the open-vacancy check, and only a job seeker the refund and guarantee checks', async () => {
    const prisma = db({ vacancies: 5 });
    expect(codes(await checkEraseBlockers(prisma, null, 'job_seeker', 'j', free))).toEqual([]);
    expect((prisma as unknown as { vacancy: { count: jest.Mock } }).vacancy.count).not.toHaveBeenCalled();
    const running = { flags: { guaranteeRunning: true, refundOwed: true }, now: NOW };
    expect(codes(await checkEraseBlockers(db(), null, 'business', 'b', running))).toEqual([]);
  });

  describe('the refund guarantee (default: BLOCKED)', () => {
    it('a running guarantee blocks, with the plain reason', async () => {
      const r = await checkEraseBlockers(db(), null, 'job_seeker', 'j', { flags: { guaranteeRunning: true, refundOwed: false }, now: NOW });
      expect(codes(r)).toEqual(['guarantee_running']);
      expect(r.reasons[0].text).toMatch(/refund guarantee is still running/);
    });
    it('the app request can accept losing the refund; a staff delete never can', async () => {
      const flags = { guaranteeRunning: true, refundOwed: false };
      expect(codes(await checkEraseBlockers(db(), null, 'job_seeker', 'j', { flags, guaranteeAcknowledged: true, now: NOW }))).toEqual([]);
      const notYet = await checkEraseBlockers(db(), null, 'job_seeker', 'j', { flags, guaranteeAcknowledged: false, now: NOW });
      expect(notYet.reasons[0].text).toMatch(/has not confirmed/);
      expect(codes(await checkEraseBlockers(db(), null, 'job_seeker', 'j', { flags, now: NOW }))).toEqual(['guarantee_running']);
    });
    it('an owed refund blocks even when the person accepted losing it', async () => {
      const r = await checkEraseBlockers(db(), null, 'job_seeker', 'j', { flags: { guaranteeRunning: false, refundOwed: true }, guaranteeAcknowledged: true, now: NOW });
      expect(codes(r)).toEqual(['refund_owed']);
    });
    it('flags that could not be worked out block too', async () => {
      const r = await checkEraseBlockers(db(), null, 'job_seeker', 'j', { flags: null, now: NOW });
      expect(r.reasons[0].text).toMatch(/could not check if a refund is owed/);
    });
  });

  describe('the money facts of one record', () => {
    const seeker = (extra: Record<string, unknown> = {}) => ({ status: 'active', paymentReceivedAt: new Date(NOW.getTime() - 5 * DAY), guaranteeStartsAt: new Date(NOW.getTime() - 5 * DAY), ...extra });
    const flags = (opts: Parameters<typeof db>[0]) => jobSeekerMoneyFlags(db(opts), null, 'j', NOW);

    it('unpaid: nothing running, nothing owed', async () => {
      expect(await flags({ seeker: { status: 'active', paymentReceivedAt: null, guaranteeStartsAt: null } })).toEqual({ guaranteeRunning: false, refundOwed: false });
    });
    it('paid and inside the 30 days: running', async () => {
      expect(await flags({ seeker: seeker() })).toEqual({ guaranteeRunning: true, refundOwed: false });
    });
    it('paid, waiting for the ID check: the ₹499 can still come back, so running', async () => {
      expect(await flags({ seeker: seeker({ status: 'paid_waiting_id', guaranteeStartsAt: null }) })).toEqual({ guaranteeRunning: true, refundOwed: false });
    });
    it('days ran out with no offer and no refund yet: owed, not running', async () => {
      const old = new Date(NOW.getTime() - 40 * DAY);
      expect(await flags({ seeker: seeker({ paymentReceivedAt: old, guaranteeStartsAt: old }) })).toEqual({ guaranteeRunning: false, refundOwed: true });
    });
    it('days ran out but a refund-ending hit or a withdrawn consent ended it: not owed', async () => {
      const old = new Date(NOW.getTime() - 40 * DAY);
      const s = seeker({ paymentReceivedAt: old, guaranteeStartsAt: old });
      expect((await flags({ seeker: s, hit: true })).refundOwed).toBe(false);
      const withdrawn = [{ subjectId: 'j', purpose: 'job_matching', granted: false, grantedAt: new Date(NOW.getTime() - 50 * DAY), withdrawnAt: new Date(NOW.getTime() - 20 * DAY) }];
      expect((await flags({ seeker: s, consents: withdrawn })).refundOwed).toBe(false);
    });
    it('a refund already paid is not owed; one with Finance still is', async () => {
      const old = new Date(NOW.getTime() - 40 * DAY);
      const s = seeker({ paymentReceivedAt: old, guaranteeStartsAt: old });
      expect((await flags({ seeker: s, refundPayment: { status: 'completed' } })).refundOwed).toBe(false);
      expect((await flags({ seeker: s, refundPayment: { status: 'approved' } })).refundOwed).toBe(true);
    });
    it('placed or closed: the guarantee is over', async () => {
      expect(await flags({ seeker: seeker({ status: 'placed' }) })).toEqual({ guaranteeRunning: false, refundOwed: false });
    });
  });

  it('a referral partner has only the flag and the money checks', async () => {
    const prisma = db({ flag: true, payments: [{ type: 'referral_payout' }] });
    const reasons = await disputeAndMoneyBlockers(prisma, 'referral', 'rf-1');
    expect(reasons.map((r) => r.code)).toEqual(['bypass_flag', 'money_pending']);
    expect((prisma as unknown as { replacementClaim: { findFirst: jest.Mock } }).replacementClaim.findFirst).not.toHaveBeenCalled();
  });

  it('the old anonymise messages are kept for the service\'s own safety net', async () => {
    const [claim] = await disputeAndMoneyBlockers(db({ claim: true }), 'job_seeker', 'j');
    expect(claim.legacy).toBe('Cannot anonymise: subject has an open replacement claim');
    const [flag] = await disputeAndMoneyBlockers(db({ flag: true }), 'business', 'b');
    expect(flag.legacy).toBe('Cannot anonymise: subject has an open bypass_suspected flag');
    const [money] = await disputeAndMoneyBlockers(db({ payments: [{ type: 'activation' }] }), 'business', 'b');
    expect(money.legacy).toBe('Cannot anonymise: subject has unpaid money pending or approved');
  });

  it('the 409 error carries every reason for the screen and none of the old wording', () => {
    const error = eraseBlockedError([{ code: 'open_vacancy', text: 'The business has an open vacancy. Close it first.', legacy: 'x' }]);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toEqual({
      message: 'This profile cannot be deleted now. The business has an open vacancy. Close it first.',
      code: 'ERASE_BLOCKED',
      reasons: [{ code: 'open_vacancy', text: 'The business has an open vacancy. Close it first.' }],
    });
  });
});

describe('chatPhoneForms', () => {
  it('writes a number every way a chat row could hold it, and skips what is not a mobile', () => {
    expect(chatPhoneForms(['+919876543210', '09876543210', null, undefined, '12345', 'anon:x']).sort()).toEqual(['+919876543210', '9876543210']);
  });
});
