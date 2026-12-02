import { WhatsAppHealthService } from './whatsapp-health.service';

/** 3 Dec 2026 (deep check item 34): the CEO hears when WhatsApp itself breaks. */
describe('WhatsAppHealthService.sweep', () => {
  const now = new Date('2026-12-03T06:00:00Z');
  const make = (failed: Array<{ template: string; errorCode: string | null }>, openFlag: unknown = null, sent = 0) => {
    const prisma = {
      messageLog: { findMany: jest.fn().mockResolvedValue(failed), count: jest.fn().mockResolvedValue(sent) },
      reviewFlag: { findFirst: jest.fn().mockResolvedValue(openFlag) },
    };
    const flags = { raise: jest.fn().mockResolvedValue({ id: 'f1' }) };
    return { service: new WhatsAppHealthService(prisma as never, flags as never, {} as never), flags };
  };

  it('a payment problem at Meta raises one flag for the CEO with what to do', async () => {
    const { service, flags } = make([{ template: 'payment_receipt', errorCode: '131042' }, { template: 'consent_link', errorCode: '131042' }]);
    expect(await service.sweep(now)).toBe(1);
    expect(flags.raise).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'whatsapp_problem', subjectId: '131042',
      details: expect.objectContaining({ title: expect.stringMatching(/payment problem/), failuresInLast15Minutes: 2 }),
    }));
  });

  it('a paused template is flagged per template', async () => {
    const { service, flags } = make([{ template: 'hit_recorded', errorCode: '132015' }]);
    await service.sweep(now);
    expect(flags.raise).toHaveBeenCalledWith(expect.objectContaining({ subjectId: '132015:hit_recorded' }));
  });

  it('not again while the flag is open; one person not on WhatsApp is never a system problem', async () => {
    expect(await make([{ template: 'x', errorCode: '131042' }], { id: 'open' }).service.sweep(now)).toBe(0);
    expect(await make([{ template: 'x', errorCode: '131026' }]).service.sweep(now)).toBe(0);
  });

  it('many failures with no Meta code and nothing sent: Meta not reachable', async () => {
    const failed = Array.from({ length: 5 }, () => ({ template: 'consent_link', errorCode: null }));
    const { service, flags } = make(failed);
    await service.sweep(now);
    expect(flags.raise).toHaveBeenCalledWith(expect.objectContaining({ subjectId: 'unreachable' }));
    expect(await make(failed, null, 3).service.sweep(now)).toBe(0);
  });
});
