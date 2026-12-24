import { HttpException } from '@nestjs/common';
import { InterviewService, RESULT_LINK_RESENT_ACTION } from './interview.service';

jest.mock('../../common/rbac/manager-scope', () => ({
  managerRecordWheres: jest.fn().mockResolvedValue({ interview: { proposedByStaffId: { in: ['agent-booked'] } } }),
}));

/**
 * 4 Dec 2026: "Resend the result link to the owner" (InterviewService.resendOwnerResultLink):
 * who may press it, when (slot over, request sent, no result, window open), at most once in 30
 * minutes per interview, audited, a fresh owner_result link with the automatic request's expiry.
 */
describe('Resend the result link to the owner', () => {
  const now = new Date('2026-12-04T14:00:00.000Z');
  const slotEndsAt = new Date('2026-12-04T12:00:00.000Z');
  let interview: Record<string, unknown>;
  let prisma: {
    interview: { findUnique: jest.Mock; count: jest.Mock };
    staff: { findMany: jest.Mock };
    businessBranch: { findUnique: jest.Mock };
    $transaction: jest.Mock;
    tx: unknown;
  };
  let audit: { log: jest.Mock; prepare: jest.Mock };
  let links: { createInterviewActionToken: jest.Mock };
  let messaging: { sendPreferWhatsApp: jest.Mock; messagingBlocked: jest.Mock };
  let recentResend: { createdAt: Date } | null;
  let service: InterviewService;
  const previousPublicAppUrl = process.env.PUBLIC_APP_URL;

  afterAll(() => {
    if (previousPublicAppUrl === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousPublicAppUrl;
  });

  beforeEach(() => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.example';
    recentResend = null;
    interview = {
      id: 'iv-1', code: 'IV-00001', status: 'confirmed', result: null, resultRecordedAt: null,
      resultRequestSentAt: slotEndsAt, slotStartsAt: new Date('2026-12-04T11:00:00.000Z'), slotEndsAt,
      proposedByStaffId: 'agent-booked', businessId: 'bz-1',
      business: { id: 'bz-1', city: 'Bengaluru', phone: '+910000000001', accountAgentId: 'agent-account', leadCreatedByStaffId: null },
      jobSeeker: { id: 'js-1', phone: '+910000000002' },
      vacancy: { id: 'vc-1', branchId: null },
    };
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      auditLog: { findFirst: jest.fn(async () => recentResend) },
    };
    prisma = {
      interview: { findUnique: jest.fn(async () => interview), count: jest.fn().mockResolvedValue(0) },
      staff: { findMany: jest.fn().mockResolvedValue([{ id: 'agent-booked' }]) },
      businessBranch: { findUnique: jest.fn() },
      $transaction: jest.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
      tx,
    };
    audit = { log: jest.fn().mockResolvedValue(undefined), prepare: jest.fn().mockResolvedValue({ code: 'AU-1', device: {} }) };
    links = { createInterviewActionToken: jest.fn().mockResolvedValue('fresh-token') };
    messaging = { sendPreferWhatsApp: jest.fn().mockResolvedValue({ status: 'sent', channel: 'whatsapp', id: 'm1' }), messagingBlocked: jest.fn().mockResolvedValue(false) };
    service = new InterviewService(
      prisma as never,
      {} as never,
      audit as never,
      { current: jest.fn().mockResolvedValue({ interviewResultCloseHours: 24 }) } as never,
      { now: () => now } as never,
      links as never,
      messaging as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
      undefined, undefined, {} as never,
    );
  });

  const errorOf = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return e as HttpException;
    }
    throw new Error('expected an error');
  };

  it('sends a fresh owner_result link with the automatic expiry and the same template, audited', async () => {
    const answer = await service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' });
    const expiry = new Date(slotEndsAt.getTime() + 24 * 3600 * 1000);
    expect(links.createInterviewActionToken).toHaveBeenCalledWith('iv-1', 'owner_result', '+910000000001', expiry);
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({
      template: 'interview_result_request', subjectType: 'business', subjectId: 'bz-1', relatedType: 'interview', relatedId: 'iv-1',
      variables: expect.objectContaining({ link: expect.stringContaining('fresh-token') }),
    }));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: RESULT_LINK_RESENT_ACTION, entityCode: 'IV-00001', actorId: 'ceo-1' }), prisma.tx, expect.anything());
    expect(answer).toEqual(expect.objectContaining({ interviewId: 'iv-1', sent: true, linkExpiresAt: expiry.toISOString() }));
  });

  it('at most once in 30 minutes per interview (429 with the next time)', async () => {
    recentResend = { createdAt: new Date(now.getTime() - 10 * 60 * 1000) };
    const error = await errorOf(service.resendOwnerResultLink('iv-1', { id: 'ca-1', role: 'call_agent' }));
    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toEqual(expect.objectContaining({ code: 'RESEND_TOO_SOON', nextAllowedAt: expect.any(String) }));
    expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('the cooldown is counted from the service clock', async () => {
    await service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' });
    const where = (prisma.tx as { auditLog: { findFirst: jest.Mock } }).auditLog.findFirst.mock.calls[0][0].where;
    expect(where.createdAt).toEqual({ gt: new Date(now.getTime() - 30 * 60 * 1000) });
  });

  it('a do-not-call / wrong-number block on the owner is refused, never reported as sent', async () => {
    messaging.messagingBlocked.mockResolvedValueOnce(true);
    const before = await errorOf(service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' }));
    expect(before.getStatus()).toBe(409);
    expect(before.getResponse()).toEqual(expect.objectContaining({ code: 'OWNER_MESSAGES_BLOCKED' }));
    expect(audit.log).not.toHaveBeenCalled();
    messaging.sendPreferWhatsApp.mockResolvedValueOnce({ status: 'blocked', channel: null, id: 'm2' });
    const during = await errorOf(service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' }));
    expect(during.getResponse()).toEqual(expect.objectContaining({ code: 'OWNER_MESSAGES_BLOCKED' }));
  });

  it('only while the result is awaited: no request yet, a result recorded, or the window closed are refused', async () => {
    interview.resultRequestSentAt = null;
    expect((await errorOf(service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' }))).getStatus()).toBe(409);
    interview.resultRequestSentAt = slotEndsAt;
    interview.resultRecordedAt = now;
    interview.result = 'not_selected';
    expect((await errorOf(service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' }))).getStatus()).toBe(409);
    interview.resultRecordedAt = null;
    interview.result = null;
    interview.status = 'no_result';
    expect((await errorOf(service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' }))).getStatus()).toBe(409);
    interview.status = 'confirmed';
    interview.slotEndsAt = new Date(now.getTime() - 25 * 3600 * 1000);
    expect((await errorOf(service.resendOwnerResultLink('iv-1', { id: 'ceo-1', role: 'ceo' }))).getStatus()).toBe(409);
    expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
  });

  it('field agents: the account agent or the one who booked it', async () => {
    await expect(service.resendOwnerResultLink('iv-1', { id: 'agent-account', role: 'field_agent' })).resolves.toBeTruthy();
    recentResend = null;
    await expect(service.resendOwnerResultLink('iv-1', { id: 'agent-booked', role: 'field_agent' })).resolves.toBeTruthy();
    // resend result link: another agent's business is refused (403)
    const error = await errorOf(service.resendOwnerResultLink('iv-1', { id: 'someone-else', role: 'field_agent' }));
    expect(error.getStatus()).toBe(403);
    // copy result link: another agent's business is refused (403), nothing is sent
    const copyError = await errorOf(service.copyOwnerResultLink('iv-1', { id: 'someone-else', role: 'field_agent' }));
    expect(copyError.getStatus()).toBe(403);
  });

  it("a Team Lead only for his own team's interview; a Manager only inside his tree; Finance never", async () => {
    await expect(service.resendOwnerResultLink('iv-1', { id: 'tl-1', role: 'team_lead' })).resolves.toBeTruthy();
    prisma.staff.findMany.mockResolvedValue([]);
    expect((await errorOf(service.resendOwnerResultLink('iv-1', { id: 'tl-2', role: 'team_lead' }))).getStatus()).toBe(403);
    expect((await errorOf(service.resendOwnerResultLink('iv-1', { id: 'fn-1', role: 'finance' }))).getStatus()).toBe(403);
    prisma.interview.count.mockResolvedValueOnce(0);
    expect((await errorOf(service.resendOwnerResultLink('iv-1', { id: 'mg-1', role: 'manager' }))).getStatus()).toBe(404);
    prisma.interview.count.mockResolvedValueOnce(1);
    await expect(service.resendOwnerResultLink('iv-1', { id: 'mg-1', role: 'manager' })).resolves.toBeTruthy();
  });
});
