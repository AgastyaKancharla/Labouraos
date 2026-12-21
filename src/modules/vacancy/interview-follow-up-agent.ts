import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam } from '../../common/rbac/own-team';
import { ReportingScopeService } from '../staff/reporting-scope.service';

/** Roles that book for themselves only. A senior may book for one of these (owner, 21 Dec 2026, decision 7). */
export const FOLLOW_UP_AGENT_ROLES = ['call_agent', 'field_agent'] as const;
export const SENIOR_BOOKING_ROLES = ['team_lead', 'manager', 'ceo'] as const;

export interface FollowUpAgent {
  id: string;
  code: string;
  name: string;
  role: string;
}

/**
 * The agents a senior may pick as "Agent who follows up" in the booking box: active call agents and field agents in the
 * senior's own scope (a Team Lead his team, a Manager his reporting tree, the CEO everyone). The agent picked becomes
 * the interview's `proposedByStaffId`, so he gets the credit, the follow-up calls and the reminders.
 */
export async function followUpAgentsFor(prisma: PrismaService, actor: { id: string; role: string }): Promise<FollowUpAgent[]> {
  if (!(SENIOR_BOOKING_ROLES as readonly string[]).includes(actor.role)) return [];
  const where: { role: { in: string[] }; status: string; id?: { in: string[] } } = { role: { in: [...FOLLOW_UP_AGENT_ROLES] }, status: 'active' };
  if (actor.role === 'team_lead') where.id = { in: await new OwnTeam(prisma).memberIds(actor.id) };
  else if (actor.role === 'manager') where.id = { in: await new ReportingScopeService(prisma).peopleUnder(actor.id) };
  return prisma.staff.findMany({ where, select: { id: true, code: true, name: true, role: true }, orderBy: { name: 'asc' } });
}

/**
 * Who the interview is booked for. Agents book for themselves and may not name anyone else. A Team Lead, Manager or the CEO
 * may name an active call or field agent inside their own scope; the server checks it, never the picker.
 */
export async function resolveFollowUpAgent(
  prisma: PrismaService,
  actor: { id: string; role: string },
  onBehalfOfStaffId: string | undefined,
): Promise<{ id: string; role: string; code: string; name: string } | null> {
  if (!onBehalfOfStaffId) return null;
  if (!(SENIOR_BOOKING_ROLES as readonly string[]).includes(actor.role)) {
    throw new ForbiddenException('Only a Team Lead, Manager or the CEO can book an interview for another agent');
  }
  const allowed = await followUpAgentsFor(prisma, actor);
  const agent = allowed.find((a) => a.id === onBehalfOfStaffId);
  if (!agent) throw new BadRequestException('Pick an active call or field agent from your own team');
  return agent;
}
