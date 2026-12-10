import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { POSH_COMMITTEE_ROLES } from './hr-case-limits';

/**
 * The POSH case log opens only for the CEO and for staff the CEO flagged as Internal Committee members
 * (`Staff.poshCommittee`). The role list on the route says which roles can be flagged at all; this guard
 * reads the flag from the database on every request (never from the token, which can be hours old), so
 * removing a member takes effect at once. A signed-in HR person who is not flagged is refused here.
 */
@Injectable()
export class PoshCommitteeGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: JwtPayload }>();
    const userId = request.user?.sub;
    if (!userId) throw new UnauthorizedException('Authentication required');
    const staff = await this.prisma.staff.findUnique({ where: { id: userId }, select: { role: true, status: true, poshCommittee: true } });
    const allowed = Boolean(staff) && staff?.status === 'active' && (staff.role === 'ceo' || (staff.poshCommittee && POSH_COMMITTEE_ROLES.includes(staff.role)));
    if (!allowed) throw new ForbiddenException('The POSH case log is open to the CEO and the Internal Committee only');
    return true;
  }
}
