import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService, type ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { firstName } from '../customer-account/customer-account.service';
import { CustomerSignInService } from '../customer-account/customer-sign-in.service';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, type CandidatePhotoStorage } from '../job-seeker/photo-storage';
import { NotificationService } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { istDayOf } from '../placement/claim-dates';
import { TIME_CHANGE_TASK_KIND } from '../vacancy/interview-change';
import { InterviewChangeService } from '../vacancy/interview-change.service';
import { candidateAge, interviewResultOpensAt } from '../vacancy/interview-result-window';
import { VacancyConfirmationService } from '../vacancy/vacancy-confirmation.service';
import { VacancyService } from '../vacancy/vacancy.service';
import { customerMayAskTimeChange } from './customer-interview-change.service';
import { customerInterviewType } from './customer-interview-type';
import { CustomerWorkersService } from './customer-workers.service';

type Body = Record<string, unknown>;

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;
/** Past interviews on a vacancy page, newest first, per page (`pastBefore` pages back). */
export const PAST_INTERVIEWS_PAGE = 50;

/** What the owner may change on a vacancy in the app, and the vacancy column each one writes. */
const OWNER_EDIT_FIELDS: Record<string, string> = {
  openings: 'headcount',
  salaryMinPaise: 'salaryMinPaise',
  salaryMaxPaise: 'salaryMaxPaise',
  salaryPeriod: 'salaryPeriod',
  shiftId: 'businessShiftId',
  startDate: 'startDate',
  experienceYears: 'experienceRequiredYears',
  description: 'description',
  extras: 'extras',
};
const OWNER_EDIT_LABELS: Record<string, string> = {
  headcount: 'openings',
  salaryMinPaise: 'salary',
  salaryMaxPaise: 'salary',
  salaryPeriod: 'salary period',
  shift: 'shift',
  startDate: 'start date',
  experienceRequiredYears: 'experience',
  description: 'description',
  extras: 'what they give',
};

/** Why the owner closes a vacancy in the app, and the interview cancel reason that follows from it. */
export const OWNER_CLOSE_REASONS = ['filled_elsewhere', 'not_needed', 'other'] as const;
export type OwnerCloseReason = (typeof OWNER_CLOSE_REASONS)[number];
const CLOSE_TO_CANCEL: Record<OwnerCloseReason, 'business_filled_elsewhere' | 'vacancy_changed'> = {
  filled_elsewhere: 'business_filled_elsewhere',
  not_needed: 'vacancy_changed',
  other: 'vacancy_changed',
};

/** Interview statuses a business sees in its history (offers he declined or never answered are his business). */
const BUSINESS_VISIBLE_INTERVIEW = ['offered', 'confirmed', 'completed', 'no_show', 'no_result', 'cancelled'];
/** Placements that count as a person filled on the vacancy (fee paid, due to join or working). */
const FILLED_PLACEMENT = ['confirmed', 'active', 'completed', 'guarantee_ended'];

const INTERVIEW_SELECT = {
  id: true, status: true, slotStartsAt: true, slotEndsAt: true, result: true, resultReason: true, resultRecordedAt: true,
  needsNewTimeAt: true, candidateArrivedAt: true, cancelledAt: true, cancelReason: true, jobSeekerId: true, interviewType: true,
  vacancy: { select: { code: true, tradeSkill: true, interviewType: true } },
  jobSeeker: {
    select: {
      name: true, dateOfBirth: true, photoStoragePath: true,
      trades: { select: { trade: true, yearsExperience: true, isPrimary: true } },
      languages: { where: { speaks: true }, select: { language: true } },
    },
  },
} satisfies Prisma.InterviewSelect;
type InterviewRow = Prisma.InterviewGetPayload<{ select: typeof INTERVIEW_SELECT }>;
type CandidateSource = InterviewRow['jobSeeker'];

function istDayStart(now: Date): Date {
  return new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

function validation(message: string, extra: Record<string, unknown> = {}): CustomerApiError {
  return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, extra);
}

