import { BadRequestException, Injectable, NotFoundException, Optional, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentClock } from '../consent/consent-clock';
import { MessagingService } from '../message/messaging.service';
import { MatchingService } from './matching.service';
import { publicLink } from '../../common/public-link';
import { PayGateService } from '../pay-gates/pay-gate.service';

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
    distanceKm: number | null;
    expectedSalary: { minPaise: number; maxPaise: number };
    matchReasons: string[];
  };
};

/**
 * Item 29 (3 Dec 2026, decided by Agastya): the candidates link opens again for 48 hours after it
 * was first opened (it used to work once, so an owner who looked again, or a link preview that
 * fetched it first, saw "already used"). After that, the agent sends a new one.
 */
export const SHARE_LINK_REOPEN_HOURS = 48;

/**
 * BUG-CEO-02 (QA, 14 Dec 2026): Laboura Field's Matches screen re-ran `showInPerson` for the same
 * page every time it remounted (its "already recorded" guard was only an in-memory ref, lost on
 * remount), so a field agent flipping between a candidate card and the shop's Matches list logged
 * the same (business, candidate) pair again seconds later — "Lakshmi Devi" x3 for one business on
 * the CEO's Introductions register, each inheriting the business's real placement as "Selected".
 * AGENTS.md §2.7: a repeat of the same write must be a no-op. This window absorbs a retry, a
 * double tap or a remount without weakening `specs/data-design.md` §7 ("Unique: none — every
 * showing is logged"): a genuinely new showing — a later visit, hours or days on — still gets its
 * own row, and the no-bypass clock (first `shownAt`) is unaffected either way.
 */
export const INTRODUCTION_DEDUPE_WINDOW_MINUTES = 30;

@Injectable()
export class CandidateIntroductionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matchingService: MatchingService,
    private readonly messagingService: MessagingService,
    private readonly clock: ConsentClock,
    // 22 Dec 2026: switch pay_before_interview. Absent in older specs: then nothing is gated.
    @Optional() private readonly payGates?: PayGateService,
  ) {}

  async shareByLink(vacancyId: string, jobSeekerIds: string[], staffId: string, channel: 'sms' | 'whatsapp' = 'whatsapp') {
    if (channel !== 'sms' && channel !== 'whatsapp') throw new BadRequestException('channel must be sms or whatsapp');
    const { vacancy, matches } = await this.currentlyEligible(vacancyId, jobSeekerIds);
    // Only people who paid at least the Rs 99 are sent to a business (switch pay_before_interview; off: nothing here).
    await this.payGates?.assertBookable(jobSeekerIds);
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
    const alreadyLogged = await this.recentlyShown(vacancy.id, 'share_link', jobSeekerIds, shownAt);
    const toLog = selected.filter(({ jobSeekerId }) => !alreadyLogged.has(jobSeekerId));
    if (toLog.length) {
      await this.prisma.$transaction(async (tx) => {
        await tx.candidateIntroduction.createMany({
          data: toLog.map(({ jobSeekerId, match, rank }) => ({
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
    }
    return { count: selected.length, channel: 'share_link' as const, messageLogId: message.id, sentBy: message.channel };
  }

  async redeemShareLink(token: string) {
    if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException('Share link is invalid or already used');
    const tokenHash = this.hashToken(token);
    const link = await this.prisma.candidateIntroductionLink.findUnique({ where: { tokenHash } });
    if (!link) throw new UnauthorizedException('Share link is invalid or already used');
    const now = this.clock.now();
    // The first open starts the 48 hours (consumedAt is the first open); later opens inside them still work.
    if (!link.consumedAt) {
      await this.prisma.candidateIntroductionLink.updateMany({ where: { id: link.id, consumedAt: null }, data: { consumedAt: now } });
    } else if (now.getTime() - link.consumedAt.getTime() > SHARE_LINK_REOPEN_HOURS * 60 * 60 * 1000) {
      throw new UnauthorizedException('This link has run out. Ask your Laboura agent to send the profiles again.');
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
    await this.payGates?.assertBookable(jobSeekerIds);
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

    const alreadyLogged = await this.recentlyShown(vacancy.id, 'in_person', jobSeekerIds, shownAt);
    const toInsert = rows.filter((row) => !alreadyLogged.has(row.jobSeekerId));
    if (toInsert.length) await this.prisma.candidateIntroduction.createMany({ data: toInsert });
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

  /** BUG-CEO-02: which of these candidates already have a same-channel row for this vacancy inside the dedupe window. */
  private async recentlyShown(vacancyId: string, channel: string, jobSeekerIds: string[], at: Date): Promise<Set<string>> {
    const since = new Date(at.getTime() - INTRODUCTION_DEDUPE_WINDOW_MINUTES * 60_000);
    const rows = await this.prisma.candidateIntroduction.findMany({
      where: { vacancyId, channel, jobSeekerId: { in: jobSeekerIds }, shownAt: { gte: since } },
      select: { jobSeekerId: true },
    });
    return new Set(rows.map((row) => row.jobSeekerId));
  }

  private rankMatches(matches: CurrentMatch[]) {
    return new Map(matches.map((match, index) => [match.jobSeekerId, { match, rank: index + 1 }]));
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
}
