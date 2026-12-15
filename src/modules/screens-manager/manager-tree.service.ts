import { isFutureJoiner } from '../staff/future-joiner';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { averageDaysToFill } from '../ceo-portal/days-to-fill';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { teamLabel } from '../ceo-portal/ceo-team.service';
import { DAY_MS, DateRange } from '../ceo-portal/ceo-common';
import { AGENT_ROLES } from './manager-common';
import { paidAndIdCheckedBy, placedBy, registeredBy, registeredThenPaidBy, sumOf } from '../target/work-credit';

export interface TreePerson {
  id: string;
  code: string;
  name: string;
  role: string;
  isIntern: boolean;
  /** Owner account (owner decision 14 Nov): in the lists, not in targets, leaderboard or attendance. */
  isOwnerAccount: boolean;
  status: string;
  /** The Team Lead this person's team belongs to (themself for a Team Lead). */
  teamLeadId: string | null;
  team: string | null;
}

export interface TreeLead {
  id: string;
  code: string;
  name: string;
  team: string;
}

export interface ManagerTree {
  manager: { id: string; code: string; name: string };
  leads: TreeLead[];
  /** Everyone under the Manager (Team Leads and agents), not deactivated. */
  people: TreePerson[];
  agents: TreePerson[];
  ids: string[];
  /**
   * Everyone except owner accounts (owner decision 14 Nov): the people who
   * carry targets, appear on leaderboards and have attendance.
   */
  trackedIds: string[];
}

/** The work counts a team (or the whole tree) produced in a period. */
export interface WorkCounts {
  registered: number;
  paid: number;
  /**
   * Of those counted in `registered` (same period, by `createdAt`), how many have since paid and
   * ID-checked — always `<= registered`. Use this (never `paid`) for a "registered → paid" rate or
   * funnel step; `paid` is its own, independent cohort (by `guaranteeStartsAt`) for progress against
   * a "paid and ID checked" target (QA BUG-MGR-02, 14 Dec 2026).
   */
  registeredAndPaid: number;
  interviewsDone: number;
  offered: number;
  placed: number;
  leftWithin30: number;
  businessesSignedUp: number;
  vacancies: number;
  vacanciesClosed: number;
  vacanciesFilled: number;
  /** Median days from a vacancy being added to the candidate's fee being paid (filled, 1 Dec). */
  daysToFill: number | null;
}

/**
 * Who a Manager looks after (Master Guide, Reporting lines: "the CEO and
 * Managers see the whole chain as a reporting tree") and the work counts
 * their people produced. Everything here is counts — never money.
 */
