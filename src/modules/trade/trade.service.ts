import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import {
  DEFAULT_MINIMUM_WAGE_ZONE,
  isMinimumWageZone,
  legalMinimumByZone,
  legalMinimumFor,
  MINIMUM_WAGE_LEVELS,
  MinimumWageLevel,
  MinimumWagePolicy,
  MinimumWageZone,
} from './minimum-wage';
import { loadTradeResolver } from './related-trades';

type GuaranteeFloorChange = {
  id: string;
  code: string;
  city: string;
  beforePaise: number | null;
  afterPaise: number | null;
};

export type { MinimumWageLevel } from './minimum-wage';

export interface CreateTradeInput {
  name: string;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  minimumWageLevel?: MinimumWageLevel;
  sortOrder?: number;
  /** Owner, 20 Dec 2026: the pay tip beside the expected salary (all optional; null clears). */
  category?: string | null;
  collar?: 'blue' | 'grey';
  fresherMinPaise?: number | null;
  fresherMaxPaise?: number | null;
  experiencedMinPaise?: number | null;
  experiencedMaxPaise?: number | null;
  experiencedFromYears?: number;
  alsoCalled?: string[];
  payTip?: string | null;
}

/** The pay-tip columns as stored. */
interface PayTipFields {
  category: string | null;
  collar: 'blue' | 'grey';
  fresherMinPaise: number | null;
  fresherMaxPaise: number | null;
  experiencedMinPaise: number | null;
  experiencedMaxPaise: number | null;
  experiencedFromYears: number;
  alsoCalled: string[];
  payTip: string | null;
}

const MAX_TIP_LENGTH = 300;
const MAX_ALSO_CALLED = 12;

export function normalizeTradeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function tradeAliasKey(value: string): string {
  return normalizeTradeName(value).toLocaleLowerCase('en-IN');
}

export function tradeNameKey(value: string): string {
  return normalizeTradeName(value).toLocaleLowerCase('en-IN');
}

