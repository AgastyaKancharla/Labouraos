import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentClock } from '../consent/consent-clock';
import { MessagingService } from '../message/messaging.service';
import { MatchingService } from './matching.service';
import { publicLink } from '../../common/public-link';

type CurrentMatch = {
  jobSeekerId: string;
  score: number;
  matchReasons: string[];
  card: {
    firstName: string;
    photoUrl: string | null;
    photoUrlExpiresInSeconds: number | null;
    age: number;
    trade: string;
    yearsExperience: number;
    languages: string[];
    distanceKm: number;
    expectedSalary: { minPaise: number; maxPaise: number };
    matchReasons: string[];
  };
};

/** 3 Dec 2026 (item 29): how long the candidates link keeps working. */
export const SHARE_LINK_REOPEN_MS = 48 * 60 * 60 * 1000;
export const SHARE_LINK_UNOPENED_MS = 7 * 24 * 60 * 60 * 1000;
export const SHARE_LINK_INVALID = 'This candidates link is not valid. Ask your Laboura agent to send it again.';
export const SHARE_LINK_EXPIRED = 'This candidates link has expired. Ask your Laboura agent to send the candidates again.';

@Injectable()
export class CandidateIntroductionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matchingService: MatchingService,
    private readonly messagingService: MessagingService,
    private readonly clock: ConsentClock,
  ) {}

  async shareByLink(vacancyId: string, jobSeekerIds: string[], staffId: string, channel: 'sms' | 'whatsapp' = 'whatsapp') {
    if (channel !== 'sms' && channel !== 'whatsapp') throw new BadRequestException('channel must be sms or whatsapp');
    const { vacancy, matches } = await this.currentlyEligible(vacancyId, jobSeekerIds);
    const ranked = this.rankMatches(matches);
    const selected = jobSeekerIds.map((jobSeekerId) => {
      const found = ranked.get(jobSeekerId);
      if (!found) throw new BadRequestException(`Candidate ${jobSeekerId} does not pass current matching rules`);
      return { jobSeekerId, ...found };
    });
    const token = randomBytes(32).toString('hex');
    const link = publicLink(`/candidate-introductions/${token}`);
    await this.prisma.candidateIntroductionLink.create({
      data: {
        tokenHash: this.hashToken(token),
        businessId: vacancy.businessId,
        vacancyId: vacancy.id,
        jobSeekerIds,
      },
    });
    // 'whatsapp': WhatsApp first, SMS as backup; 'sms': the agent picked "Send by SMS" (rev 211).
    const message = await this.messagingService.sendOn(channel, {
      template: 'candidates_shared',
      subjectType: 'business',
      subjectId: vacancy.businessId,
      relatedType: 'vacancy',
      relatedId: vacancy.id,
      variables: { link },
    });
    if (message.status === 'failed') {
      await this.prisma.candidateIntroductionLink.delete({ where: { tokenHash: this.hashToken(token) } });
      throw new ServiceUnavailableException('The candidate link could not be sent');
    }
    const shownAt = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.candidateIntroduction.createMany({
        data: selected.map(({ jobSeekerId, match, rank }) => ({
          businessId: vacancy.businessId,
          vacancyId: vacancy.id,
          jobSeekerId,
          shownByStaffId: staffId,
          shownAt,
          rank,
          score: match.score,
          matchReasons: match.matchReasons as unknown as Prisma.InputJsonValue,
          channel: 'share_link',
          messageLogId: message.id,
        })),
      });
    });
    return { count: selected.length, channel: 'share_link' as const, messageLogId: message.id, sentBy: message.channel };
  }

  async redeemShareLink(token: string) {
    if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException(SHARE_LINK_INVALID);
    const tokenHash = this.hashToken(token);
    const link = await this.prisma.candidateIntroductionLink.findUnique({ where: { tokenHash } });
    if (!link) throw new UnauthorizedException(SHARE_LINK_INVALID);
    // 3 Dec 2026 (deep check item 29): the owner often opens the link, closes
    // WhatsApp and comes back to compare or to show his partner. The first open
    // starts a 48-hour window in which the link keeps working; a link never
    // opened works for 7 days. consumedAt now means "first opened at".
    const now = this.clock.now();
    if (link.consumedAt) {
      if (now.getTime() - link.consumedAt.getTime() > SHARE_LINK_REOPEN_MS) throw new UnauthorizedException(SHARE_LINK_EXPIRED);
    } else {
      if (link.createdAt && now.getTime() - link.createdAt.getTime() > SHARE_LINK_UNOPENED_MS) throw new UnauthorizedException(SHARE_LINK_EXPIRED);
      await this.prisma.candidateIntroductionLink.updateMany({
        where: { id: link.id, consumedAt: null },
        data: { consumedAt: now },
      });
    }

    const { matches } = await this.currentlyEligible(link.vacancyId, link.jobSeekerIds);
    const byId = new Map(matches.map((match) => [match.jobSeekerId, match]));
    const cards = link.jobSeekerIds.flatMap((jobSeekerId) => {
      const match = byId.get(jobSeekerId);
      return match ? [match.card] : [];
    });
    return { cards };
  }

  async showInPerson(vacancyId: string, jobSeekerIds: string[], staffId: string) {
    const { vacancy, matches } = await this.currentlyEligible(vacancyId, jobSeekerIds);
    const ranked = this.rankMatches(matches);
    const shownAt = this.clock.now();
    const rows = jobSeekerIds.map((jobSeekerId) => {
      const found = ranked.get(jobSeekerId);
      if (!found) throw new BadRequestException(`Candidate ${jobSeekerId} does not pass current matching rules`);
      return {
        businessId: vacancy.businessId,
        vacancyId: vacancy.id,
        jobSeekerId,
        shownByStaffId: staffId,
        shownAt,
        rank: found.rank,
        score: found.match.score,
        matchReasons: found.match.matchReasons as unknown as Prisma.InputJsonValue,
        channel: 'in_person',
        messageLogId: null,
      };
    });

    await this.prisma.candidateIntroduction.createMany({ data: rows });
    return { count: rows.length, channel: 'in_person' as const };
  }

  async firstIntroduction(businessId: string, jobSeekerId: string): Promise<Date | null> {
    const row = await this.prisma.candidateIntroduction.findFirst({
      where: { businessId, jobSeekerId },
      orderBy: [{ shownAt: 'asc' }, { id: 'asc' }],
      select: { shownAt: true },
    });
    return row?.shownAt ?? null;
  }

  async listForBusiness(businessId: string) {
    const business = await this.prisma.business.findFirst({
      where: businessId.startsWith('BZ-') ? { code: businessId } : { id: businessId },
      select: { id: true, code: true },
    });
    if (!business) throw new NotFoundException(`Business '${businessId}' not found`);
    const rows = await this.prisma.candidateIntroduction.findMany({
      where: { businessId: business.id },
      orderBy: [{ shownAt: 'desc' }, { id: 'desc' }],
      select: {
        vacancyId: true,
        shownAt: true,
        rank: true,
        channel: true,
        jobSeeker: { select: { name: true, trades: { select: { trade: true, isPrimary: true } } } },
        vacancy: { select: { code: true } },
        shownBy: { select: { name: true } },
      },
    });
    return {
      businessId: business.id,
      businessCode: business.code,
      introductions: rows.map((row) => ({
        vacancyId: row.vacancyId,
        vacancyCode: row.vacancy.code,
        candidateFirstName: row.jobSeeker.name.trim().split(/\s+/)[0] ?? '',
        trade: row.jobSeeker.trades.find((candidateTrade) => candidateTrade.isPrimary)?.trade ?? row.jobSeeker.trades[0]?.trade ?? null,
        shownAt: row.shownAt,
        shownByName: row.shownBy.name,
        channel: row.channel,
        rank: row.rank,
      })),
    };
  }

  private async currentlyEligible(vacancyId: string, jobSeekerIds: string[]) {
    if (!Array.isArray(jobSeekerIds) || jobSeekerIds.length === 0 || jobSeekerIds.some((id) => typeof id !== 'string' || !id.trim())) {
      throw new BadRequestException('jobSeekerIds must be a non-empty array of ids');
    }
    if (new Set(jobSeekerIds).size !== jobSeekerIds.length) {
      throw new BadRequestException('jobSeekerIds must not contain duplicates');
    }

    const vacancy = await this.prisma.vacancy.findFirst({
      where: vacancyId.startsWith('VC-') ? { code: vacancyId } : { id: vacancyId },
      select: { id: true, businessId: true },
    });
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyId}' not found`);

    const firstPage = await this.matchingService.match(vacancy.id, { page: 1 });
    const matches: CurrentMatch[] = [...firstPage.matches];
    const pageCount = Math.ceil(firstPage.total / firstPage.pageSize);
    for (let page = 2; page <= pageCount; page += 1) {
      const result = await this.matchingService.match(vacancy.id, { page });
      matches.push(...result.matches);
    }
    return { vacancy, matches };
  }

  private rankMatches(matches: CurrentMatch[]) {
    return new Map(matches.map((match, index) => [match.jobSeekerId, { match, rank: index + 1 }]));
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
}
