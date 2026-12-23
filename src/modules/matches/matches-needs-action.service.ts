import { ForbiddenException, Injectable } from '@nestjs/common';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { OwnTeam, businessesOwnedBy, peopleOwnedBy } from '../../common/rbac/own-team';
import { businessScope, seekerScope } from '../ceo-portal/record-scope';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { MATCHES_ROLES } from './matches.service';
import { POOL_VACANCY_STATUSES } from './match-preview.rules';

/** A paid job seeker: the ₹499 is in (active, or paid and waiting for the ID check), as in guarantee-start.ts. */
const PAID_SEEKER_STATUSES = ['active', 'paid_waiting_id'];
const LIST_MAX = 100;

/**
 * "Paid, needs action" tab of Matches (owner, 21 Dec 2026): people who already paid us but cannot be matched yet because a
 * detail is missing, so staff can fill it in quickly. Two lists, read-only, rule-based (no score, no AI):
 *  - businesses that paid the ₹499 first hire but have no live vacancy (or only vacancies without salary or location);
 *  - job seekers who paid the ₹499 but have no trade, location, travel distance, shift, date of birth or expected salary.
 * Who sees what is the Matches scope: agents city-wide, a Team Lead his team's records, a Manager his tree plus unowned
 * records, the CEO everything. No phone number and no amount in the answer.
 */
@Injectable()
export class MatchesNeedsActionService {
  constructor(private readonly prisma: PrismaService, private readonly scope: ReportingScopeService) {}

  async list(actor: JwtPayload) {
    if (!(MATCHES_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('The Matches tab is for agents, Team Leads, Managers and the CEO');
    const businessWhere: Prisma.BusinessWhereInput[] = [{ firstHirePaidAt: { not: null }, anonymisedAt: null, verificationStatus: { not: 'rejected' } }];
    const seekerWhere: Prisma.JobSeekerWhereInput[] = [NOT_BANNED_SEEKER, {
      status: { in: PAID_SEEKER_STATUSES },
      anonymisedAt: null,
      OR: [
        { trades: { none: {} } },
        { latitude: null, preferredLocalities: { isEmpty: true } },
        { travelDistanceKm: null },
        { shiftPreference: null },
        { dateOfBirth: null },
        { minSalary: { lte: 0 } },
      ],
    }];
    if (actor.role === 'team_lead') {
      const team = await new OwnTeam(this.prisma).memberIds(actor.sub);
      businessWhere.push(businessesOwnedBy(team));
      seekerWhere.push(peopleOwnedBy(team));
    } else if (actor.role === 'manager') {
      const tree = { staffIds: [actor.sub, ...(await this.scope.peopleUnder(actor.sub))] };
      businessWhere.push(businessScope(tree));
      seekerWhere.push(seekerScope(tree));
    }
    const [businesses, seekers] = await Promise.all([
      this.prisma.business.findMany({
        where: { AND: businessWhere },
        select: {
          id: true, code: true, name: true, locality: true, firstHirePaidAt: true,
          vacancies: { where: { status: { in: [...POOL_VACANCY_STATUSES] } }, select: { salaryMinPaise: true, latitude: true, longitude: true } },
        },
        orderBy: { firstHirePaidAt: 'desc' },
        take: LIST_MAX * 3,
      }),
      this.prisma.jobSeeker.findMany({
        where: { AND: seekerWhere },
        select: {
          id: true, code: true, name: true, locality: true, status: true, latitude: true, preferredLocalities: true, travelDistanceKm: true,
          shiftPreference: true, dateOfBirth: true, minSalary: true, trades: { select: { trade: true, isPrimary: true } },
        },
        orderBy: { paymentReceivedAt: 'desc' },
        take: LIST_MAX,
      }),
    ]);
    const businessRows = businesses.flatMap((b) => {
      const needs = businessNeeds(b.vacancies);
      if (needs.length === 0) return [];
      return [{ id: b.id, code: b.code, name: b.name, area: b.locality, needs, nextStep: b.vacancies.length === 0 ? 'Add vacancy' : 'Fix vacancy' }];
    }).slice(0, LIST_MAX);
    const seekerRows = seekers.map((s) => ({
      id: s.id,
      code: s.code,
      firstName: s.name.trim().split(/\s+/)[0] ?? s.name,
      trade: (s.trades.find((t) => t.isPrimary) ?? s.trades[0])?.trade ?? null,
      area: s.locality,
      needs: seekerNeeds(s),
      nextStep: 'Fill missing details',
    }));
    return {
      summary: { businesses: businessRows.length, jobSeekers: seekerRows.length },
      businesses: businessRows,
      jobSeekers: seekerRows,
    };
  }
}

/** What a paid business still needs before candidates can be matched to it (empty = nothing to do). */
export function businessNeeds(vacancies: Array<{ salaryMinPaise: number | null; latitude: number | null; longitude: number | null }>): string[] {
  if (vacancies.length === 0) return ['No vacancy yet'];
  // One complete vacancy is enough: the business is matched through it.
  if (vacancies.some((v) => v.salaryMinPaise !== null && v.latitude !== null && v.longitude !== null)) return [];
  const needs: string[] = [];
  if (vacancies.every((v) => v.salaryMinPaise === null)) needs.push('Vacancy salary');
  if (vacancies.every((v) => v.latitude === null || v.longitude === null)) needs.push('Vacancy location');
  return needs.length ? needs : ['Vacancy details'];
}

export function seekerNeeds(s: {
  trades: unknown[];
  latitude: number | null;
  preferredLocalities: string[];
  travelDistanceKm: number | null;
  shiftPreference: string | null;
  dateOfBirth: Date | null;
  minSalary: number;
}): string[] {
  const needs: string[] = [];
  if (s.trades.length === 0) needs.push('Trade');
  if (s.latitude === null && s.preferredLocalities.length === 0) needs.push('Location');
  if (s.travelDistanceKm === null) needs.push('Travel distance');
  if (!s.shiftPreference) needs.push('Shift');
  if (!s.dateOfBirth) needs.push('Date of birth');
  if (!(s.minSalary > 0)) needs.push('Expected salary');
  return needs;
}