@Injectable()
export class TradeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly pricingService: PricingService,
  ) {}

  /**
   * The active trades with the legal minimum for their skill level. With a
   * zone (the business's, rev 193) `legalMinimumPaise` is that zone's figure;
   * without one it is Zone 1's (the default when unsure). Every trade also
   * carries all three zones' figures (`legalMinimumPaiseByZone`).
   */
  async listActive(policy: MinimumWagePolicy & { legalMinimumWageEffectiveFrom: Date }, zone?: MinimumWageZone | null) {
    const forZone = isMinimumWageZone(zone) ? zone : DEFAULT_MINIMUM_WAGE_ZONE;
    const trades = await this.prisma.trade.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return trades.map((trade) => {
      const legalMinimumPaise = legalMinimumFor(policy, forZone, trade.minimumWageLevel);
      // Owner, 21 Dec 2026 (replaces 29 Nov): the "usually earns ₹… – ₹…" hint shows what Bengaluru
      // really pays (the market figures), never the legal minimum. The legal minimum is still sent
      // (legalMinimumPaise) and the forms still warn when a typed salary is below it.
      return {
        id: trade.id,
        name: trade.name,
        salaryMinPaise: trade.salaryMinPaise,
        salaryMaxPaise: trade.salaryMaxPaise,
        hintMinPaise: trade.salaryMinPaise,
        hintMaxPaise: trade.salaryMaxPaise,
        // Owner, 20 Dec 2026: what Bengaluru pays a fresher and an experienced person, and a short tip. These are
        // the market figures as they are (they can be below the legal minimum, which is shown beside them).
        category: trade.category,
        collar: trade.collar,
        fresherMinPaise: trade.fresherMinPaise,
        fresherMaxPaise: trade.fresherMaxPaise,
        experiencedMinPaise: trade.experiencedMinPaise,
        experiencedMaxPaise: trade.experiencedMaxPaise,
        experiencedFromYears: trade.experiencedFromYears,
        alsoCalled: trade.alsoCalled,
        payTip: trade.payTip,
        minimumWageLevel: trade.minimumWageLevel,
        zone: forZone,
        legalMinimumPaise,
        legalMinimumPaiseByZone: legalMinimumByZone(policy, trade.minimumWageLevel),
        effectiveFrom: policy.legalMinimumWageEffectiveFrom,
      };
    });
  }

  listAll() {
    return this.prisma.trade.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  }

  async listSuggestions(status = 'waiting') {
    return this.prisma.tradeSuggestion.findMany({
      where: status === 'all' ? undefined : { status },
      include: { subjects: true, mappedToTrade: true },
      orderBy: [{ createdAt: 'asc' }, { typedName: 'asc' }],
    });
  }

  async createTrade(input: CreateTradeInput, actorId: string, suggestionId?: string) {
    const data = this.validateTradeInput(input);
    const nameKey = tradeNameKey(data.name);
    const result = await this.prisma.$transaction(async (tx) => {
      let created;
      try {
        created = await tx.trade.create({
          data: {
            name: data.name,
            salaryMinPaise: data.salaryMinPaise,
            salaryMaxPaise: data.salaryMaxPaise,
            minimumWageLevel: data.minimumWageLevel,
            sortOrder: data.sortOrder,
            category: data.category,
            collar: data.collar,
            fresherMinPaise: data.fresherMinPaise,
            fresherMaxPaise: data.fresherMaxPaise,
            experiencedMinPaise: data.experiencedMinPaise,
            experiencedMaxPaise: data.experiencedMaxPaise,
            experiencedFromYears: data.experiencedFromYears,
            alsoCalled: data.alsoCalled,
            payTip: data.payTip,
            nameKey,
          },
        });
      } catch (error: unknown) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException(`Trade '${data.name}' already exists`);
        }
        throw error;
      }

      if (suggestionId) {
        const suggestion = await tx.tradeSuggestion.findUnique({ where: { id: suggestionId } });
        if (!suggestion) throw new NotFoundException(`Trade suggestion '${suggestionId}' not found`);
        if (suggestion.status !== 'waiting') throw new BadRequestException('Only a waiting suggestion can be added');
        await tx.tradeSuggestion.update({
          where: { id: suggestion.id },
          data: { status: 'added', mappedToTradeId: created.id, decidedByStaffId: actorId, decidedAt: new Date() },
        });
      }

      const floorChanges = await this.recalculatePrimaryFloors(tx, created.name, created.salaryMaxPaise);
      return { created, floorChanges };
    });
    await this.auditTradeFloorChanges(actorId, result.floorChanges);
    await this.auditService.log({
      actorId,
      action: suggestionId ? 'trade.suggestion_added' : 'trade.created',
      entityType: 'trade',
      entityCode: result.created.id,
      after: result.created as unknown as Record<string, unknown>,
      changedFields: ['name', 'salaryMinPaise', 'salaryMaxPaise', 'minimumWageLevel', 'active'],
      city: 'Bengaluru',
    });
    return result.created;
  }

  async updateTrade(id: string, updates: Partial<CreateTradeInput> & { active?: boolean }, actorId: string) {
    const before = await this.prisma.trade.findUnique({ where: { id } });
    if (!before) throw new NotFoundException(`Trade '${id}' not found`);
    const validated = this.validateTradeInput({
      name: updates.name ?? before.name,
      salaryMinPaise: updates.salaryMinPaise ?? before.salaryMinPaise,
      salaryMaxPaise: updates.salaryMaxPaise ?? before.salaryMaxPaise,
      minimumWageLevel: updates.minimumWageLevel ?? before.minimumWageLevel as MinimumWageLevel,
      sortOrder: updates.sortOrder ?? before.sortOrder,
      category: updates.category === undefined ? before.category : updates.category,
      collar: updates.collar ?? (before.collar as 'blue' | 'grey'),
      fresherMinPaise: updates.fresherMinPaise === undefined ? before.fresherMinPaise : updates.fresherMinPaise,
      fresherMaxPaise: updates.fresherMaxPaise === undefined ? before.fresherMaxPaise : updates.fresherMaxPaise,
      experiencedMinPaise: updates.experiencedMinPaise === undefined ? before.experiencedMinPaise : updates.experiencedMinPaise,
      experiencedMaxPaise: updates.experiencedMaxPaise === undefined ? before.experiencedMaxPaise : updates.experiencedMaxPaise,
      experiencedFromYears: updates.experiencedFromYears ?? before.experiencedFromYears,
      alsoCalled: updates.alsoCalled ?? before.alsoCalled,
      payTip: updates.payTip === undefined ? before.payTip : updates.payTip,
    });
    const result = await this.prisma.$transaction(async (tx) => {
      const next = await tx.trade.update({
        where: { id },
        data: {
          name: validated.name,
          salaryMinPaise: validated.salaryMinPaise,
          salaryMaxPaise: validated.salaryMaxPaise,
          minimumWageLevel: validated.minimumWageLevel,
          sortOrder: validated.sortOrder,
          category: validated.category,
          collar: validated.collar,
          fresherMinPaise: validated.fresherMinPaise,
          fresherMaxPaise: validated.fresherMaxPaise,
          experiencedMinPaise: validated.experiencedMinPaise,
          experiencedMaxPaise: validated.experiencedMaxPaise,
          experiencedFromYears: validated.experiencedFromYears,
          alsoCalled: validated.alsoCalled,
          payTip: validated.payTip,
          nameKey: tradeNameKey(validated.name),
          // The CEO or a Manager saved its pay: it is no longer "waiting for pay".
          ...(updates.salaryMinPaise === undefined && updates.salaryMaxPaise === undefined ? {} : { payFloorSet: true }),
          ...(updates.active === undefined ? {} : { active: updates.active }),
        },
      });
      if (tradeNameKey(before.name) !== tradeNameKey(next.name)) {
        await tx.jobSeekerTrade.updateMany({
          where: { trade: { equals: before.name, mode: 'insensitive' } },
          data: { trade: next.name },
        });
        await tx.vacancy.updateMany({
          where: { tradeSkill: { equals: before.name, mode: 'insensitive' } },
          data: { tradeSkill: next.name },
        });
      }
      const floorChanges = await this.recalculatePrimaryFloors(
        tx,
        next.name,
        next.active ? next.salaryMaxPaise : null,
      );
      return { next, floorChanges };
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(`Trade '${validated.name}' already exists`);
      }
      throw error;
    });
    const updated = result.next;
    await this.auditTradeFloorChanges(actorId, result.floorChanges);
    await this.auditService.log({
      actorId,
      action: 'trade.updated',
      entityType: 'trade',
      entityCode: updated.id,
      before: before as unknown as Record<string, unknown>,
      after: updated as unknown as Record<string, unknown>,
      city: 'Bengaluru',
    });
    return updated;
  }

  /**
   * Owner, 23 Dec 2026: merge a duplicate trade ("Security") into the one kept ("Security guard"). The kept name stays;
   * the old name and its other names become search names on it; every job seeker and vacancy moves over (the person's own
   * words stay beside the trade); the old trade is switched off (never deleted). Nothing is changed for a person who
   * already has both: that row is just dropped when it holds no more than the kept one.
   */
  async mergeTrades(fromId: string, intoId: string, actorId: string) {
    if (fromId === intoId) throw new BadRequestException('Pick two different trades');
    const [from, into] = await Promise.all([
      this.prisma.trade.findUnique({ where: { id: fromId } }),
      this.prisma.trade.findUnique({ where: { id: intoId } }),
    ]);
    if (!from) throw new NotFoundException(`Trade '${fromId}' not found`);
    if (!into || !into.active) throw new NotFoundException(`Active trade '${intoId}' not found`);
    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.jobSeekerTrade.findMany({ where: { trade: { equals: from.name, mode: 'insensitive' } } });
      let moved = 0;
      for (const row of rows) {
        const twin = await tx.jobSeekerTrade.findFirst({
          where: { jobSeekerId: row.jobSeekerId, trade: { equals: into.name, mode: 'insensitive' } },
        });
        if (twin) {
          await tx.jobSeekerTrade.update({
            where: { id: twin.id },
            data: {
              yearsExperience: Math.max(twin.yearsExperience, row.yearsExperience),
              isPrimary: twin.isPrimary || row.isPrimary,
              typedAs: twin.typedAs ?? row.typedAs ?? from.name,
            },
          });
          await tx.jobSeekerTrade.delete({ where: { id: row.id } });
        } else {
          await tx.jobSeekerTrade.update({
            where: { id: row.id },
            data: { trade: into.name, typedAs: row.typedAs ?? from.name },
          });
        }
        moved += 1;
      }
      const vacancies = await tx.vacancy.updateMany({
        where: { tradeSkill: { equals: from.name, mode: 'insensitive' } },
        data: { tradeSkill: into.name },
      });
      const names = [...new Set([...into.alsoCalled, tradeAliasKey(from.name), ...from.alsoCalled.map(tradeAliasKey)])]
        .filter((n) => n && n !== tradeAliasKey(into.name))
        .slice(0, MAX_ALSO_CALLED * 2);
      const kept = await tx.trade.update({ where: { id: into.id }, data: { alsoCalled: names } });
      await tx.trade.update({ where: { id: from.id }, data: { active: false } });
      const floorChanges = await this.recalculatePrimaryFloors(tx, kept.name, kept.salaryMaxPaise);
      return { kept, moved, vacancies: vacancies.count, floorChanges };
    });
    await this.auditTradeFloorChanges(actorId, result.floorChanges);
    await this.auditService.log({
      actorId,
      action: 'trade.merged',
      entityType: 'trade',
      entityCode: into.id,
      before: { mergedFrom: from.name, alsoCalled: into.alsoCalled },
      after: { keptName: into.name, alsoCalled: result.kept.alsoCalled, jobSeekerRowsMoved: result.moved, vacanciesMoved: result.vacancies },
      changedFields: ['alsoCalled', 'jobSeekerTrades', 'vacancies', 'active'],
      reason: `Merged '${from.name}' into '${into.name}'`,
      city: 'Bengaluru',
    });
    return { kept: result.kept, jobSeekerRowsMoved: result.moved, vacanciesMoved: result.vacancies };
  }

  async deactivate(id: string, actorId: string) {
    return this.updateTrade(id, { active: false }, actorId);
  }

  async addSuggestion(suggestionId: string, input: Omit<CreateTradeInput, 'name'>, actorId: string) {
    const suggestion = await this.prisma.tradeSuggestion.findUnique({ where: { id: suggestionId } });
    if (!suggestion) throw new NotFoundException(`Trade suggestion '${suggestionId}' not found`);
    if (suggestion.status !== 'waiting') throw new BadRequestException('Only a waiting suggestion can be added');
    return this.createTrade({ ...input, name: suggestion.typedName }, actorId, suggestionId);
  }

  async mapSuggestion(suggestionId: string, tradeId: string, actorId: string) {
    const [suggestion, trade] = await Promise.all([
      this.prisma.tradeSuggestion.findUnique({ where: { id: suggestionId } }),
      this.prisma.trade.findUnique({ where: { id: tradeId } }),
    ]);
    if (!suggestion) throw new NotFoundException(`Trade suggestion '${suggestionId}' not found`);
    if (!trade || !trade.active) throw new NotFoundException(`Active trade '${tradeId}' not found`);
    if (suggestion.status !== 'waiting') throw new BadRequestException('Only a waiting suggestion can be mapped');

    const result = await this.prisma.$transaction(async (tx) => {
      const seekerTrades = await tx.jobSeekerTrade.updateMany({
        where: { trade: { equals: suggestion.typedName, mode: 'insensitive' } },
        data: { trade: trade.name, typedAs: suggestion.typedName },
      });
      const vacancies = await tx.vacancy.updateMany({
        where: { tradeSkill: { equals: suggestion.typedName, mode: 'insensitive' } },
        data: { tradeSkill: trade.name },
      });
      const updated = await tx.tradeSuggestion.update({
        where: { id: suggestion.id },
        data: { status: 'mapped', mappedToTradeId: trade.id, decidedByStaffId: actorId, decidedAt: new Date() },
      });
      const floorChanges = await this.recalculatePrimaryFloors(tx, trade.name, trade.salaryMaxPaise);
      return { suggestion: updated, seekerTradesRewritten: seekerTrades.count, vacanciesRewritten: vacancies.count, floorChanges };
    });

    await this.auditTradeFloorChanges(actorId, result.floorChanges);

    await this.auditService.log({
      actorId,
      action: 'trade.suggestion_mapped',
      entityType: 'trade_suggestion',
      entityCode: suggestion.id,
      before: { status: suggestion.status, typedName: suggestion.typedName },
      after: { status: result.suggestion.status, mappedToTradeId: trade.id, tradeName: trade.name,
        seekerTradesRewritten: result.seekerTradesRewritten, vacanciesRewritten: result.vacanciesRewritten },
      changedFields: ['status', 'mappedToTradeId', 'jobSeekerTrades', 'vacancies'],
      reason: `Mapped '${suggestion.typedName}' to '${trade.name}'`,
      city: 'Bengaluru',
    });
    return {
      suggestion: result.suggestion,
      seekerTradesRewritten: result.seekerTradesRewritten,
      vacanciesRewritten: result.vacanciesRewritten,
    };
  }

  async dismissSuggestion(suggestionId: string, actorId: string) {
    const suggestion = await this.prisma.tradeSuggestion.findUnique({ where: { id: suggestionId } });
    if (!suggestion) throw new NotFoundException(`Trade suggestion '${suggestionId}' not found`);
    if (suggestion.status !== 'waiting') throw new BadRequestException('Only a waiting suggestion can be dismissed');
    const updated = await this.prisma.tradeSuggestion.update({
      where: { id: suggestion.id },
      data: { status: 'dismissed', decidedByStaffId: actorId, decidedAt: new Date() },
    });
    await this.auditService.log({
      actorId, action: 'trade.suggestion_dismissed', entityType: 'trade_suggestion', entityCode: suggestion.id,
      before: { status: suggestion.status }, after: { status: updated.status }, changedFields: ['status'], city: 'Bengaluru',
    });
    return updated;
  }

  async recordSuggestion(
    tx: Prisma.TransactionClient,
    typedName: string,
    typedByStaffId: string | null,
    subjectType: 'job_seeker' | 'vacancy',
    subjectId: string,
  ): Promise<void> {
    const normalizedName = normalizeTradeName(typedName);
    if (!normalizedName) return;
    const nameKey = tradeNameKey(normalizedName);
    // Owner, 22 Dec 2026: another name for a listed trade ("security", "Account") is that trade. The record just saved
    // takes the listed name, so no second trade is made.
    const meant = (await loadTradeResolver(tx)).resolve(normalizedName);
    if (tradeNameKey(meant) !== nameKey) {
      await this.useListedName(tx, normalizedName, meant, typedByStaffId ?? 'system', subjectType, subjectId);
      return;
    }
    const listed = await tx.trade.findUnique({ where: { nameKey } });
    if (listed?.active) return;

    // Owner, 17 Dec 2026 ("add the trade, the flow should be smooth like the other trades"): a new trade a staff member
    // types is added to the list at once, its usual range taken from the form (the person's or the vacancy's salary).
    // The CEO can correct the range later in Trades; nothing waits for the CEO. A trade the CEO switched off stays off.
    if (typedByStaffId && !listed) {
      const added = await this.addTradeFromForm(tx, normalizedName, nameKey, typedByStaffId, subjectType, subjectId);
      if (added) return;
    }

    const suggestion = await tx.tradeSuggestion.upsert({
      where: { typedNameKey: nameKey },
      create: {
        typedName: normalizedName,
        typedNameKey: nameKey,
        typedByStaffId,
        subjectType,
        subjectId,
        status: 'waiting',
      },
      update: {},
    });
    await tx.tradeSuggestionSubject.upsert({
      where: { tradeSuggestionId_subjectType_subjectId: { tradeSuggestionId: suggestion.id, subjectType, subjectId } },
      create: { tradeSuggestionId: suggestion.id, subjectType, subjectId },
      update: {},
    });
  }

  private async useListedName(
    tx: Prisma.TransactionClient,
    typedName: string,
    listedName: string,
    actorId: string,
    subjectType: 'job_seeker' | 'vacancy',
    subjectId: string,
  ): Promise<void> {
    if (subjectType === 'vacancy') {
      const where = { id: subjectId, tradeSkill: { equals: typedName, mode: 'insensitive' as const } };
      // The words typed are kept as the job title (when it has none), so everyone still reads "Sales Associate".
      await tx.vacancy.updateMany({ where: { ...where, OR: [{ roleTitle: null }, { roleTitle: '' }] }, data: { roleTitle: typedName } });
      await tx.vacancy.updateMany({ where, data: { tradeSkill: listedName } });
      return;
    }
    // He already has the listed trade too: keep both rows (one trade per name), matching treats them as one.
    const already = await tx.jobSeekerTrade.findFirst({
      where: { jobSeekerId: subjectId, trade: { equals: listedName, mode: 'insensitive' } },
      select: { id: true },
    });
    if (already) return;
    await tx.jobSeekerTrade.updateMany({
      where: { jobSeekerId: subjectId, trade: { equals: typedName, mode: 'insensitive' } },
      data: { trade: listedName, typedAs: typedName },
    });
    const trade = await tx.trade.findUnique({ where: { nameKey: tradeNameKey(listedName) } });
    if (trade) await this.auditTradeFloorChanges(actorId, await this.recalculatePrimaryFloors(tx, trade.name, trade.salaryMaxPaise, subjectId));
  }

  /** The monthly range a form gives a new trade, or null when the form has no salary. */
  private async formRange(tx: Prisma.TransactionClient, subjectType: 'job_seeker' | 'vacancy', subjectId: string): Promise<{ min: number; max: number } | null> {
    const daysPerMonth = (await this.pricingService.current()).salaryDaysPerMonth;
    const monthly = (paise: number | null | undefined, period: string | null | undefined) =>
      typeof paise === 'number' && paise > 0 ? (period === 'daily' ? paise * daysPerMonth : paise) : null;
    let min: number | null = null;
    let max: number | null = null;
    if (subjectType === 'job_seeker') {
      const row = await tx.jobSeeker.findUnique({ where: { id: subjectId }, select: { minSalary: true, maxSalary: true, salaryPeriod: true } });
      min = monthly(row?.minSalary, row?.salaryPeriod);
      max = monthly(row?.maxSalary, row?.salaryPeriod);
    } else {
      const row = await tx.vacancy.findUnique({ where: { id: subjectId }, select: { salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true } });
      min = monthly(row?.salaryMinPaise, row?.salaryPeriod);
      max = monthly(row?.salaryMaxPaise, row?.salaryPeriod);
    }
    if (min === null) return null;
    if (max === null || max < min) max = min;
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) return null;
    return { min, max };
  }

  /** Adds a typed trade to the list (see recordSuggestion); false when the form has no salary to take a range from. */
  private async addTradeFromForm(
    tx: Prisma.TransactionClient,
    name: string,
    nameKey: string,
    staffId: string,
    subjectType: 'job_seeker' | 'vacancy',
    subjectId: string,
  ): Promise<boolean> {
    const range = await this.formRange(tx, subjectType, subjectId);
    if (!range) return false;
    let trade = await tx.trade.findUnique({ where: { nameKey } });
    if (!trade) {
      try {
        // "special cook" is listed as "Special Cook"; matching stays case-insensitive.
        const listedName = name.replace(/(^|\s)(\p{Ll})/gu, (_m, gap: string, ch: string) => `${gap}${ch.toLocaleUpperCase('en-IN')}`);
        trade = await tx.trade.create({ data: { name: listedName, nameKey, salaryMinPaise: range.min, salaryMaxPaise: range.max, minimumWageLevel: 'unskilled', addedByStaffId: staffId, payFloorSet: false } });
      } catch (error: unknown) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
        trade = await tx.trade.findUnique({ where: { nameKey } });
      }
    }
    if (!trade) return false;
    const suggestion = await tx.tradeSuggestion.upsert({
      where: { typedNameKey: nameKey },
      create: { typedName: name, typedNameKey: nameKey, typedByStaffId: staffId, subjectType, subjectId, status: 'added', mappedToTradeId: trade.id, decidedByStaffId: staffId, decidedAt: new Date() },
      update: { status: 'added', mappedToTradeId: trade.id, decidedByStaffId: staffId, decidedAt: new Date() },
    });
    await tx.tradeSuggestionSubject.upsert({
      where: { tradeSuggestionId_subjectType_subjectId: { tradeSuggestionId: suggestion.id, subjectType, subjectId } },
      create: { tradeSuggestionId: suggestion.id, subjectType, subjectId },
      update: {},
    });
    const floorChanges = await this.recalculatePrimaryFloors(tx, trade.name, trade.salaryMaxPaise);
    await this.auditService.log({
      actorId: staffId,
      action: 'trade.added_from_form',
      entityType: 'trade',
      entityCode: trade.id,
      after: { name: trade.name, salaryMinPaise: trade.salaryMinPaise, salaryMaxPaise: trade.salaryMaxPaise, from: subjectType },
      changedFields: ['name', 'salaryMinPaise', 'salaryMaxPaise'],
      city: 'Bengaluru',
    });
    await this.auditTradeFloorChanges(staffId, floorChanges);
    return true;
  }

  private async recalculatePrimaryFloors(
    tx: Prisma.TransactionClient,
    tradeName: string,
    salaryMaxPaise: number | null,
    onlySeekerId?: string,
  ): Promise<GuaranteeFloorChange[]> {
    const policy = await this.pricingService.current();
    const seekers = await tx.jobSeeker.findMany({
      where: {
        ...(onlySeekerId ? { id: onlySeekerId } : {}),
        paymentReceivedAt: null,
        trades: { some: { trade: { equals: tradeName, mode: 'insensitive' }, isPrimary: true } },
      },
      select: { id: true, code: true, city: true, minSalary: true, salaryPeriod: true, guaranteeFloorPaise: true },
    });
    const changes: GuaranteeFloorChange[] = [];
    for (const seeker of seekers) {
      const monthlyMinimum = seeker.salaryPeriod === 'daily'
        ? seeker.minSalary * policy.salaryDaysPerMonth
        : seeker.minSalary;
      if (!Number.isSafeInteger(monthlyMinimum)) {
        throw new BadRequestException(`Monthly salary conversion is outside the supported range for ${seeker.code}`);
      }
      const nextFloor = salaryMaxPaise === null ? null : Math.min(monthlyMinimum, salaryMaxPaise);
      if (seeker.guaranteeFloorPaise === nextFloor) continue;
      await tx.jobSeeker.update({ where: { id: seeker.id }, data: { guaranteeFloorPaise: nextFloor } });
      changes.push({
        id: seeker.id,
        code: seeker.code,
        city: seeker.city,
        beforePaise: seeker.guaranteeFloorPaise,
        afterPaise: nextFloor,
      });
    }
    return changes;
  }

  private async auditTradeFloorChanges(actorId: string, changes: GuaranteeFloorChange[]) {
    for (const change of changes) {
      await this.auditService.log({
        actorId,
        action: 'job_seeker.guarantee_floor_recalculated',
        entityType: 'job_seeker',
        entityCode: change.code,
        before: { guaranteeFloorPaise: change.beforePaise },
        after: { guaranteeFloorPaise: change.afterPaise },
        changedFields: ['guaranteeFloorPaise'],
        city: change.city,
      });
    }
  }

  async listUnlistedReport() {
    const [seekerRows, vacancyRows, trades] = await Promise.all([
      this.prisma.jobSeekerTrade.findMany({ select: { trade: true } }),
      this.prisma.vacancy.findMany({ select: { tradeSkill: true } }),
      this.prisma.trade.findMany({ where: { active: true }, select: { nameKey: true } }),
    ]);
    const listed = new Set(trades.map((trade) => trade.nameKey));
    const counts = new Map<string, { tradeName: string; jobSeekerCount: number; vacancyCount: number }>();
    const add = (name: string, kind: 'jobSeekerCount' | 'vacancyCount') => {
      const normalized = normalizeTradeName(name);
      const key = tradeNameKey(normalized);
      if (!normalized || listed.has(key)) return;
      const row = counts.get(key) ?? { tradeName: normalized, jobSeekerCount: 0, vacancyCount: 0 };
      row[kind] += 1;
      counts.set(key, row);
    };
    seekerRows.forEach(({ trade }) => add(trade, 'jobSeekerCount'));
    vacancyRows.forEach(({ tradeSkill }) => add(tradeSkill, 'vacancyCount'));
    return [...counts.values()].sort((a, b) => a.tradeName.localeCompare(b.tradeName));
  }

  private validateTradeInput(input: CreateTradeInput): {
    name: string; salaryMinPaise: number; salaryMaxPaise: number; minimumWageLevel: MinimumWageLevel; sortOrder: number;
  } & PayTipFields {
    const name = normalizeTradeName(input.name ?? '');
    if (!name) throw new BadRequestException('name is required');
    if (!Number.isSafeInteger(input.salaryMinPaise) || input.salaryMinPaise <= 0) {
      throw new BadRequestException('salaryMinPaise must be a positive integer in paise');
    }
    if (!Number.isSafeInteger(input.salaryMaxPaise) || input.salaryMaxPaise < input.salaryMinPaise) {
      throw new BadRequestException('salaryMaxPaise must be an integer at least salaryMinPaise');
    }
    const minimumWageLevel = input.minimumWageLevel ?? 'unskilled';
    if (!MINIMUM_WAGE_LEVELS.includes(minimumWageLevel)) throw new BadRequestException('minimumWageLevel is invalid');
    const sortOrder = input.sortOrder ?? 0;
    if (!Number.isInteger(sortOrder) || sortOrder < 0) throw new BadRequestException('sortOrder must be a non-negative integer');
    return { name, salaryMinPaise: input.salaryMinPaise, salaryMaxPaise: input.salaryMaxPaise, minimumWageLevel, sortOrder, ...validatePayTip(input) };
  }
}

