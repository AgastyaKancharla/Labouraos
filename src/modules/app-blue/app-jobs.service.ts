import { HttpStatus, Injectable } from '@nestjs/common';
import { BusyGate } from '../../common/busy-gate';
import { appInterviewsOn } from '../../common/customer-auth/app-interviews';
import { CUSTOMER_ERROR_CODES } from '../../common/customer-auth/customer-auth.errors';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { APP_JOBS_AND_PEOPLE_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { interestFor } from '../customer-app/customer-interest.service';
import { MatchingService, matchPercent, type AppOpenJob } from '../vacancy/matching.service';
import { appSwitchOn, fail, featureOff, invalid } from './app-blue.switches';
import { countBy, filterJobs, readOpenJobQuery, sortJobs } from './open-jobs.rules';

const PAGE_SIZE = 20;
const KMS = [2, 5, 10, 20] as const;
const PAY_STEP_PAISE = 100_000;

/**
 * "All jobs" of the new app (docs/customer-app-api.md §30.8), while "Jobs and people" is on. The same rules about who may see which
 * job as the "Jobs for me" list, and the same limits: no name, address, pin, phone, code or slot of a business, whole kilometres only.
 * Looking needs only the permission to use the details.
 */
@Injectable()
export class AppJobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: CustomerScopeService,
    private readonly switches: RuntimeSwitchService,
    private readonly matching: MatchingService,
  ) {}

  private readonly gate = new BusyGate(6, 300);

  private async assertOn(): Promise<void> {
    if (!(await appSwitchOn(this.switches, APP_JOBS_AND_PEOPLE_SWITCH))) throw featureOff();
  }

  private async load(accountId: string, profileId: string, onlyVacancyId?: string) {
    await this.assertOn();
    const jobSeekerId = (await this.scope.profile(accountId, profileId, 'job_seeker')).jobSeekerId!;
    const [pairs, held, freeMatching] = await Promise.all([
      this.prisma.matchInterest.findMany({ where: { jobSeekerId }, select: { vacancyId: true, status: true, seekerSaidAt: true, businessSaidAt: true } }),
      this.prisma.appHeldApplication.findMany({ where: { jobSeekerId, status: 'waiting' }, select: { vacancyId: true } }),
      appInterviewsOn(this.switches),
    ]);
    const all = await this.gate.run(() => this.matching.appAllOpenJobs(jobSeekerId, { freeMatching, hiddenVacancyIds: pairs.filter((row) => row.status === 'closed').map((row) => row.vacancyId), ...(onlyVacancyId ? { onlyVacancyId } : {}) }));
    return { ...all, pairs: new Map(pairs.map((row) => [row.vacancyId, row])), held: new Set(held.map((row) => row.vacancyId)) };
  }

  private card(job: AppOpenJob, all: Awaited<ReturnType<AppJobsService['load']>>) {
    // Written out field by field: nothing else about the business or the vacancy can slip through.
    return {
      id: job.vacancyId, trade: job.trade, category: job.category, roleTitle: job.roleTitle, businessKind: job.businessKind, area: job.area,
      salaryMinPaise: job.salaryMinPaise, salaryMaxPaise: job.salaryMaxPaise, shift: job.shift, shiftKind: job.shiftKind, workingHours: job.workingHours, weeklyOff: job.weeklyOff, extras: job.extras,
      experienceYears: job.experienceYears, openings: job.openings, startDate: job.startDate, postedAt: job.postedAt,
      distanceKm: job.distanceKm, fits: job.fits && job.mine, notes: job.notes, parts: job.parts, matchPercent: matchPercent(job.parts),
      /** False: this work is not on his profile, so applying answers 409 WORK_NOT_ADDED until he adds it. */
      mine: job.mine,
      interest: interestFor('job_seeker', all.pairs.get(job.vacancyId)),
      /** He tapped Apply and the fee or the ID check is still open (§30.2). */
      held: all.held.has(job.vacancyId),
    };
  }

  async list(accountId: string, profileId: string, query: Record<string, unknown>) {
    const q = readOpenJobQuery(query);
    if ('bad' in q) throw invalid(`${q.bad} cannot be read`, q.bad);
    const all = await this.load(accountId, profileId);
    const trades = q.words.length ? await this.prisma.trade.findMany({ where: { active: true }, select: { name: true, alsoCalled: true } }) : [];
    const alsoCalled = new Map(trades.map((trade) => [trade.name, trade.alsoCalled.join(' ')]));
    const found = filterJobs(all.jobs, q, alsoCalled);
    const category = new Map(all.jobs.map((job) => [job.trade, job.category]));
    return {
      page: q.page, pageSize: PAGE_SIZE, total: found.length, open: all.jobs.length, waiting: all.waiting,
      jobs: sortJobs(found, q.sort).slice((q.page - 1) * PAGE_SIZE, q.page * PAGE_SIZE).map((job) => this.card(job, all)),
      // Each count leaves its own filter out, so the other choices keep their numbers.
      works: countBy(filterJobs(all.jobs, q, alsoCalled, 'works'), (job) => job.trade).map((row) => ({ trade: row.name, category: category.get(row.name) ?? null, jobs: row.jobs })),
      areas: countBy(filterJobs(all.jobs, q, alsoCalled, 'area'), (job) => job.area).map((row) => ({ area: row.name, jobs: row.jobs })),
    };
  }

  private async one(accountId: string, profileId: string, jobId: string) {
    const all = typeof jobId === 'string' && jobId.length <= 64 ? await this.load(accountId, profileId, jobId) : null;
    const job = all?.jobs[0];
    if (!all || !job) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.VACANCY_NOT_FOUND, 'This job is not open any more');
    return { all, job };
  }

  /** One job with everything the page shows. `about` is the owner's own text, and null when it gives the shop away. */
  async job(accountId: string, profileId: string, jobId: string) {
    const { all, job } = await this.one(accountId, profileId, jobId);
    return { ...this.card(job, all), about: job.about };
  }

  /**
   * The business behind a job, without a name or a place: its facts only once its shop check passed, and nothing that says "checked"
   * before that. Its photo shows the sign, so it comes with the name when an interview is fixed (`matches[].business.photoUrl`).
   */
  async business(accountId: string, profileId: string, jobId: string) {
    const { job } = await this.one(accountId, profileId, jobId);
    const vacancy = await this.prisma.vacancy.findUniqueOrThrow({
      where: { id: job.vacancyId }, select: { business: { select: { id: true, appCheckStatus: true, phoneVerified: true, employeeCountBand: true } } },
    });
    const checked = vacancy.business.appCheckStatus === 'passed';
    const here = new Set((await this.prisma.vacancy.findMany({ where: { businessId: vacancy.business.id, status: { in: ['open', 'pending_tl_check'] } }, select: { id: true } })).map((row) => row.id));
    const all = await this.load(accountId, profileId);
    return {
      kind: job.businessKind, area: job.area, distanceKm: job.distanceKm, checked,
      checks: checked ? { realPlace: true, ownerNumber: vacancy.business.phoneVerified } : null,
      staffBand: checked ? vacancy.business.employeeCountBand : null,
      jobsHere: all.jobs.filter((row) => here.has(row.vacancyId)).map((row) => this.card(row, all)),
    };
  }

  /** For the sign-up, before anyone has a profile: how many jobs are open, by work, near a place, and what they pay. Counts only. */
  async summary(body: Record<string, unknown> | null | undefined) {
    await this.assertOn();
    const number = (value: unknown, limit: number) => (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit ? value : null);
    const latitude = number(body?.latitude, 90);
    const longitude = number(body?.longitude, 180);
    const at = latitude !== null && longitude !== null ? { latitude, longitude } : null;
    const facts = await this.gate.run(async () => this.matching.appOpenJobFacts({ freeMatching: await appInterviewsOn(this.switches) }, at));
    const near = (rows: typeof facts) => (at ? Object.fromEntries(KMS.map((km) => [km, rows.filter((row) => row.km !== null && row.km <= km).length])) : null);
    const byTrade = new Map<string, typeof facts>();
    for (const row of facts) byTrade.set(row.trade, [...(byTrade.get(row.trade) ?? []), row]);
    return {
      jobs: facts.length,
      withinKm: near(facts),
      works: [...byTrade].map(([trade, rows]) => {
        const pays = new Map<number, number>();
        for (const row of rows) {
          const step = Math.floor(row.payMaxPaise / PAY_STEP_PAISE) * PAY_STEP_PAISE;
          pays.set(step, (pays.get(step) ?? 0) + 1);
        }
        return { trade, category: rows[0]!.category, jobs: rows.length, withinKm: near(rows), pays: [...pays].sort((a, b) => a[0] - b[0]).map(([paise, jobs]) => ({ paise, jobs })) };
      }).sort((a, b) => b.jobs - a.jobs || a.trade.localeCompare(b.trade)),
    };
  }
}
