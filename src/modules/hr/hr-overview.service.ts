import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PROBATION_REMINDER_DAYS } from '../hr-performance/performance-rules';
import { INSURANCE_RENEWAL_REMINDER_DAYS, daysUntil } from '../hr-insurance/insurance-rules';
import { CHECKLIST_ROLES } from './joining-checklist';
import { HrChecklistService } from './hr-checklist.service';

/** The IST day (yyyy-mm-dd) `days` before `now`, as the UTC date a `joinedOn` column holds. */
function daysAgoDate(now: Date, days: number): Date {
  const istToday = new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  return new Date(new Date(`${istToday}T00:00:00.000Z`).getTime() - days * 24 * 3600_000);
}

/**
 * HR-Home (shell): counts only, no person and no number that belongs to a person. The CEO's own record is
 * never part of HR's view (plan 4.3: "Staff master record: HR, not the CEO's"), and owner accounts are staff
 * like any other. Money never appears here.
 */
@Injectable()
export class HrOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checklists: HrChecklistService,
  ) {}

  async overview(now: Date) {
    const where = { role: { not: 'ceo' } };
    const [byStatusRole, joinedRecently] = await Promise.all([
      this.prisma.staff.groupBy({ by: ['role', 'status'], where, _count: { _all: true } }),
      this.prisma.staff.count({ where: { ...where, status: { not: 'deactivated' }, joinedOn: { gte: daysAgoDate(now, 30) } } }),
    ]);
    const dueCounts = await this.checklists.dueCounts(now);
    const istToday = new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const reminderUntil = new Date(new Date(`${istToday}T00:00:00.000Z`).getTime() + PROBATION_REMINDER_DAYS * 24 * 3600_000);
    // Not confirmed yet, probation ending within the reminder window (or already past), not deactivated, never the CEO.
    const ending = await this.prisma.staffProfile.findMany({ where: { confirmedOn: null, probationEndsOn: { not: null, lte: reminderUntil } }, select: { staffId: true } });
    const probationEnding = ending.length === 0 ? 0 : await this.prisma.staff.count({ where: { id: { in: ending.map((e) => e.staffId) }, status: { not: 'deactivated' }, role: { not: 'ceo' } } });
    // Group accident insurance: only while the company has an active policy (null hides the line).
    const policies = await this.prisma.groupInsurancePolicy.findMany({ where: { status: 'active' }, select: { renewsOn: true } });
    let insuranceRenewalDays: number | null = null;
    let insuranceNotEnrolled: number | null = null;
    if (policies.length > 0) {
      const today = new Date(`${istToday}T00:00:00.000Z`);
      const soonest = Math.min(...policies.map((p) => daysUntil(p.renewsOn, today)));
      insuranceRenewalDays = soonest <= INSURANCE_RENEWAL_REMINDER_DAYS ? soonest : null;
      const covered = await this.prisma.staffInsuranceMember.findMany({ where: { coveredTo: null, policy: { status: 'active' } }, select: { staffId: true } });
      const coveredIds = new Set(covered.map((c) => c.staffId));
      const active = await this.prisma.staff.findMany({ where: { role: { in: [...CHECKLIST_ROLES] }, status: { not: 'deactivated' } }, select: { id: true } });
      insuranceNotEnrolled = active.filter((s) => !coveredIds.has(s.id)).length;
    }
    const headcount = { active: 0, notSignedInYet: 0, deactivated: 0 };
    const byRole: Record<string, number> = {};
    for (const row of byStatusRole) {
      const n = row._count._all;
      if (row.status === 'active') headcount.active += n;
      else if (row.status === 'pending_invite') headcount.notSignedInYet += n;
      else headcount.deactivated += n;
      if (row.status !== 'deactivated') byRole[row.role] = (byRole[row.role] ?? 0) + n;
    }
    return {
      headcount,
      byRole,
      joinedLast30Days: joinedRecently,
      // The rest of HR-Home (missing documents, ESI 10-day timers, probation due, exits, final pay) fills in
      // as those pieces are built (plan sections 4.2 and 6.3); each is a count with no names.
      due: { missingDocuments: null, esiTimers: dueCounts.esiTimers, probationEnding, insuranceRenewalDays, insuranceNotEnrolled, exitsInProgress: dueCounts.exitsInProgress },
    };
  }
}
