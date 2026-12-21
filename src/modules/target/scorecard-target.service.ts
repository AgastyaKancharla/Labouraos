import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { CALL_METRICS, POINTS_METRIC, TargetMap, TargetRow, targetKey } from './scorecard-targets';

export const TARGET_ROLES = ['call_agent'] as const;
export const TARGET_PERIODS = ['probation_w1', 'probation_w2', 'probation_w3', 'probation_w4', 'probation_pass', 'month'] as const;

export interface TargetRowView extends TargetRow {
  role: string;
  period: string;
  metric: string;
  updatedBy: string | null;
  updatedAt: Date;
}

interface DbRow {
  role: string;
  period: string;
  metric: string;
  min: number | null;
  max: number | null;
  leadPercent: number | null;
  updatedBy: string | null;
  updatedAt: Date;
}

/**
 * Scorecard targets as data (owner, 20-21 Dec 2026): read by the scorecard, edited only by the CEO, every edit audited.
 * Table "ScorecardTarget" (seeded in its migration). Read and written with plain SQL so the table needs no generated model.
 */
@Injectable()
export class ScorecardTargetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async rows(role: string = 'call_agent'): Promise<TargetRowView[]> {
    return this.prisma.$queryRaw<DbRow[]>`SELECT "role","period","metric","min","max","leadPercent","updatedBy","updatedAt" FROM "ScorecardTarget" WHERE "role" = ${role} ORDER BY "period","metric"`;
  }

  async load(role: string = 'call_agent'): Promise<TargetMap> {
    const map: TargetMap = new Map();
    for (const r of await this.rows(role)) map.set(targetKey(r.period, r.metric), { min: r.min, max: r.max, leadPercent: r.leadPercent });
    return map;
  }

  /** The CEO's edit page: every row, with the metric names. */
  async view(role: string = 'call_agent') {
    return {
      role,
      periods: TARGET_PERIODS,
      metrics: [...CALL_METRICS.map((m) => ({ key: m.key, n: m.n, label: m.label, unit: m.unit, per: m.per, leadCapped: m.leadCapped })), { key: POINTS_METRIC, n: 11, label: 'Points a week (pass: percent of the points target)', unit: 'count', per: 'week', leadCapped: false }],
      rows: await this.rows(role),
    };
  }

  async update(
    actor: JwtPayload,
    body: { role?: unknown; period?: unknown; metric?: unknown; min?: unknown; max?: unknown; leadPercent?: unknown; reason?: unknown },
  ) {
    const role = String(body.role ?? 'call_agent');
    if (!(TARGET_ROLES as readonly string[]).includes(role)) throw new BadRequestException('Targets are set for call agents only');
    const period = String(body.period ?? '');
    if (!(TARGET_PERIODS as readonly string[]).includes(period)) throw new BadRequestException('Unknown period');
    const metric = String(body.metric ?? '');
    const def = CALL_METRICS.find((m) => m.key === metric);
    if (!def && metric !== POINTS_METRIC) throw new BadRequestException('Unknown metric');
    const num = (v: unknown, name: string, limit: number): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isInteger(n) || n < 0 || n > limit) throw new BadRequestException(`${name} must be a whole number from 0 to ${limit}`);
      return n;
    };
    const limit = def && def.unit !== 'count' ? 100 : 100000;
    const min = num(body.min, 'min', limit);
    const max = num(body.max, 'max', limit);
    if ((min === null) !== (max === null)) throw new BadRequestException('Give both the lowest and the highest figure (the same number for a single target), or neither');
    if (min !== null && max !== null && min > max) throw new BadRequestException('The lowest figure cannot be above the highest');
    const leadPercent = num(body.leadPercent, 'leadPercent', 100);
    if (leadPercent !== null && !def?.leadCapped) throw new BadRequestException('A share of leads applies only to job seekers onboarded and business payments');
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 3 || reason.length > 300) throw new BadRequestException('Give a reason (3 to 300 characters)');
    const before = (await this.rows(role)).find((r) => r.period === period && r.metric === metric) ?? null;
    const id = `st-${role}-${period}-${metric}`;
    await this.prisma.$executeRaw`INSERT INTO "ScorecardTarget" ("id","role","period","metric","min","max","leadPercent","updatedBy","updatedAt")
      VALUES (${id}, ${role}, ${period}, ${metric}, ${min}, ${max}, ${leadPercent}, ${actor.sub}, now())
      ON CONFLICT ("role","period","metric") DO UPDATE SET "min" = EXCLUDED."min", "max" = EXCLUDED."max", "leadPercent" = EXCLUDED."leadPercent", "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`;
    await this.audit.log({
      actorId: actor.sub,
      action: 'scorecard.target_changed',
      entityType: 'scorecard_target',
      entityCode: `${role}:${period}:${metric}`,
      before: before ? { min: before.min, max: before.max, leadPercent: before.leadPercent } : null,
      after: { min, max, leadPercent },
      reason,
    });
    return { role, period, metric, min, max, leadPercent };
  }
}
