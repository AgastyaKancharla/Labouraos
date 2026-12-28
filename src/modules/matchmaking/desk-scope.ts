import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam, businessesOwnedBy, peopleOwnedBy } from '../../common/rbac/own-team';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { businessScope, interviewScope, seekerScope, vacancyScope } from '../ceo-portal/record-scope';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { DESK_ROLES } from './matchmaking.types';

/** Who sees what on the desk, the same as the Matches tab: agents city-wide, a Team Lead his team, a Manager his tree, the CEO all. */
export interface DeskScope {
  seeker: Prisma.JobSeekerWhereInput;
  business: Prisma.BusinessWhereInput;
  vacancy: Prisma.VacancyWhereInput;
  interview: Prisma.InterviewWhereInput;
}

export async function deskScope(prisma: PrismaService, reporting: ReportingScopeService, actor: JwtPayload): Promise<DeskScope> {
  if (!(DESK_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('The matchmaker desk is for agents, Team Leads, Managers and the CEO');
  let scope: DeskScope = { seeker: {}, business: {}, vacancy: {}, interview: {} };
  if (actor.role === 'team_lead') {
    const team = await new OwnTeam(prisma).memberIds(actor.sub);
    scope = {
      seeker: peopleOwnedBy(team),
      business: businessesOwnedBy(team),
      vacancy: { OR: [{ capturedByStaffId: { in: team } }, { business: businessesOwnedBy(team) }] },
      interview: { OR: [{ jobSeeker: peopleOwnedBy(team) }, { business: businessesOwnedBy(team) }] },
    };
  } else if (actor.role === 'manager') {
    const tree = { staffIds: [actor.sub, ...(await reporting.peopleUnder(actor.sub))] };
    scope = { seeker: seekerScope(tree), business: businessScope(tree), vacancy: vacancyScope(tree), interview: interviewScope(tree) };
  }
  return { ...scope, seeker: { AND: [scope.seeker, NOT_BANNED_SEEKER] } };
}