function vacancyNotFound(): CustomerApiError {
  return new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.VACANCY_NOT_FOUND, 'Vacancy not found');
}

/** The owner's note: short, one line, no long digit runs (phone or ID numbers). */
function cleanNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const note = value.replace(/\s+/g, ' ').trim().slice(0, 200).replace(/\d{9,}/g, '…');
  return note || null;
}

/**
 * Customer app v3, business side (owner, 6 Dec 2026; docs/customer-app-api.md §22): the Hiring tab
 * (vacancies with their counts), a vacancy page (details, the candidate pipeline, upcoming and past
 * interviews kept for good), the owner's edit / confirm / close, My staff, and the team (who else
 * uses the app for the business). Only the caller's own business (a branch profile: its branch);
 * edit, close and team are owner-only. A candidate shows by first name, age, trade, years, languages
 * and (while his interview is ahead) photo — never a surname, phone number or address.
 */
@Injectable()
export class CustomerHiringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly audit: AuditService,
    private readonly vacancies: VacancyService,
    private readonly vacancyConfirmation: VacancyConfirmationService,
    private readonly interviewChanges: InterviewChangeService,
    private readonly signIn: CustomerSignInService,
    private readonly workers: CustomerWorkersService,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly candidatePhotos?: CandidatePhotoStorage,
  ) {}

  private async business(accountId: string, profileId: string): Promise<ScopedProfile> {
    return this.scope.profile(accountId, profileId, 'business');
  }

  private vacancyWhere(profile: ScopedProfile): Prisma.VacancyWhereInput {
    return { businessId: profile.businessId!, ...(profile.branchId ? { branchId: profile.branchId } : {}) };
  }

  private async assertNotDeleting(accountId: string): Promise<void> {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true } });
    if (account.status === 'deletion_requested') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    }
  }

  private async ownVacancy(profile: ScopedProfile, vacancyId: string) {
    const vacancy = typeof vacancyId === 'string' && vacancyId.length <= 64
      ? await this.prisma.vacancy.findFirst({ where: { AND: [{ OR: [{ id: vacancyId }, { code: vacancyId }] }, this.vacancyWhere(profile)] } })
      : null;
    if (!vacancy) throw vacancyNotFound();
    return vacancy;
  }

  // ─── Hiring tab ──────────────────────────────────────────────────────

  async hiring(accountId: string, profileId: string) {
    const profile = await this.business(accountId, profileId);
    const now = this.clock.now();
    const dayStart = istDayStart(now);
    const [rows, interviewsToday, staff] = await Promise.all([
      this.prisma.vacancy.findMany({
        where: this.vacancyWhere(profile),
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true, code: true, tradeSkill: true, roleTitle: true, headcount: true, salaryMinPaise: true, salaryMaxPaise: true,
          salaryPeriod: true, status: true, startDate: true, createdAt: true,
          _count: { select: { candidateIntroductions: true } },
          interviews: { where: { status: { in: BUSINESS_VISIBLE_INTERVIEW } }, select: { id: true } },
          placements: { where: { status: { not: 'cancelled' } }, select: { status: true, joinedDate: true } },
        },
      }),
      this.prisma.interview.count({
        where: {
          businessId: profile.businessId!,
          ...(profile.branchId ? { vacancy: { branchId: profile.branchId } } : {}),
          status: 'confirmed',
          slotStartsAt: { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) },
        },
      }),
      this.workers.staff(profile),
    ]);
    return {
      vacancies: rows.map((v) => ({
        id: v.id,
        code: v.code,
        trade: v.tradeSkill,
        role: v.roleTitle,
        openings: v.headcount,
        filled: v.placements.filter((p) => FILLED_PLACEMENT.includes(p.status)).length,
        salaryMinPaise: v.salaryMinPaise,
        salaryMaxPaise: v.salaryMaxPaise,
        salaryPeriod: v.salaryPeriod ?? 'monthly',
        status: v.status,
        startDate: v.startDate ? istDayOf(v.startDate) : null,
        counts: {
          shown: v._count.candidateIntroductions,
          interviews: v.interviews.length,
          selected: v.placements.length,
          joined: v.placements.filter((p) => p.joinedDate).length,
        },
      })),
      interviewsToday,
      staffUnderGuarantee: staff.filter((s) => s.guarantee?.plan === 'guarantee' && !s.guarantee.ended && s.guarantee.day !== null && s.state === 'working').length,
    };
  }

  // ─── Vacancy page ────────────────────────────────────────────────────

  async vacancy(accountId: string, profileId: string, vacancyId: string, query: { pastBefore?: unknown } = {}) {
    const profile = await this.business(accountId, profileId);
    const own = await this.ownVacancy(profile, vacancyId);
    return this.vacancyPage(accountId, profile, own.id, query);
  }

  private async vacancyPage(accountId: string, profile: ScopedProfile, vacancyId: string, query: { pastBefore?: unknown } = {}) {
    const now = this.clock.now();
    let pastBefore: Date | null = null;
    if (query.pastBefore !== undefined && query.pastBefore !== null && query.pastBefore !== '') {
      pastBefore = typeof query.pastBefore === 'string' ? new Date(query.pastBefore) : new Date(NaN);
      if (!Number.isFinite(pastBefore.getTime())) throw validation('pastBefore must be a time', { field: 'pastBefore' });
    }
    const v = await this.prisma.vacancy.findUniqueOrThrow({
      where: { id: vacancyId },
      select: {
        id: true, code: true, tradeSkill: true, roleTitle: true, headcount: true, experienceRequiredYears: true,
        salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, shift: true, businessShiftId: true,
        shiftStartTime: true, shiftEndTime: true, startDate: true, description: true, extras: true, status: true,
        belowLegalMinimum: true, legalMinimumPaise: true,
        placements: {
          where: { status: { not: 'cancelled' } },
          select: { id: true, status: true, jobSeekerId: true, interviewId: true, joinedDate: true, joiningDate: true, agreedSalary: true, paidAt: true },
        },
      },
    });
    const isOwner = profile.role === 'owner' && !profile.branchId;
    const [introductions, upcomingRows, pastRows, contact, account] = await Promise.all([
      this.prisma.candidateIntroduction.findMany({
        where: { vacancyId },
        orderBy: { shownAt: 'desc' },
        take: 100,
        select: {
          jobSeekerId: true, shownAt: true,
          jobSeeker: {
            select: {
              name: true, dateOfBirth: true, photoStoragePath: true,
              trades: { select: { trade: true, yearsExperience: true, isPrimary: true } },
              languages: { where: { speaks: true }, select: { language: true } },
            },
          },
        },
      }),
      this.prisma.interview.findMany({
        where: {
          vacancyId,
          resultRecordedAt: null,
          OR: [{ status: 'offered', slotStartsAt: { gt: now } }, { status: 'confirmed' }],
        },
        orderBy: { slotStartsAt: 'asc' },
        take: PAST_INTERVIEWS_PAGE,
        select: INTERVIEW_SELECT,
      }),
      this.prisma.interview.findMany({
        where: {
          vacancyId,
          status: { in: BUSINESS_VISIBLE_INTERVIEW },
          OR: [{ resultRecordedAt: { not: null } }, { status: { in: ['completed', 'no_show', 'no_result', 'cancelled'] } }],
          ...(pastBefore ? { slotStartsAt: { lt: pastBefore } } : {}),
        },
        orderBy: { slotStartsAt: 'desc' },
        take: PAST_INTERVIEWS_PAGE,
        select: INTERVIEW_SELECT,
      }),
      this.vacancyConfirmation.contactFor(vacancyId).catch(() => null),
      this.prisma.customerAccount.findUnique({ where: { id: accountId }, select: { phone: true } }),
    ]);
    const askedIds = await this.askedTimeChange([...upcomingRows, ...pastRows].map((iv) => iv.id));
    const upcoming = await Promise.all(upcomingRows.map((iv) => this.interviewCard(iv, now, askedIds)));
    const past = await Promise.all(pastRows.map((iv) => this.interviewCard(iv, now, askedIds)));
    const digits = (value: string | null | undefined) => (value ?? '').replace(/\D/g, '').slice(-10);
    const isContact = Boolean(contact && account?.phone && digits(contact.phone) === digits(account.phone));

    // The pipeline: one row per person, from the shortlist, his latest interview here and his placement.
    const latestInterview = new Map<string, InterviewRow>();
    for (const iv of [...pastRows, ...upcomingRows]) {
      const seen = latestInterview.get(iv.jobSeekerId);
      if (!seen || seen.slotStartsAt.getTime() < iv.slotStartsAt.getTime()) latestInterview.set(iv.jobSeekerId, iv);
    }
    const placementOf = new Map(v.placements.map((p) => [p.jobSeekerId, p]));
    const people = new Map<string, { source: CandidateSource; shownAt: Date | null }>();
    for (const intro of introductions) {
      if (!people.has(intro.jobSeekerId)) people.set(intro.jobSeekerId, { source: intro.jobSeeker, shownAt: intro.shownAt });
    }
    for (const iv of latestInterview.values()) {
      if (!people.has(iv.jobSeekerId)) people.set(iv.jobSeekerId, { source: iv.jobSeeker, shownAt: null });
    }
    const pipeline = [];
    for (const [jobSeekerId, person] of people) {
      const iv = latestInterview.get(jobSeekerId) ?? null;
      const placement = placementOf.get(jobSeekerId) ?? null;
      pipeline.push({
        candidate: this.candidate(person.source, v.tradeSkill, now, null),
        shownAt: person.shownAt,
        stage: pipelineStage(iv, placement),
        interview: iv
          ? { id: iv.id, startsAt: iv.slotStartsAt, state: interviewState(iv, now), result: iv.resultRecordedAt ? iv.result : null, reason: iv.resultRecordedAt ? iv.resultReason : null }
          : null,
        placement: placement
          ? { joinedOn: placement.joinedDate ? istDayOf(placement.joinedDate) : null, joiningOn: placement.joiningDate ? istDayOf(placement.joiningDate) : null, salaryPaise: placement.agreedSalary || null }
          : null,
      });
    }
    pipeline.sort((a, b) => stageRank(b.stage) - stageRank(a.stage));

    return {
      id: v.id,
      code: v.code,
      trade: v.tradeSkill,
      role: v.roleTitle,
      openings: v.headcount,
      filled: v.placements.filter((p) => FILLED_PLACEMENT.includes(p.status)).length,
      experienceYears: v.experienceRequiredYears,
      salaryMinPaise: v.salaryMinPaise,
      salaryMaxPaise: v.salaryMaxPaise,
      salaryPeriod: v.salaryPeriod ?? 'monthly',
      shift: v.shift || v.businessShiftId ? { id: v.businessShiftId, name: v.shift, startTime: v.shiftStartTime, endTime: v.shiftEndTime } : null,
      startDate: v.startDate ? istDayOf(v.startDate) : null,
      description: v.description,
      extras: v.extras,
      status: v.status,
      belowLegalMinimum: v.belowLegalMinimum,
      legalMinimumPaise: v.belowLegalMinimum ? v.legalMinimumPaise : null,
      canEdit: isOwner && !['filled', 'cancelled', 'closed'].includes(v.status),
      canClose: isOwner && ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'].includes(v.status),
      /** The owner must confirm again after an edit: only the vacancy's contact person can, by a fresh code. */
      canConfirm: v.status === 'awaiting_confirmation' && isContact,
      pipeline,
      interviews: {
        upcoming,
        past,
        /** Pass as `pastBefore` for the next page of past interviews (null: no more). */
        pastNextBefore: pastRows.length === PAST_INTERVIEWS_PAGE ? pastRows[pastRows.length - 1]!.slotStartsAt : null,
      },
    };
  }

  private async askedTimeChange(interviewIds: string[]): Promise<Set<string>> {
    if (!interviewIds.length) return new Set();
    const rows = await this.prisma.followUpTask.findMany({
      where: { kind: TIME_CHANGE_TASK_KIND, relatedType: 'interview', relatedId: { in: interviewIds }, subjectType: 'business', status: 'pending' },
      select: { relatedId: true },
    });
    return new Set(rows.map((t) => t.relatedId).filter((id): id is string => Boolean(id)));
  }

  private candidate(source: CandidateSource, vacancyTrade: string, now: Date, photoUrl: string | null) {
    const primary = source.trades.find((tr) => tr.isPrimary) ?? source.trades.find((tr) => tr.trade === vacancyTrade) ?? source.trades[0];
    return {
      firstName: firstName(source.name),
      age: source.dateOfBirth ? candidateAge(source.dateOfBirth, now) : null,
      trade: primary?.trade ?? null,
      yearsExperience: primary?.yearsExperience ?? null,
      languages: source.languages.map((l) => l.language),
      photoUrl,
    };
  }

  /** The same card the business Home shows (customer-home.service.ts businessHome), plus cancelled / no-show. */
  private async interviewCard(iv: InterviewRow, now: Date, askedIds: Set<string>) {
    const opensAt = interviewResultOpensAt(iv.slotStartsAt, iv.slotEndsAt);
    const recorded = Boolean(iv.resultRecordedAt);
    const ahead = !recorded && ['offered', 'confirmed'].includes(iv.status);
    // The photo helps the owner recognise who is coming; afterwards it is not needed.
    const photoUrl = ahead && iv.jobSeeker.photoStoragePath && this.candidatePhotos
      ? await this.candidatePhotos.signedUrl(iv.jobSeeker.photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS).catch(() => null)
      : null;
    return {
      id: iv.id,
      vacancyCode: iv.vacancy.code,
      trade: iv.vacancy.tradeSkill,
      startsAt: iv.slotStartsAt,
      endsAt: iv.slotEndsAt,
      interviewType: customerInterviewType(iv.interviewType, iv.vacancy.interviewType),
      resultOpensAt: opensAt,
      state: interviewState(iv, now),
      result: recorded ? iv.result : null,
      resultReason: recorded ? iv.resultReason : null,
      cancelReason: iv.status === 'cancelled' ? iv.cancelReason : null,
      canAskTimeChange: customerMayAskTimeChange(iv, now) && !iv.needsNewTimeAt,
      timeChangeRequested: askedIds.has(iv.id),
      candidate: this.candidate(iv.jobSeeker, iv.vacancy.tradeSkill, now, photoUrl),
    };
  }

  // ─── Owner: edit, confirm, close ──────────────────────────────────────

  async editVacancy(accountId: string, profileId: string, vacancyId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const profile = await this.business(accountId, profileId);
    this.scope.assertBusinessOwner(profile);
    const own = await this.ownVacancy(profile, vacancyId);
    const dto: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(body ?? {})) {
      if (key === 'ownerToldMinimumWage') {
        if (typeof value !== 'boolean') throw validation('ownerToldMinimumWage must be true or false', { field: key });
        dto.ownerToldMinimumWage = value;
        continue;
      }
      const column = OWNER_EDIT_FIELDS[key];
      if (!column) throw validation(`${key} cannot be changed here`, { field: key });
      if (value === undefined) continue;
      dto[column] = column === 'startDate' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value;
    }
    if (typeof dto.description === 'string') dto.description = dto.description.trim().slice(0, 1000) || null;
    if (dto.experienceRequiredYears !== undefined && dto.experienceRequiredYears !== null
      && (!Number.isInteger(dto.experienceRequiredYears) || (dto.experienceRequiredYears as number) < 0 || (dto.experienceRequiredYears as number) > 50)) {
      throw validation('experienceYears must be a whole number from 0 to 50', { field: 'experienceYears' });
    }
    let updated: Record<string, unknown>;
    try {
      updated = await this.vacancies.update(own.id, dto, `customer:${accountId}`, { ownerAccountId: accountId }) as Record<string, unknown>;
    } catch (error) {
      throw asCustomerError(error);
    }
    const changed = updated.ownerMustConfirmAgain === true || (updated.updatedAt instanceof Date && updated.updatedAt.getTime() !== own.updatedAt.getTime());
    if (changed) {
      const labels = [...new Set(Object.keys(dto).filter((k) => k !== 'ownerToldMinimumWage').map((k) => OWNER_EDIT_LABELS[k === 'businessShiftId' ? 'shift' : k] ?? k))];
      await this.tellAgents(own.id, `${own.code}: the owner changed the vacancy in the app`,
        `Changed: ${labels.join(', ')}.${updated.ownerMustConfirmAgain === true ? ' It waits for the owner to confirm it again.' : ''}`);
    }
    return { ...(await this.vacancyPage(accountId, profile, own.id)), ownerMustConfirmAgain: updated.ownerMustConfirmAgain === true };
  }

  async confirmVacancy(accountId: string, sessionId: string, profileId: string, vacancyId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const profile = await this.business(accountId, profileId);
    const own = await this.ownVacancy(profile, vacancyId);
    if (own.status !== 'awaiting_confirmation') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.VALIDATION, 'This vacancy is not waiting for a confirmation', { status: own.status });
    }
    // The checks that need no code first, so a refusal never wastes the fresh code.
    if (own.belowLegalMinimum && body?.ownerToldMinimumWage !== true) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.BELOW_MINIMUM_WAGE_TICK_REQUIRED,
        'The salary is below the legal minimum wage. Tick that you know the legal minimum wage to confirm it.', { legalMinimumPaise: own.legalMinimumPaise });
    }
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { phone: true } });
    const contact = await this.vacancyConfirmation.contactFor(own.id);
    const digits = (value: string | null | undefined) => (value ?? '').replace(/\D/g, '').slice(-10);
    if (!account.phone || digits(account.phone) !== digits(contact.phone)) {
      throw new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Only the contact person for this vacancy can confirm it');
    }
    await this.signIn.consumeStepUp(sessionId, 'confirm_vacancy');
    try {
      await this.vacancyConfirmation.confirmInApp(own.id, account.phone, `customer:${accountId}`, own.updatedAt);
    } catch (error) {
      throw asCustomerError(error);
    }
    return this.vacancyPage(accountId, profile, own.id);
  }

  async closeVacancy(accountId: string, profileId: string, vacancyId: string, body: Body) {
    await this.assertNotDeleting(accountId);
    const profile = await this.business(accountId, profileId);
    this.scope.assertBusinessOwner(profile);
    const own = await this.ownVacancy(profile, vacancyId);
    const reason = body?.reason;
    if (typeof reason !== 'string' || !(OWNER_CLOSE_REASONS as readonly string[]).includes(reason)) {
      throw validation(`reason must be one of ${OWNER_CLOSE_REASONS.join(', ')}`, { field: 'reason' });
    }
    const note = cleanNote(body?.note);
    try {
      await this.vacancies.closeByOwner(own.id, accountId, reason);
    } catch (error) {
      throw asCustomerError(error);
    }
    // Its offered and booked interviews are cancelled the usual way: no hit, he is freed, both told.
    const open = await this.prisma.interview.findMany({
      where: { vacancyId: own.id, status: { in: ['offered', 'confirmed'] }, resultRecordedAt: null },
      select: { id: true },
    });
    let interviewsCancelled = 0;
    for (const iv of open) {
      const result = await this.interviewChanges.cancelForOwner(accountId, iv.id, CLOSE_TO_CANCEL[reason as OwnerCloseReason]);
      if (!result.skipped) interviewsCancelled += 1;
    }
    await this.tellAgents(own.id, `${own.code}: the owner closed the vacancy in the app`,
      `Reason: ${reason.replace(/_/g, ' ')}.${note ? ` Note: "${note}"` : ''}${interviewsCancelled ? ` ${interviewsCancelled} interview(s) cancelled.` : ''}`);
    return { ...(await this.vacancyPage(accountId, profile, own.id)), interviewsCancelled };
  }

  /** The agent who captured the vacancy, the account agent and the lead's creator get a bell (for info). */
  private async tellAgents(vacancyId: string, title: string, body: string): Promise<void> {
    if (!this.notifications) return;
    const vacancy = await this.prisma.vacancy.findUnique({
      where: { id: vacancyId },
      select: { id: true, capturedByStaffId: true, business: { select: { accountAgentId: true, leadCreatedByStaffId: true } } },
    });
    if (!vacancy) return;
    const ids = [...new Set([vacancy.capturedByStaffId, vacancy.business.accountAgentId, vacancy.business.leadCreatedByStaffId].filter((id): id is string => Boolean(id)))];
    if (!ids.length) return;
    const staff = await this.prisma.staff.findMany({ where: { id: { in: ids }, status: 'active' }, select: { id: true, role: true } });
    for (const person of staff) {
      await this.notifications.open({
        recipientStaffId: person.id,
        kind: 'vacancy_owner_changed',
        title,
        body,
        link: notificationLink(person.role, 'vacancy_owner_changed'),
        subjectType: 'vacancy',
        subjectId: vacancy.id,
      }).catch(() => null);
    }
  }

  // ─── My staff ───────────────────────────────────────────────────────

  async staff(accountId: string, profileId: string) {
    const profile = await this.business(accountId, profileId);
    return { staff: await this.workers.staff(profile) };
  }

  // ─── Team ───────────────────────────────────────────────────────────

  async team(accountId: string, profileId: string) {
    const profile = await this.business(accountId, profileId);
    this.scope.assertBusinessOwner(profile);
    const rows = await this.prisma.customerProfile.findMany({
      where: { businessId: profile.businessId!, kind: 'business', status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, role: true, createdAt: true, accountId: true, branch: { select: { name: true } }, account: { select: { displayName: true } } },
    });
    return {
      members: rows.map((m) => ({
        profileId: m.id,
        firstName: firstName(m.account.displayName),
        role: m.role,
        branchName: m.branch?.name ?? null,
        since: m.createdAt,
        isMe: m.id === profile.id,
        canRemove: m.id !== profile.id && m.role !== 'owner',
      })),
    };
  }

  async removeMember(accountId: string, profileId: string, memberProfileId: string) {
    await this.assertNotDeleting(accountId);
    const profile = await this.business(accountId, profileId);
    this.scope.assertBusinessOwner(profile);
    const member = typeof memberProfileId === 'string' && memberProfileId.length <= 64
      ? await this.prisma.customerProfile.findFirst({
          where: { id: memberProfileId, businessId: profile.businessId!, kind: 'business', status: 'active' },
          select: { id: true, role: true },
        })
      : null;
    if (!member) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Team member not found');
    if (member.id === profile.id || member.role === 'owner') {
      throw new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'The owner cannot be removed');
    }
    const now = this.clock.now();
    const removed = await this.prisma.customerProfile.updateMany({
      where: { id: member.id, status: 'active' },
      data: { status: 'revoked', revokedAt: now },
    });
    if (removed.count === 1) {
      const business = await this.prisma.business.findUniqueOrThrow({ where: { id: profile.businessId! }, select: { code: true, city: true } });
      await this.audit.log({
        actorId: `customer:${accountId}`,
        action: 'customer.business_member_removed',
        entityType: 'business',
        entityCode: business.code,
        // Never a name or number: only which role lost access.
        after: { removedProfileRole: member.role },
        reason: 'The owner removed a team member in the Laboura app',
        city: business.city,
      });
    }
    return this.team(accountId, profileId);
  }
}

