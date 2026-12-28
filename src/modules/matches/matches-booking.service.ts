import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { OwnTeam, businessesOwnedBy, peopleOwnedBy } from '../../common/rbac/own-team';
import { seekerScope, vacancyScope } from '../ceo-portal/record-scope';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { PricingService } from '../pricing/pricing.service';
import { ConsentClock } from '../consent/consent-clock';
import { NOT_FIELD_CHECKED_WARNING, businessCandidateAccess, SIGNED_AGREEMENT } from '../business/business-candidate-access';
import { FollowUpAgent, SENIOR_BOOKING_ROLES, followUpAgentsFor } from '../vacancy/interview-follow-up-agent';
import { INTERVIEW_NOT_HAPPENING } from '../vacancy/interview-change';
import { MATCHES_ROLES } from './matches.service';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { payGateView } from '../../common/money/pay-gates';

/**
 * The Book interview box on the Matches screen (owner, 21 Dec 2026): everything the box needs in one answer, so it never
 * depends on the call-agent-only screens. The slots of the vacancy, the walk-in hours, whether the shop's first interview
 * must be at the Laboura office, the "not field-checked" warning, and (for a Team Lead, Manager or the CEO) the agents who
 * can be picked to follow up. Read-only: the booking itself is POST /interviews, whose rules do not change.
 */
@Injectable()
export class MatchesBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ReportingScopeService,
    private readonly pricing: PricingService,
    private readonly clock: ConsentClock,
    // 22 Dec 2026: switch pay_before_interview. Absent in older specs: then nothing changes.
    @Optional() private readonly payGates?: PayGateService,
  ) {}

  /** The agents a senior may pick (empty for an agent: he books for himself). */
  async followUpAgents(actor: JwtPayload): Promise<FollowUpAgent[]> {
    if (!(MATCHES_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('The Matches tab is for agents, Team Leads, Managers and the CEO');
    return followUpAgentsFor(this.prisma, { id: actor.sub, role: actor.role });
  }

  async bookOptions(actor: JwtPayload, vacancyRef: string, seekerRef: string) {
    if (!(MATCHES_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('The Matches tab is for agents, Team Leads, Managers and the CEO');
    const vacancyWhere: Prisma.VacancyWhereInput[] = [vacancyRef.startsWith('VC-') ? { code: vacancyRef } : { id: vacancyRef }];
    // 23 Dec 2026: a banned person cannot be booked (he is not found).
    const seekerWhere: Prisma.JobSeekerWhereInput[] = [seekerRef.startsWith('JS-') ? { code: seekerRef } : { id: seekerRef }, NOT_BANNED_SEEKER];
    if (actor.role === 'team_lead') {
      const team = await new OwnTeam(this.prisma).memberIds(actor.sub);
      vacancyWhere.push({ OR: [{ capturedByStaffId: { in: team } }, { business: businessesOwnedBy(team) }] });
      seekerWhere.push(peopleOwnedBy(team));
    } else if (actor.role === 'manager') {
      const tree = { staffIds: [actor.sub, ...(await this.scope.peopleUnder(actor.sub))] };
      vacancyWhere.push(vacancyScope(tree));
      seekerWhere.push(seekerScope(tree));
    }
    const [vacancy, seeker, policy] = await Promise.all([
      this.prisma.vacancy.findFirst({
        where: { AND: vacancyWhere },
        select: {
          id: true, code: true, tradeSkill: true, roleTitle: true, interviewType: true, locality: true,
          business: {
            select: {
              id: true, code: true, name: true, locality: true, runsFromHome: true, verificationStatus: true, inPersonOnboardedAt: true,
              fieldVerifiedAt: true, pausedAt: true, suspendedAt: true, suspendedUntil: true, firstHireRequired: true, firstHirePaidAt: true, firstHirePlan: true,
              autoCheckReasons: true, appCheckStatus: true, ...SIGNED_AGREEMENT,
            },
          },
        },
      }),
      this.prisma.jobSeeker.findFirst({ where: { AND: seekerWhere }, select: { id: true, code: true, name: true } }),
      this.pricing.current(),
    ]);
    if (!vacancy) throw new NotFoundException('Vacancy not found');
    if (!seeker) throw new NotFoundException('Job seeker not found');
    const now = this.clock.now();
    const slots = await this.prisma.vacancyInterviewSlot.findMany({ where: { vacancyId: vacancy.id, startsAt: { gt: now } }, orderBy: { startsAt: 'asc' }, take: 12 });
    const taken = slots.length
      ? await this.prisma.interview.groupBy({
          by: ['vacancyInterviewSlotId'],
          where: { vacancyInterviewSlotId: { in: slots.map((s) => s.id) }, status: { in: ['offered', 'confirmed'] } },
          _count: { _all: true },
        })
      : [];
    const takenBy = new Map(taken.map((t) => [t.vacancyInterviewSlotId, t._count._all]));
    const access = businessCandidateAccess(vacancy.business, now, { allowPaidNotFieldChecked: true });
    const earlier = vacancy.business.runsFromHome
      ? await this.prisma.interview.count({ where: { businessId: vacancy.business.id, status: { notIn: [...INTERVIEW_NOT_HAPPENING] } } })
      : 0;
    // Switch on: the box shows the reason and its Book button stays disabled for an unpaid job seeker (the booking itself refuses too).
    const payOn = Boolean(this.payGates && (await this.payGates.on()));
    const payGate = payGateView(payOn, payOn ? await this.payGates!.state(seeker.id) : 'full');
    return {
      payGate,
      vacancy: { id: vacancy.id, code: vacancy.code, trade: vacancy.tradeSkill, roleTitle: vacancy.roleTitle, area: vacancy.locality ?? vacancy.business.locality, business: { name: vacancy.business.name, code: vacancy.business.code } },
      jobSeeker: { id: seeker.id, code: seeker.code, firstName: seeker.name.trim().split(/\s+/)[0] ?? seeker.name },
      interviewType: vacancy.interviewType ?? 'walk_in',
      slots: slots.map((s) => ({
        id: s.id,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        placesLeft: s.capacity === null ? null : Math.max(0, s.capacity - (takenBy.get(s.id) ?? 0)),
      })),
      walkIn: { start: policy.walkInStart, end: policy.walkInEnd },
      /** At a workplace inside the owner's home the first interview is at the Laboura office or by phone. */
      firstInterviewAtOffice: vacancy.business.runsFromHome && earlier === 0,
      warning: access.allowed && access.basis === 'paid_not_field_checked' ? { code: 'NOT_FIELD_CHECKED', message: NOT_FIELD_CHECKED_WARNING } : null,
      canPickAgent: (SENIOR_BOOKING_ROLES as readonly string[]).includes(actor.role),
    };
  }
}
