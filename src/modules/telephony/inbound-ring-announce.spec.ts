import { InboundCallRouter } from './inbound-call-router.service';

/**
 * 26 Dec 2026: a TeleCMI live "ringing" event shows the caller on the call bar. The number is looked up with the same
 * identify as before and goes out on the live channel only; nothing is saved.
 */
describe('InboundCallRouter.announceRinging', () => {
  function build(opts: { seeker?: object | null; open?: Record<string, number> } = {}) {
    const open = opts.open ?? { 'a-1': 1, 'a-2': 0, 'a-3': 2 };
    const prisma = {
      jobSeeker: { findFirst: jest.fn().mockResolvedValue(opts.seeker ?? null) },
      business: { findFirst: jest.fn().mockResolvedValue(null) },
      referral: { findFirst: jest.fn().mockResolvedValue(null) },
      staff: { findMany: jest.fn().mockResolvedValue(Object.keys(open).map((id) => ({ id }))) },
      callbackTask: { create: jest.fn(), updateMany: jest.fn() },
      callRecord: { create: jest.fn() },
    };
    const live = { publish: jest.fn().mockReturnValue(true), openScreens: jest.fn((id: string) => open[id] ?? 0) };
    const router = new InboundCallRouter(prisma as never, {} as never, live as never);
    return { router, prisma, live };
  }

  it('an unsaved number: every call agent with a screen open gets the whole number, no name', async () => {
    const { router, live } = build();
    expect(await router.announceRinging('9200000000', null)).toBe(2);
    const sent = live.publish.mock.calls.map((c: unknown[]) => c[0]);
    expect(sent).toEqual(['a-1', 'a-3']);
    expect(live.publish).toHaveBeenCalledWith('a-1', 'incoming_call', {
      callbackTaskId: null,
      ringing: true,
      known: false,
      subjectType: null,
      subjectId: null,
      code: null,
      name: null,
      maskedPhone: '92000 00000',
    });
  });

  it('the agent TeleCMI names gets it, and only he', async () => {
    const { router, live } = build();
    expect(await router.announceRinging('+919200000000', 'a-2')).toBe(1);
    expect(live.publish).toHaveBeenCalledTimes(1);
    expect(live.publish.mock.calls[0][0]).toBe('a-2');
  });

  it('a saved person is named; a banned one is shown to nobody; nothing is saved', async () => {
    const seeker = { id: 'js-1', code: 'JS-00001', name: 'Asha', status: 'active', registeredByStaffId: null, assignedStaffId: null };
    const known = build({ seeker });
    await known.router.announceRinging('9200000000', 'a-1');
    expect(known.live.publish.mock.calls[0][2]).toMatchObject({ known: true, code: 'JS-00001', name: 'Asha', subjectType: 'job_seeker' });
    const banned = build({ seeker: { ...seeker, status: 'banned' } });
    expect(await banned.router.announceRinging('9200000000', null)).toBe(0);
    expect(banned.live.publish).not.toHaveBeenCalled();
    expect(known.prisma.callbackTask.create).not.toHaveBeenCalled();
    expect(known.prisma.callbackTask.updateMany).not.toHaveBeenCalled();
    expect(known.prisma.callRecord.create).not.toHaveBeenCalled();
  });
});
