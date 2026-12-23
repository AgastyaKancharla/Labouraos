import { CeoPortalController } from './ceo-portal.controller';
import { fieldVacanciesThisWeekWhere } from './ceo-common';
import { introductionOutcome } from './ceo-businesses.service';
import { soonestFirstPages, NO_CLOCK_STATUSES } from './job-seeker-clock';
import { CeoAdminService, policyChanges } from './ceo-admin.service';
import { siteEnvironment } from '../../common/observability/system-status.controller';
import { staleSmsBackupReason } from '../message/sms-backup-relevance';
import { LoginCodeService } from '../login-code/login-code.service';

/** Fixes from the CEO browser test of 5 Dec 2026 (docs/testing/ceo-browser-fixes-5dec.md). */
describe('CEO browser test fixes (5 Dec)', () => {
  it('NB-04: the Job Seekers list passes ?dateField=paid to the service, and nothing else', () => {
    const list = jest.fn().mockResolvedValue({});
    const seekers = { list } as never;
    const controller = new CeoPortalController(
      undefined as never, seekers, undefined as never, undefined as never, undefined as never, undefined as never, undefined as never,
      undefined as never, undefined as never, undefined as never, undefined as never, undefined as never, undefined as never, undefined as never,
    );
    void controller.jobSeekers({ dateField: 'paid', fromDate: '2026-11-30T18:30:00.000Z', toDate: '2026-12-05T18:29:59.999Z' });
    expect(list.mock.calls[0][0]).toMatchObject({ dateField: 'paid' });
    void controller.jobSeekers({ dateField: 'createdAt; drop' });
    expect(list.mock.calls[1][0].dateField).toBeUndefined();
    void controller.jobSeekers({});
    expect(list.mock.calls[2][0].dateField).toBeUndefined();
  });

  it('NB-24: "vacancies this week" is one definition — field agents, last 7 days', () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    expect(fieldVacanciesThisWeekWhere(now)).toEqual({
      createdAt: { gte: new Date('2026-11-28T00:00:00.000Z'), lte: now },
      capturedBy: { role: 'field_agent' },
    });
  });

  it('NB-27: System health says the test site, not "Production"', () => {
    expect(siteEnvironment({ LABOURA_SETUP: 'test', NODE_ENV: 'production' })).toBe('test');
    expect(siteEnvironment({ LABOURA_SETUP: 'live', NODE_ENV: 'production' })).toBe('live');
    expect(siteEnvironment({ NODE_ENV: 'production' })).toBe('production');
    expect(siteEnvironment({})).toBe('development');
  });

  it('NB-28: the nightly jobs read their own newest run, not the last 200 rows of every job', async () => {
    const jobRun = { findMany: jest.fn().mockResolvedValue([{ jobName: 'retention-cleanup', startedAt: new Date('2026-12-04T20:30:00.000Z'), finishedAt: new Date('2026-12-04T20:31:00.000Z'), outcome: 'succeeded' }]) };
    const prisma = {
      messageLog: { groupBy: jest.fn().mockResolvedValue([]) },
      otpSession: { count: jest.fn().mockResolvedValue(0) },
      jobRun,
      auditLog: { findMany: jest.fn().mockResolvedValue([{ entityCode: 'retention-cleanup', createdAt: new Date('2026-11-17T07:35:00.000Z') }]) },
    };
    const service = new CeoAdminService(prisma as never, {} as never);
    const out = await service.system(new Date('2026-12-05T00:00:00.000Z'));
    const args = jobRun.findMany.mock.calls[0][0];
    expect(args.take).toBeUndefined();
    expect(args.distinct).toEqual(['jobName']);
    expect(args.where.jobName.in).toEqual(expect.arrayContaining(['retention-cleanup', 'daily-follow-up', 'daily-no-pickup-evaluation']));
    // Every-minute jobs are not asked for.
    expect(args.where.jobName.in).not.toContain('send-due-customer-pushes');
    const keeping = out.jobs.find((j) => j.key === 'retentionCleanup');
    expect(keeping).toMatchObject({ lastRunAt: '2026-12-04T20:31:00.000Z', result: 'succeeded' });
  });

  it('NB-05: the Introductions register follows the interview: declined, no reply, cancelled', () => {
    const iv = (status: string, result: string | null = null) => ({ bypassSuspected: false, placed: false, interview: { status, result } });
    expect(introductionOutcome(iv('declined'))).toBe('declined');
    expect(introductionOutcome(iv('offer_rejected'))).toBe('declined');
    expect(introductionOutcome(iv('no_reply'))).toBe('no_reply');
    expect(introductionOutcome(iv('cancelled'))).toBe('cancelled');
    expect(introductionOutcome(iv('completed', 'not_selected'))).toBe('not_selected');
    expect(introductionOutcome(iv('completed', 'candidate_no_show'))).toBe('no_show');
    expect(introductionOutcome(iv('completed'))).toBe('waiting_for_result');
    // Result saved as selected but no placement row (Codex review on #277): still "Selected".
    expect(introductionOutcome(iv('completed', 'selected'))).toBe('selected');
    expect(introductionOutcome(iv('offered'))).toBe('interview_booked');
    expect(introductionOutcome(iv('confirmed'))).toBe('interview_booked');
    expect(introductionOutcome({ bypassSuspected: false, placed: true, interview: { status: 'completed', result: 'selected' } })).toBe('selected');
    expect(introductionOutcome({ bypassSuspected: true, placed: false, interview: null })).toBe('bypass_suspected');
    expect(introductionOutcome({ bypassSuspected: false, placed: false, interview: null })).toBe('shown');
  });

  it('NB-06: "Soonest first" pages the people with a running clock first, then the rest', () => {
    expect(NO_CLOCK_STATUSES).toEqual(expect.arrayContaining(['placed', 'refunded', 'deactivated', 'closed', 'banned']));
    // 7 with a clock, page size 5.
    expect(soonestFirstPages(7, 0, 5)).toEqual({ counting: { skip: 0, take: 5 }, rest: { skip: 0, take: 0 } });
    expect(soonestFirstPages(7, 5, 5)).toEqual({ counting: { skip: 5, take: 2 }, rest: { skip: 0, take: 3 } });
    expect(soonestFirstPages(7, 10, 5)).toEqual({ counting: { skip: 7, take: 0 }, rest: { skip: 3, take: 5 } });
    expect(soonestFirstPages(0, 0, 25)).toEqual({ counting: { skip: 0, take: 0 }, rest: { skip: 0, take: 25 } });
  });

  it('NB-18: Pricing "Recent changes" never lists the included setByStaff relation', () => {
    const base = { id: 'a', effectiveFrom: new Date('2026-12-01'), createdAt: new Date('2026-12-01'), setByStaffId: null, setByStaff: null, gstPercent: 18 };
    const next = { ...base, id: 'b', setByStaffId: 's1', setByStaff: { id: 's1', name: 'CEO' }, gstPercent: 0 };
    expect(policyChanges(base as never, next as never)).toEqual([{ field: 'gstPercent', before: 18, after: 0 }]);
  });

  describe('NB-31: an SMS backup is dropped when the step is already done', () => {
    const sentAt = new Date('2026-12-03T16:00:00.000Z'); // 21:30 IST
    const paidAfter = new Date('2026-12-03T18:35:00.000Z'); // 00:05 IST
    it('a registration or payment link after he paid', () => {
      expect(staleSmsBackupReason({ template: 'consent_link', whatsappSentAt: sentAt, jobSeeker: { paymentReceivedAt: paidAfter, guaranteeStartsAt: null }, sameSmsSentSince: false })).toBe('paid_since');
      expect(staleSmsBackupReason({ template: 'payment_request', whatsappSentAt: sentAt, jobSeeker: { paymentReceivedAt: paidAfter, guaranteeStartsAt: null }, payment: { status: 'succeeded' }, sameSmsSentSince: false })).toBe('payment_no_longer_waiting');
      expect(staleSmsBackupReason({ template: 'details_saved_pay_next', whatsappSentAt: sentAt, jobSeeker: { paymentReceivedAt: null, guaranteeStartsAt: paidAfter }, sameSmsSentSince: false })).toBe('registration_finished');
    });
    it('the ID-step messages once his 30 days started', () => {
      expect(staleSmsBackupReason({ template: 'id_check_failed_refund', whatsappSentAt: sentAt, jobSeeker: { paymentReceivedAt: sentAt, guaranteeStartsAt: paidAfter }, sameSmsSentSince: false })).toBe('id_step_done');
      expect(staleSmsBackupReason({ template: 'id_check_reminder', whatsappSentAt: sentAt, jobSeeker: { paymentReceivedAt: sentAt, guaranteeStartsAt: paidAfter }, sameSmsSentSince: false })).toBe('id_step_done');
    });
    it('the same message already went by SMS', () => {
      expect(staleSmsBackupReason({ template: 'payment_receipt', whatsappSentAt: sentAt, sameSmsSentSince: true })).toBe('already_sent_by_sms');
    });
    it('still sends when nothing changed', () => {
      expect(staleSmsBackupReason({ template: 'payment_request', whatsappSentAt: sentAt, payment: { status: 'pending' }, jobSeeker: { paymentReceivedAt: null, guaranteeStartsAt: null }, sameSmsSentSince: false })).toBeNull();
      // "Ask for another ID" re-sends the registration link after payment: it still goes.
      expect(staleSmsBackupReason({ template: 'consent_link', whatsappSentAt: paidAfter, jobSeeker: { paymentReceivedAt: sentAt, guaranteeStartsAt: null }, sameSmsSentSince: false })).toBeNull();
      expect(staleSmsBackupReason({ template: 'payment_receipt', whatsappSentAt: sentAt, jobSeeker: { paymentReceivedAt: paidAfter, guaranteeStartsAt: paidAfter }, sameSmsSentSince: false })).toBeNull();
      expect(staleSmsBackupReason({ template: 'interview_booked', whatsappSentAt: sentAt, sameSmsSentSince: false })).toBeNull();
    });
  });

  it('NB-01: listing waiting login codes (the sidebar badge polls it) writes no audit row', async () => {
    const audit = { log: jest.fn() };
    const prisma = {
      loginCodeRequest: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findMany: jest.fn().mockResolvedValue([]) },
    };
    const before = process.env.LOGIN_CODE_SECRET;
    process.env.LOGIN_CODE_SECRET = before || 'test_only_login_code_secret_for_this_unit_spec';
    try {
      const service = new LoginCodeService(prisma as never, audit as never, {} as never, { now: () => new Date('2026-12-05T00:00:00.000Z') } as never);
      await expect(service.listPending({ id: 'ceo-1', role: 'ceo' } as never)).resolves.toEqual([]);
      expect(audit.log).not.toHaveBeenCalled();
    } finally {
      if (before === undefined) delete process.env.LOGIN_CODE_SECRET;
      else process.env.LOGIN_CODE_SECRET = before;
    }
  });
});