/** The pay-tip fields (owner, 20 Dec 2026). Each range is both ends or neither; max ≥ min; whole paise. */
export function validatePayTip(input: CreateTradeInput): PayTipFields {
  const money = (value: unknown, field: string): number | null => {
    if (value === undefined || value === null) return null;
    if (!Number.isSafeInteger(value) || (value as number) <= 0) throw new BadRequestException(`${field} must be a positive integer in paise`);
    return value as number;
  };
  const range = (min: unknown, max: unknown, label: string): [number | null, number | null] => {
    const lo = money(min, `${label}MinPaise`);
    const hi = money(max, `${label}MaxPaise`);
    if ((lo === null) !== (hi === null)) throw new BadRequestException(`${label}MinPaise and ${label}MaxPaise go together`);
    if (lo !== null && hi !== null && hi < lo) throw new BadRequestException(`${label}MaxPaise must be at least ${label}MinPaise`);
    return [lo, hi];
  };
  const [fresherMinPaise, fresherMaxPaise] = range(input.fresherMinPaise, input.fresherMaxPaise, 'fresher');
  const [experiencedMinPaise, experiencedMaxPaise] = range(input.experiencedMinPaise, input.experiencedMaxPaise, 'experienced');
  const collar = input.collar ?? 'blue';
  if (collar !== 'blue' && collar !== 'grey') throw new BadRequestException('collar must be blue or grey');
  const experiencedFromYears = input.experiencedFromYears ?? 2;
  if (!Number.isInteger(experiencedFromYears) || experiencedFromYears < 1 || experiencedFromYears > 10) {
    throw new BadRequestException('experiencedFromYears must be a whole number from 1 to 10');
  }
  const text = (value: unknown, field: string, max: number): string | null => {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') throw new BadRequestException(`${field} must be text`);
    const clean = value.trim().replace(/\s+/g, ' ');
    if (clean.length > max) throw new BadRequestException(`${field} is too long`);
    return clean || null;
  };
  const alsoCalledRaw = input.alsoCalled ?? [];
  if (!Array.isArray(alsoCalledRaw) || alsoCalledRaw.some((v) => typeof v !== 'string')) throw new BadRequestException('alsoCalled must be a list of names');
  const alsoCalled = [...new Set(alsoCalledRaw.map((v) => v.trim().toLocaleLowerCase('en-IN')).filter(Boolean))];
  if (alsoCalled.length > MAX_ALSO_CALLED || alsoCalled.some((v) => v.length > 40)) throw new BadRequestException('alsoCalled has too many or too long names');
  return {
    category: text(input.category, 'category', 40),
    collar,
    fresherMinPaise,
    fresherMaxPaise,
    experiencedMinPaise,
    experiencedMaxPaise,
    experiencedFromYears,
    alsoCalled,
    payTip: text(input.payTip, 'payTip', MAX_TIP_LENGTH),
  };
}
