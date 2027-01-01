import { WhatsAppEventsService } from './whatsapp-events.service';

/** 1 Jan 2027: with automatic messages off, the "registration stopped" sweep made a new link for everybody, again and again. */
describe('no link is made for a reminder that will not go', () => {
  it('automatic messages off: nobody is looked at and no link is made', async () => {
    const empty = jest.fn().mockResolvedValue([]);
    const prisma = { payoutAccount: { findMany: empty }, agreement: { findMany: empty }, business: { findMany: empty }, referralLead: { findMany: empty }, publicLink: { findMany: jest.fn().mockResolvedValue([{ subjectId: 'js-1', createdAt: new Date('2027-01-01T01:00:00Z') }]) } };
    const messaging = { automaticStopped: jest.fn().mockResolvedValue(true), sendPreferWhatsApp: jest.fn() };
    const consentLinks = { createLink: jest.fn() };
    const service = new WhatsAppEventsService(prisma as never, messaging as never, consentLinks as never, { now: () => new Date() } as never);
    await expect((service as unknown as { nudges(now: Date): Promise<unknown> }).nudges(new Date('2027-01-01T08:00:00Z'))).resolves.toEqual({ stopped: 0, payment: 0 });
    expect(messaging.automaticStopped).toHaveBeenCalledWith({ template: 'registration_stopped' });
    expect(prisma.publicLink.findMany).not.toHaveBeenCalled();
    expect(consentLinks.createLink).not.toHaveBeenCalled();
    expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
  });
});
