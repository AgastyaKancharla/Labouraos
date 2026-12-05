import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConsentLinkService } from './consent-link.service';

/**
 * 5 Dec (PR 270 review): a used offer-reply link can be READ again (never answered again), so the
 * offer page keeps showing "This interview time has passed" after a late yes. Wrong purpose,
 * missing phone, unknown, revoked or expired links open nothing.
 */
describe('readUsedInterviewActionToken', () => {
  const now = new Date('2026-11-12T06:00:00Z');
  function service(row: unknown) {
    const publicLinks = {
      findByTokenAllowingUsed: jest.fn().mockImplementation(() => (row instanceof Error ? Promise.reject(row) : Promise.resolve(row))),
    };
    const s = new ConsentLinkService(
      {} as never, publicLinks as never, { now: () => now } as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    );
    return { s, publicLinks };
  }
  const usedOffer = { subjectType: 'interview', purpose: 'offer_reply', subjectId: 'iv-1', phone: '+919900000001', usedAt: now };

  it('returns the interview of a used offer-reply link', async () => {
    const { s, publicLinks } = service(usedOffer);
    await expect(s.readUsedInterviewActionToken('tok', 'candidate_reply')).resolves.toEqual({ interviewId: 'iv-1' });
    expect(publicLinks.findByTokenAllowingUsed).toHaveBeenCalledWith('tok', now);
  });

  it('refuses another purpose or a link without a phone', async () => {
    await expect(service({ ...usedOffer, purpose: 'interview_owner_result' }).s.readUsedInterviewActionToken('tok', 'candidate_reply')).rejects.toThrow('Invalid interview link token');
    await expect(service({ ...usedOffer, phone: null }).s.readUsedInterviewActionToken('tok', 'candidate_reply')).rejects.toThrow('Invalid interview link token');
    await expect(service({ ...usedOffer, subjectType: 'job_seeker' }).s.readUsedInterviewActionToken('tok', 'candidate_reply')).rejects.toThrow('Invalid interview link token');
  });

  it('refuses unknown, revoked and expired links', async () => {
    await expect(service(new NotFoundException('Public link token not found')).s.readUsedInterviewActionToken('tok', 'candidate_reply')).rejects.toThrow('Invalid consent link token');
    await expect(service(new BadRequestException('Public link has been revoked')).s.readUsedInterviewActionToken('tok', 'candidate_reply')).rejects.toThrow('revoked');
    await expect(service(new BadRequestException('Public link has expired')).s.readUsedInterviewActionToken('tok', 'candidate_reply')).rejects.toThrow('Consent link has expired');
  });
});