/** Where one person stands on a vacancy, from his latest interview here and his placement. */
export type PipelineStage = 'shown' | 'interview_booked' | 'came' | 'did_not_come' | 'selected' | 'not_selected' | 'fee_paid' | 'joined' | 'left';

export function pipelineStage(
  iv: { status: string; result: string | null; resultRecordedAt: Date | null; candidateArrivedAt: Date | null } | null,
  placement: { status: string; joinedDate: Date | null } | null,
): PipelineStage {
  if (placement) {
    if (placement.status === 'dropped_out' || placement.status === 'replaced') return 'left';
    if (placement.joinedDate || placement.status === 'active' || placement.status === 'completed' || placement.status === 'guarantee_ended') return 'joined';
    if (placement.status === 'confirmed') return 'fee_paid';
    return 'selected';
  }
  if (!iv) return 'shown';
  if (iv.resultRecordedAt && iv.result === 'selected') return 'selected';
  if (iv.resultRecordedAt && iv.result === 'not_selected') return 'not_selected';
  if (iv.status === 'no_show' || (iv.resultRecordedAt && iv.result === 'no_show')) return 'did_not_come';
  if (iv.candidateArrivedAt || iv.status === 'completed') return 'came';
  if (iv.status === 'offered' || iv.status === 'confirmed') return 'interview_booked';
  return 'shown';
}

