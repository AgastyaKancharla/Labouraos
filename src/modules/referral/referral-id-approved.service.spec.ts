import { ReferralIdApprovedFollowUp } from './referral-id-approved.service';

/** Item 25 (3 Dec 2026): a partner is told when the Team Lead approves their ID. */
describe('ReferralIdApprovedFollowUp', () => {
  const event = { subjectType: 'referral' as const, subjectId: 'ref-1', actor: { id: 'tl-1', role: 'team_lead' }, now: new Date('2026-12-03T06:00:00Z') };
  function make(referral: { id: string; pausedAt: Date | null } | null, payoutCount: number, sentBy: 'whatsapp' | 'sms' | null = 'whatsapp') {
    const prisma = { referral: { findUnique: jest.fn().mockResolvedValue(referral) }, payoutAccount: { count: jest.fn().mockResolvedValue(payoutCount) } };
    const consentLinks = { createReferralTermsLink: jest.fn().mockResolvedValue({ success: true, token: 't', expiresAt: new Date(), sentBy }) };
    const hooks = { onApproved: jest.fn() };
    const service = new ReferralIdApprovedFollowUp(prisma as never, consentLinks as never, hooks as never);
    return { service, consentLinks, hooks };
  }

  it('registers for referral approvals', () => {
    const { service, hooks } = make({ id: 'ref-1', pausedAt: null }, 0);
    service.onModuleInit();
    expect(hooks.onApproved).toHaveBeenCalledWith('referral', expect.any(Function));
  });

  it('sends the finish-your-registration link when payout details are still missing', async () => {
    const { service, consentLinks } = make({ id: 'ref-1', pausedAt: null }, 0);
    await expect(service.afterApproved(event)).resolves.toEqual({ status: 'sent', reason: null });
    expect(consentLinks.createReferralTermsLink).toHaveBeenCalledWith('ref-1', 'tl-1');
  });

  it('sends nothing when payout details are saved or the partner is paused', async () => {
    const saved = make({ id: 'ref-1', pausedAt: null }, 1);
    await expect(saved.service.afterApproved(event)).resolves.toEqual({ status: 'none', reason: null });
    expect(saved.consentLinks.createReferralTermsLink).not.toHaveBeenCalled();
    const paused = make({ id: 'ref-1', pausedAt: new Date() }, 0);
    await expect(paused.service.afterApproved(event)).resolves.toEqual({ status: 'skipped', reason: 'paused' });
  });
});
