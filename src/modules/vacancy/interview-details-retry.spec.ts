import { CONFIRMATION_DETAILS_MAX_TRIES, InterviewService } from './interview.service';

/**
 * 5 Dec 2026 (Codex on #281): he said yes and the interview is confirmed, but the business details
 * failed to go out. The interview reply sweep sends them again — only the side not reached yet, while
 * the interview is still ahead, and not for ever.
 */
describe('Unsent interview details after a yes', () => {
  const now = new Date('2026-12-05T06:00:00.000Z');
  const interview = {
    id: 'iv-1', businessId: 'bz-1', jobSeekerId: 'js-1', status: 'confirmed', businessDetailsSentAt: null,
    slotStartsAt: new Date('2026-12-06T05:00:00.000Z'), slotEndsAt: new Date('2026-12-06T06:00:00.000Z'),
    business: { name: 'Test Tiffins', address: '1st Main', locality: 'JP Nagar', additionalContactName: null, ownerName: 'Owner' },
    jobSeeker: { name: 'Ravi Kumar', photoStoragePath: null },
    vacancy: { branchId: null, locality: 'JP Nagar' },
  };

  function setup(opts: { reached?: string[]; failures?: number; sendStatus?: string } = {}) {
    const prisma = {
      interview: { findMany: jest.fn().mockResolvedValue([interview]), update: jest.fn().mockResolvedValue({}) },
      messageLog: {
        findMany: jest.fn().mockResolvedValue((opts.reached ?? []).map((template) => ({ template }))),
        count: jest.fn().mockResolvedValue(opts.failures ?? 0),
      },
      businessBranch: { findUnique: jest.fn() },
    };
    const messaging = { sendPreferWhatsApp: jest.fn().mockResolvedValue({ status: opts.sendStatus ?? 'sent' }) };
    const service = new InterviewService(
      prisma as never, {} as never, {} as never, {} as never, { now: () => now } as never, {} as never, messaging as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, undefined, undefined, {} as never,
    );
    return { service, prisma, messaging };
  }

  it('looks only at confirmed interviews still ahead whose details never went out', async () => {
    const { service, prisma } = setup();
    await service.processUnsentConfirmationDetails(now);
    expect(prisma.interview.findMany.mock.calls[0][0].where).toEqual({
      status: 'confirmed', businessDetailsSentAt: null, candidateRespondedAt: { not: null }, needsNewTimeAt: null, slotEndsAt: { gt: now },
    });
  });

  it('sends only the message not reached yet, then marks the details sent', async () => {
    const { service, prisma, messaging } = setup({ reached: ['interview_candidate_for_owner'] });
    await expect(service.processUnsentConfirmationDetails(now)).resolves.toEqual({ sent: 1, failed: 0, gaveUp: 0 });
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledTimes(1);
    expect(messaging.sendPreferWhatsApp.mock.calls[0][0].template).toBe('interview_booked');
    expect(prisma.interview.update).toHaveBeenCalledWith({ where: { id: 'iv-1' }, data: { businessDetailsSentAt: now } });
  });

  it('a send that fails again leaves it for the next sweep; after the tries are used up it stops', async () => {
    const failing = setup({ sendStatus: 'failed' });
    await expect(failing.service.processUnsentConfirmationDetails(now)).resolves.toEqual({ sent: 0, failed: 1, gaveUp: 0 });
    expect(failing.prisma.interview.update).not.toHaveBeenCalled();
    const spent = setup({ failures: CONFIRMATION_DETAILS_MAX_TRIES * 2 });
    await expect(spent.service.processUnsentConfirmationDetails(now)).resolves.toEqual({ sent: 0, failed: 0, gaveUp: 1 });
    expect(spent.messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
  });
});