const STAGE_ORDER: PipelineStage[] = ['left', 'not_selected', 'did_not_come', 'shown', 'interview_booked', 'came', 'selected', 'fee_paid', 'joined'];
function stageRank(stage: PipelineStage): number {
  return STAGE_ORDER.indexOf(stage);
}

/** The Home card's states plus two for history: cancelled and did_not_come. */
export function interviewState(
  iv: { status: string; slotStartsAt: Date; slotEndsAt: Date; resultRecordedAt: Date | null },
  now: Date,
): 'waiting_for_candidate' | 'upcoming' | 'result_due' | 'result_sent' | 'cancelled' | 'did_not_come' {
  if (iv.resultRecordedAt) return 'result_sent';
  if (iv.status === 'cancelled') return 'cancelled';
  if (iv.status === 'no_show') return 'did_not_come';
  if (iv.status === 'offered') return 'waiting_for_candidate';
  return now.getTime() >= interviewResultOpensAt(iv.slotStartsAt, iv.slotEndsAt).getTime() ? 'result_due' : 'upcoming';
}

/** The vacancy services answer in English with Nest exceptions; the app gets a code it can act on. */
function asCustomerError(error: unknown): unknown {
  if (error instanceof CustomerApiError || !(error instanceof HttpException)) return error;
  const status = error.getStatus();
  const response = error.getResponse();
  const body = typeof response === 'string' ? { message: response } : (response as Record<string, unknown>);
  const message = Array.isArray(body.message) ? body.message.join('; ') : String(body.message ?? error.message);
  if (body.code === 'MINIMUM_WAGE_TICK_REQUIRED') {
    return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.BELOW_MINIMUM_WAGE_TICK_REQUIRED,
      'The salary is below the legal minimum wage. Tick that you know the legal minimum wage to save.', { legalMinimumPaise: body.legalMinimumPaise ?? null });
  }
  if (body.code === 'VACANCY_NOT_CLOSABLE') {
    return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.VACANCY_NOT_CLOSABLE, message, { why: body.why ?? null });
  }
  if (status === HttpStatus.FORBIDDEN) return new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.NOT_ALLOWED, message);
  if (status === HttpStatus.NOT_FOUND) return vacancyNotFound();
  if (status === HttpStatus.BAD_REQUEST || status === HttpStatus.CONFLICT || status === HttpStatus.UNPROCESSABLE_ENTITY) {
    return new CustomerApiError(status, CUSTOMER_ERROR_CODES.VALIDATION, message);
  }
  return error;
}
