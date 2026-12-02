import { BadRequestException } from '@nestjs/common';
import { CandidatePhotoController, endOfInterviewDayIst } from './candidate-photo.controller';

/** 3 Dec 2026 (deep check item 30). */
describe('CandidatePhotoController', () => {
  const res = () => ({ setHeader: jest.fn(), redirect: jest.fn(), status: jest.fn() });
  const make = (link: unknown, interview: unknown) => {
    const prisma = { interview: { findUnique: jest.fn().mockResolvedValue(interview) } };
    const links = { findByToken: typeof link === 'function' ? link : jest.fn().mockResolvedValue(link) };
    const storage = { signedUrl: jest.fn().mockResolvedValue('https://storage/signed') };
    return { controller: new CandidatePhotoController(prisma as never, links as never, storage as never), storage };
  };
  const link = { purpose: 'candidate_photo', subjectType: 'interview', subjectId: 'iv1' };

  it('a booked interview sends the owner to a fresh 5-minute photo link', async () => {
    const { controller, storage } = make(link, { status: 'confirmed', jobSeeker: { photoStoragePath: 'p/1.jpg' } });
    const r = res();
    await controller.open('tok', 'text/html', r as never);
    expect(storage.signedUrl).toHaveBeenCalledWith('p/1.jpg', 300);
    expect(r.redirect).toHaveBeenCalledWith(302, 'https://storage/signed');
    expect(r.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });

  it('a cancelled interview no longer shows the photo', async () => {
    const { controller, storage } = make(link, { status: 'cancelled', jobSeeker: { photoStoragePath: 'p/1.jpg' } });
    const r = res();
    const html = await controller.open('tok', 'text/html', r as never);
    expect(storage.signedUrl).not.toHaveBeenCalled();
    expect(html).toContain('no longer booked');
  });

  it('an expired link says so in plain words', async () => {
    const { controller } = make(jest.fn().mockRejectedValue(new BadRequestException('Public link has expired')), null);
    const html = await controller.open('tok', 'text/html', res() as never);
    expect(html).toContain('This photo link has expired');
  });

  it('the link ends at 23:59:59 India time on the interview day', () => {
    // 10:30 IST on 5 Dec = 05:00 UTC; end of day 23:59:59 IST = 18:29:59 UTC.
    expect(endOfInterviewDayIst(new Date('2026-12-05T05:00:00Z')).toISOString()).toBe('2026-12-05T18:29:59.000Z');
    // 01:00 IST on 6 Dec is 19:30 UTC on 5 Dec, still the 6th in India.
    expect(endOfInterviewDayIst(new Date('2026-12-05T19:30:00Z')).toISOString()).toBe('2026-12-06T18:29:59.000Z');
  });
});
