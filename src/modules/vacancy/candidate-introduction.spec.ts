import { withSendingRules } from '../../test-support/messaging-double';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentClock } from '../consent/consent-clock';
import { MatchingService } from './matching.service';
import { CandidateIntroductionService, INTRODUCTION_DEDUPE_WINDOW_MINUTES } from './candidate-introduction.service';

describe('CandidateIntroductionService', () => {
  const shownAt = new Date('2026-11-06T03:00:00.000Z');
  let prisma: {
    vacancy: { findFirst: jest.Mock };
    business: { findFirst: jest.Mock };
    candidateIntroduction: { createMany: jest.Mock; findFirst: jest.Mock; findMany: jest.Mock };
    candidateIntroductionLink: { create: jest.Mock; delete: jest.Mock; findUnique: jest.Mock; updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let matching: { match: jest.Mock };
  let messaging: { send: jest.Mock };
  let service: CandidateIntroductionService;

  beforeEach(() => {
    process.env.PUBLIC_APP_URL = 'https://app.laboura.in';
    prisma = {
      vacancy: { findFirst: jest.fn().mockResolvedValue({ id: 'vacancy-1', businessId: 'business-1' }) },
      business: { findFirst: jest.fn().mockResolvedValue({ id: 'business-1', code: 'BZ-00001' }) },
      candidateIntroduction: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      candidateIntroductionLink: { create: jest.fn(), delete: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
      $transaction: jest.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
    };
    matching = { match: jest.fn() };
    messaging = withSendingRules({ send: jest.fn().mockResolvedValue({ id: 'message-1', status: 'sent' }) });
    service = new CandidateIntroductionService(
      prisma as unknown as PrismaService,
      matching as unknown as MatchingService,
      messaging as never,
      { now: () => shownAt } as ConsentClock,
    );
  });

  it('shares selected candidates with one message and logs every introduction', async () => {
    matching.match.mockResolvedValue({
      page: 1,
      pageSize: 3,
      total: 3,
      matches: [
        { jobSeekerId: 'seeker-1', score: 91, matchReasons: ['Electrician, 4 yrs'] },
        { jobSeekerId: 'seeker-2', score: 73, matchReasons: ['Electrician, 2 yrs'] },
        { jobSeekerId: 'seeker-3', score: 64, matchReasons: ['Electrician, 1 yrs'] },
      ],
    });

    await expect(service.shareByLink('vacancy-1', ['seeker-1', 'seeker-2', 'seeker-3'], 'staff-1', 'whatsapp'))
      .resolves.toEqual({ count: 3, channel: 'share_link', messageLogId: 'message-1', sentBy: 'whatsapp' });
    expect(messaging.send).toHaveBeenCalledWith(expect.objectContaining({
      channel: 'whatsapp', template: 'candidates_shared', subjectType: 'business', subjectId: 'business-1',
      variables: { link: expect.stringMatching(/^https:\/\/app\.laboura\.in\/candidate-introductions\/[a-f0-9]{64}$/) },
    }));
    const sentLink = messaging.send.mock.calls[0][0].variables.link as string;
    expect(sentLink).toMatch(/^https:\/\//);
    expect(prisma.candidateIntroduction.createMany).toHaveBeenCalledWith({ data: expect.arrayContaining([
      expect.objectContaining({ jobSeekerId: 'seeker-1', channel: 'share_link', messageLogId: 'message-1', rank: 1 }),
      expect.objectContaining({ jobSeekerId: 'seeker-2', channel: 'share_link', messageLogId: 'message-1', rank: 2 }),
      expect.objectContaining({ jobSeekerId: 'seeker-3', channel: 'share_link', messageLogId: 'message-1', rank: 3 }),
    ]) });
    expect(messaging.send).toHaveBeenCalledTimes(1);
  });

  it('does not record introductions when delivery fails', async () => {
    matching.match.mockResolvedValue({ page: 1, pageSize: 1, total: 1, matches: [
      { jobSeekerId: 'seeker-1', score: 80, matchReasons: ['Salary fits'] },
    ] });
    messaging.send.mockResolvedValue({ id: 'message-failed', status: 'failed' });

    await expect(service.shareByLink('vacancy-1', ['seeker-1'], 'staff-1')).rejects.toThrow('could not be sent');
    expect(prisma.candidateIntroductionLink.delete).toHaveBeenCalledWith({
      where: { tokenHash: expect.any(String) },
    });
    expect(prisma.candidateIntroduction.createMany).not.toHaveBeenCalled();
  });

  it('opens a share link and returns only current candidate cards; the first open starts the 48 hours', async () => {
    prisma.candidateIntroductionLink.findUnique.mockResolvedValue({
      id: 'link-1', vacancyId: 'vacancy-1', jobSeekerIds: ['seeker-1'], consumedAt: null,
    });
    prisma.candidateIntroductionLink.updateMany.mockResolvedValue({ count: 1 });
    matching.match.mockResolvedValue({ page: 1, pageSize: 3, total: 1, matches: [
      { jobSeekerId: 'seeker-1', card: { firstName: 'Asha', age: 25 }, score: 80, matchReasons: [] },
    ] });

    await expect(service.redeemShareLink('a'.repeat(64))).resolves.toEqual({
      cards: [{ firstName: 'Asha', age: 25 }],
    });
    expect(prisma.candidateIntroductionLink.updateMany).toHaveBeenCalledWith({
      where: { id: 'link-1', consumedAt: null }, data: { consumedAt: shownAt },
    });
  });

  it('item 29 (3 Dec 2026): opens again within 48 hours of the first open, and runs out after', async () => {
    matching.match.mockResolvedValue({ page: 1, pageSize: 3, total: 1, matches: [
      { jobSeekerId: 'seeker-1', card: { firstName: 'Asha', age: 25 }, score: 80, matchReasons: [] },
    ] });
    const hour = 60 * 60 * 1000;
    prisma.candidateIntroductionLink.findUnique.mockResolvedValue({ id: 'link-1', vacancyId: 'vacancy-1', jobSeekerIds: ['seeker-1'], consumedAt: new Date(shownAt.getTime() - 47 * hour) });
    await expect(service.redeemShareLink('a'.repeat(64))).resolves.toEqual({ cards: [{ firstName: 'Asha', age: 25 }] });
    expect(prisma.candidateIntroductionLink.updateMany).not.toHaveBeenCalled();
    prisma.candidateIntroductionLink.findUnique.mockResolvedValue({ id: 'link-1', vacancyId: 'vacancy-1', jobSeekerIds: ['seeker-1'], consumedAt: new Date(shownAt.getTime() - 49 * hour) });
    await expect(service.redeemShareLink('a'.repeat(64))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('records one immutable in-person introduction per currently eligible candidate', async () => {
    matching.match
      .mockResolvedValueOnce({
        page: 1,
        pageSize: 2,
        total: 3,
        matches: [
          { jobSeekerId: 'seeker-1', score: 91, matchReasons: ['Electrician, 4 yrs'] },
          { jobSeekerId: 'seeker-2', score: 73, matchReasons: ['Electrician, 2 yrs'] },
        ],
      })
      .mockResolvedValueOnce({
        page: 2,
        pageSize: 2,
        total: 3,
        matches: [{ jobSeekerId: 'seeker-3', score: 64, matchReasons: ['Electrician, 1 yrs'] }],
      });

    await expect(service.showInPerson('vacancy-1', ['seeker-3', 'seeker-1'], 'staff-1')).resolves.toEqual({
      count: 2,
      channel: 'in_person',
    });
    expect(prisma.candidateIntroduction.createMany).toHaveBeenCalledWith({
      data: [
        {
          businessId: 'business-1', vacancyId: 'vacancy-1', jobSeekerId: 'seeker-3',
          shownByStaffId: 'staff-1', shownAt, rank: 3, score: 64,
          matchReasons: ['Electrician, 1 yrs'], channel: 'in_person', messageLogId: null,
        },
        {
          businessId: 'business-1', vacancyId: 'vacancy-1', jobSeekerId: 'seeker-1',
          shownByStaffId: 'staff-1', shownAt, rank: 1, score: 91,
          matchReasons: ['Electrician, 4 yrs'], channel: 'in_person', messageLogId: null,
        },
      ],
    });
    expect(matching.match).toHaveBeenNthCalledWith(1, 'vacancy-1', { page: 1 });
    expect(matching.match).toHaveBeenNthCalledWith(2, 'vacancy-1', { page: 2 });
  });

  it('BUG-CEO-02: does not log a second in-person introduction for a candidate already shown moments ago', async () => {
    matching.match.mockResolvedValue({ page: 1, pageSize: 3, total: 1, matches: [
      { jobSeekerId: 'seeker-1', score: 91, matchReasons: ['Electrician, 4 yrs'] },
    ] });
    prisma.candidateIntroduction.findMany.mockResolvedValue([{ jobSeekerId: 'seeker-1' }]);

    await expect(service.showInPerson('vacancy-1', ['seeker-1'], 'staff-1')).resolves.toEqual({
      count: 1, channel: 'in_person',
    });
    expect(prisma.candidateIntroduction.createMany).not.toHaveBeenCalled();
    expect(prisma.candidateIntroduction.findMany).toHaveBeenCalledWith({
      where: {
        vacancyId: 'vacancy-1',
        channel: 'in_person',
        jobSeekerId: { in: ['seeker-1'] },
        shownAt: { gte: new Date(shownAt.getTime() - INTRODUCTION_DEDUPE_WINDOW_MINUTES * 60_000) },
      },
      select: { jobSeekerId: true },
    });
  });

  it('BUG-CEO-02: in a mixed batch, only logs the candidates not already shown recently', async () => {
    matching.match.mockResolvedValue({ page: 1, pageSize: 3, total: 2, matches: [
      { jobSeekerId: 'seeker-1', score: 91, matchReasons: ['Electrician, 4 yrs'] },
      { jobSeekerId: 'seeker-2', score: 80, matchReasons: ['Electrician, 2 yrs'] },
    ] });
    prisma.candidateIntroduction.findMany.mockResolvedValue([{ jobSeekerId: 'seeker-1' }]);

    await expect(service.showInPerson('vacancy-1', ['seeker-1', 'seeker-2'], 'staff-1')).resolves.toEqual({
      count: 2, channel: 'in_person',
    });
    expect(prisma.candidateIntroduction.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ jobSeekerId: 'seeker-2', channel: 'in_person' })],
    });
  });

  it('BUG-CEO-02 regression: a remount or retry of the same "show in person" tap only logs the introduction once', async () => {
    matching.match.mockResolvedValue({ page: 1, pageSize: 1, total: 1, matches: [
      { jobSeekerId: 'seeker-1', score: 80, matchReasons: ['Salary fits'] },
    ] });
    // A fake table: createMany really adds rows, findMany really reads them back, so the second
    // call sees what the first one wrote — exactly what re-running the flow twice does for real.
    const logged: { jobSeekerId: string }[] = [];
    prisma.candidateIntroduction.findMany.mockImplementation(async () => [...logged]);
    prisma.candidateIntroduction.createMany.mockImplementation(async ({ data }: { data: { jobSeekerId: string }[] }) => {
      logged.push(...data.map((row) => ({ jobSeekerId: row.jobSeekerId })));
      return { count: data.length };
    });

    await service.showInPerson('vacancy-1', ['seeker-1'], 'staff-1');
    await service.showInPerson('vacancy-1', ['seeker-1'], 'staff-1'); // the app remounted / the request was retried

    expect(prisma.candidateIntroduction.createMany).toHaveBeenCalledTimes(1);
    expect(logged).toEqual([{ jobSeekerId: 'seeker-1' }]);
  });

  it('BUG-CEO-02: a retried share still sends the link but does not log the introduction twice', async () => {
    matching.match.mockResolvedValue({ page: 1, pageSize: 1, total: 1, matches: [
      { jobSeekerId: 'seeker-1', score: 80, matchReasons: ['Salary fits'] },
    ] });
    prisma.candidateIntroduction.findMany.mockResolvedValue([{ jobSeekerId: 'seeker-1' }]);

    await expect(service.shareByLink('vacancy-1', ['seeker-1'], 'staff-1')).resolves.toEqual({
      count: 1, channel: 'share_link', messageLogId: 'message-1', sentBy: 'whatsapp',
    });
    expect(prisma.candidateIntroduction.createMany).not.toHaveBeenCalled();
    // the link itself is still (re)issued; only the audit-log row is deduped
    expect(prisma.candidateIntroductionLink.create).toHaveBeenCalled();
  });

  it('refuses a candidate who no longer passes the current matching rules', async () => {
    matching.match.mockResolvedValue({ page: 1, pageSize: 3, total: 0, matches: [] });
    await expect(service.showInPerson('vacancy-1', ['no-longer-eligible'], 'staff-1'))
      .rejects.toThrow('does not pass current matching rules');
    expect(prisma.candidateIntroduction.createMany).not.toHaveBeenCalled();
  });

  it('rejects duplicate or empty candidate selections', async () => {
    await expect(service.showInPerson('vacancy-1', [], 'staff-1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.showInPerson('vacancy-1', ['seeker-1', 'seeker-1'], 'staff-1')).rejects.toThrow('must not contain duplicates');
    expect(matching.match).not.toHaveBeenCalled();
  });

  it('returns the earliest showing time for a business and job seeker', async () => {
    prisma.candidateIntroduction.findFirst.mockResolvedValue({ shownAt });
    await expect(service.firstIntroduction('business-1', 'seeker-1')).resolves.toEqual(shownAt);
    expect(prisma.candidateIntroduction.findFirst).toHaveBeenCalledWith({
      where: { businessId: 'business-1', jobSeekerId: 'seeker-1' },
      orderBy: [{ shownAt: 'asc' }, { id: 'asc' }],
      select: { shownAt: true },
    });
  });

  it('lists introductions with only the business history fields and no candidate contact or location data', async () => {
    prisma.candidateIntroduction.findMany.mockResolvedValue([{
      vacancyId: 'vacancy-1', shownAt, rank: 2, channel: 'in_person',
      jobSeeker: { name: 'Asha Kumar', trades: [{ trade: 'Electrician', isPrimary: true }] },
      vacancy: { code: 'VC-00001' }, shownBy: { name: 'Field Agent One' },
    }]);

    const result = await service.listForBusiness('BZ-00001');
    expect(result).toEqual({
      businessId: 'business-1', businessCode: 'BZ-00001',
      introductions: [{
        vacancyId: 'vacancy-1', vacancyCode: 'VC-00001', candidateFirstName: 'Asha', trade: 'Electrician',
        shownAt, shownByName: 'Field Agent One', channel: 'in_person', rank: 2,
      }],
    });
    expect(JSON.stringify(result)).not.toMatch(/phone|address|latitude|longitude|dateOfBirth|\bdob\b/i);
    expect(prisma.candidateIntroduction.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { businessId: 'business-1' },
      select: expect.objectContaining({ jobSeeker: expect.objectContaining({ select: { name: true, trades: { select: { trade: true, isPrimary: true } } } }) }),
    }));
  });
});