@Injectable()
export class ManagerTreeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
  ) {}

  async load(managerId: string): Promise<ManagerTree> {
    const [me, under] = await Promise.all([
      this.prisma.staff.findUnique({ where: { id: managerId }, select: { id: true, code: true, name: true } }),
      this.scope.peopleUnder(managerId),
    ]);
    if (!me) throw new NotFoundException('Staff account not found');
    return this.build(me, under);
  }

  /** The whole company as one tree (every Team Lead and agent), for the CEO's weekly report. */
  async company(): Promise<ManagerTree> {
    const everyone = await this.prisma.staff.findMany({
      where: { role: { in: ['team_lead', ...AGENT_ROLES] }, status: { not: 'deactivated' } },
      select: { id: true },
    });
    return this.build({ id: 'company', code: 'LABOURA', name: 'Laboura' }, everyone.map((s) => s.id));
  }

  private async build(me: { id: string; code: string; name: string }, under: string[]): Promise<ManagerTree> {
    const rows = under.length
      ? await this.prisma.staff.findMany({
          where: { id: { in: under }, status: { not: 'deactivated' } },
          select: { id: true, code: true, name: true, role: true, isIntern: true, isOwnerAccount: true, status: true, joinedOn: true, teamLeadId: true, reportsToId: true, teamName: true },
          orderBy: { name: 'asc' },
        })
      : [];
    const leadRows = rows.filter((r) => r.role === 'team_lead');
    const leadById = new Map(leadRows.map((l) => [l.id, l]));
    const leads: TreeLead[] = leadRows.map((l) => ({ id: l.id, code: l.code, name: l.name, team: teamLabel(l) as string }));
    const people: TreePerson[] = rows.map((r) => {
      const leadId = r.role === 'team_lead' ? r.id : (r.teamLeadId ?? r.reportsToId ?? null);
      const lead = leadId ? leadById.get(leadId) : undefined;
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        role: r.role,
        isIntern: r.isIntern,
        isOwnerAccount: r.isOwnerAccount,
        status: r.status,
        teamLeadId: lead ? lead.id : null,
        team: lead ? teamLabel(lead) : null,
      };
    });
    // A person whose record is made but whose joining day has not come yet stays on the People list but is not an agent
    // for targets, leaderboards or work yet.
    const notJoined = new Set(rows.filter((r) => isFutureJoiner(r)).map((r) => r.id));
    return {
      manager: me,
      leads,
      people,
      agents: people.filter((p) => AGENT_ROLES.includes(p.role) && !notJoined.has(p.id)),
      ids: people.map((p) => p.id),
      trackedIds: people.filter((p) => !p.isOwnerAccount && !notJoined.has(p.id)).map((p) => p.id),
    };
  }

  /** The person, if they are in the Manager's tree; 403 otherwise (404 when nobody has that id). */
  async person(tree: ManagerTree, staffId: string): Promise<TreePerson> {
    const found = tree.people.find((p) => p.id === staffId);
    if (found) return found;
    const exists = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Staff account not found');
    throw new ForbiddenException('A Manager sees only the people in their own teams');
  }

  /** Anyone under the Manager by the reporting line, deactivated people included (for a leaver's target). */
  isUnder(managerId: string, staffId: string): Promise<boolean> {
    return this.scope.personIsUnder(managerId, staffId);
  }

  /** Call and field agents under the Manager who were deactivated since `from` (for "Transfer target" from a leaver). */
  async leftSince(managerId: string, from: Date): Promise<Array<{ id: string; code: string; name: string; role: string }>> {
    const under = await this.scope.peopleUnder(managerId);
    if (!under.length) return [];
    return this.prisma.staff.findMany({
      where: { id: { in: under }, role: { in: AGENT_ROLES }, status: 'deactivated', isOwnerAccount: false, deactivatedAt: { gte: from } },
      select: { id: true, code: true, name: true, role: true },
      orderBy: { name: 'asc' },
    });
  }

  /** 5 Dec (Manager plan S7): everyone under the Manager who has left (deactivated), newest first, for "Left / inactive" and Reactivate. */
  async leavers(managerId: string): Promise<Array<{ id: string; code: string; name: string; role: string; isIntern: boolean; teamLeadId: string | null; reportsToId: string | null; deactivatedAt: Date | null }>> {
    const under = await this.scope.peopleUnder(managerId);
    if (!under.length) return [];
    return this.prisma.staff.findMany({
      where: { id: { in: under }, role: { in: ['team_lead', ...AGENT_ROLES] }, status: 'deactivated' },
      select: { id: true, code: true, name: true, role: true, isIntern: true, teamLeadId: true, reportsToId: true, deactivatedAt: true },
      orderBy: { deactivatedAt: 'desc' },
      take: 200,
    });
  }

  /** Ids of a team: the Team Lead and their agents. */
  teamIds(tree: ManagerTree, leadId: string): string[] {
    return tree.people.filter((p) => p.teamLeadId === leadId).map((p) => p.id);
  }

  /** A team's ids without owner accounts: for targets, progress against them and attendance. */
  trackedTeamIds(tree: ManagerTree, leadId: string): string[] {
    return tree.people.filter((p) => p.teamLeadId === leadId && !p.isOwnerAccount).map((p) => p.id);
  }

  /** Agents who carry targets and appear on leaderboards: owner accounts left out. */
  targetAgents(tree: ManagerTree): TreePerson[] {
    return tree.agents.filter((a) => !a.isOwnerAccount);
  }

  /**
   * Placements credited to these people: the one agent who closed it (5 Dec, Manager plan S5: no
   * longer also the agent who registered the job seeker, so one placement never counts twice).
   */
  private placementOwner(ids: string[]): Prisma.PlacementWhereInput {
    return { createdByStaffId: { in: ids } };
  }

  async counts(ids: string[], range: DateRange): Promise<WorkCounts> {
    if (!ids.length) {
      return { registered: 0, paid: 0, registeredAndPaid: 0, interviewsDone: 0, offered: 0, placed: 0, leftWithin30: 0, businessesSignedUp: 0, vacancies: 0, vacanciesClosed: 0, vacanciesFilled: 0, daysToFill: null };
    }
    const r = { gte: range.from, lte: range.to };
    const owner = this.placementOwner(ids);
    // 5 Dec (Manager plan S1/S5/S6, work-credit.ts): the agent targets' rules everywhere —
    // registered and "paid and ID checked" for the agent each job seeker belongs to (assigned, else
    // who registered him; assisted app sign-ups), placed = joined and fee paid, once, for who closed it.
    const [registered, paid, registeredAndPaid, interviewsDone, offered, placed, leavers, signed, vacancies, closed, selected] = await Promise.all([
      registeredBy(this.prisma, ids, range.from, range.to).then(sumOf),
      paidAndIdCheckedBy(this.prisma, ids, range.from, range.to).then(sumOf),
      registeredThenPaidBy(this.prisma, ids, range.from, range.to).then(sumOf),
      this.prisma.interview.count({ where: { proposedByStaffId: { in: ids }, slotStartsAt: r, status: 'completed' } }),
      this.prisma.interview.count({ where: { proposedByStaffId: { in: ids }, resultRecordedAt: r, result: 'selected' } }),
      placedBy(this.prisma, ids, range.from, range.to).then(sumOf),
      this.prisma.placement.findMany({ where: { AND: [owner, { dropoutReportedAt: r, joinedDate: { not: null } }] }, select: { joinedDate: true, dropoutReportedAt: true } }),
      this.prisma.businessAgreement.findMany({
        where: { signedAt: r, business: { OR: [{ accountAgentId: { in: ids } }, { leadCreatedByStaffId: { in: ids } }] } },
        distinct: ['businessId'],
        select: { businessId: true },
      }),
      this.prisma.vacancy.count({ where: { capturedByStaffId: { in: ids }, createdAt: r } }),
      this.prisma.vacancy.count({ where: { capturedByStaffId: { in: ids }, status: 'cancelled', updatedAt: r } }),
      // 1 Dec (owner): an opening is filled once the fee is paid.
      this.prisma.placement.findMany({ where: { AND: [owner, { paidAt: r, status: { notIn: ['cancelled'] } }] }, select: { paidAt: true, vacancyId: true, vacancy: { select: { createdAt: true } } } }),
    ]);
    const leftWithin30 = leavers.filter(
      (p) => p.joinedDate && p.dropoutReportedAt && p.dropoutReportedAt.getTime() - p.joinedDate.getTime() <= 30 * DAY_MS,
    ).length;
    // 5 Dec (browser test N2): one rule with Vacancies' "Fill rate": an opening is filled when its
    // placement fee is paid in the period (1 Dec owner rule); closed = filled + vacancies cancelled.
    // A vacancy's own status rarely becomes "filled", so Home showed "—" while Vacancies said 100%.
    const filled = selected.length;
    const cancelled = closed;
    // One "time to fill" for the Manager and the CEO (CEO check 5 Dec 2026, days-to-fill.ts).
    const daysToFill = await averageDaysToFill(this.prisma, selected);
    return {
      registered,
      paid,
      registeredAndPaid,
      interviewsDone,
      offered,
      placed,
      leftWithin30,
      businessesSignedUp: signed.length,
      vacancies,
      vacanciesClosed: filled + cancelled,
      vacanciesFilled: filled,
      daysToFill,
    };
  }
}
