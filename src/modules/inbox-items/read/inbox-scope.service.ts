import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InboxItem, Prisma } from '@prisma/client';
import { codedError } from '../../../common/http/coded-error';
import { HttpStatus } from '@nestjs/common';
import { OwnTeam } from '../../../common/rbac/own-team';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../../common/runtime-switch/runtime-switch.service';
import { ReportingScopeService } from '../../staff/reporting-scope.service';

export interface InboxActor {
  id: string;
  role: string;
}

/** The roles that may use the Inbox screen. HR, Finance, field agents and the quality auditor never do. */
export const INBOX_ROLES = ['call_agent', 'team_lead', 'manager', 'ceo'] as const;

export interface InboxScope {
  /** Staff ids whose items the viewer sees as "theirs to watch" (null = everyone: the CEO). */
  ownerIds: string[] | null;
}

/**
 * Who sees which Inbox item (owner plan, "Scope"): a call agent his own and the pile (nobody's); a Team Lead the own team's
 * and the pile; a Manager the own tree's and the pile; the CEO all. Same people as the WhatsApp tab already uses.
 */
@Injectable()
export class InboxScopeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reporting: ReportingScopeService,
    private readonly switches: RuntimeSwitchService,
  ) {}

  /** The switch, for this person: refused (403 INBOX_OFF) while the Inbox screen is not on for their staff code. */
  async assertScreenOn(actor: InboxActor): Promise<void> {
    if (!(INBOX_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('Not allowed');
    const staff = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { code: true } });
    if (!staff || !(await this.switches.inboxScreenFor(staff.code))) {
      throw codedError(HttpStatus.FORBIDDEN, 'INBOX_OFF', 'The Inbox screen is not on for you.');
    }
  }

  async scopeOf(actor: InboxActor): Promise<InboxScope> {
    if (actor.role === 'call_agent') return { ownerIds: [actor.id] };
    if (actor.role === 'ceo') return { ownerIds: null };
    if (actor.role === 'team_lead') return { ownerIds: await new OwnTeam(this.prisma).memberIds(actor.id) };
    if (actor.role === 'manager') {
      const ids = new Set<string>([actor.id, ...(await this.reporting.peopleUnder(actor.id))]);
      // Owner accounts (an owner's own call agent login) are a Manager's to see, like in the WhatsApp tab.
      for (const o of await this.prisma.staff.findMany({ where: { isOwnerAccount: true }, select: { id: true } })) ids.add(o.id);
      return { ownerIds: [...ids] };
    }
    throw new ForbiddenException('Not allowed');
  }

  /** Items the viewer may open: in scope, or nobody's. */
  visibleWhere(scope: InboxScope): Prisma.InboxItemWhereInput {
    if (scope.ownerIds === null) return {};
    return { OR: [{ ownerStaffId: null }, { ownerStaffId: { in: scope.ownerIds } }] };
  }

  /** Items owned by someone in scope (to do, waiting, done). `staffId` narrows it to one person inside the scope. */
  mineWhere(scope: InboxScope, staffId?: string): Prisma.InboxItemWhereInput {
    if (staffId) return { ownerStaffId: staffId };
    return scope.ownerIds === null ? { ownerStaffId: { not: null } } : { ownerStaffId: { in: scope.ownerIds } };
  }

  /** A `staffId` filter must be inside the viewer's scope; otherwise it is a 404 (never says who exists). */
  checkStaffFilter(scope: InboxScope, staffId: string | undefined): void {
    if (!staffId) return;
    if (scope.ownerIds === null) return;
    if (!scope.ownerIds.includes(staffId)) throw new NotFoundException('Not found');
  }

  async loadVisible(actor: InboxActor, id: string): Promise<InboxItem> {
    const scope = await this.scopeOf(actor);
    const item =
      typeof id === 'string' && id.length <= 64
        ? await this.prisma.inboxItem.findFirst({ where: { AND: [{ id }, this.visibleWhere(scope)] } })
        : null;
    if (!item) throw new NotFoundException('Not found');
    return item;
  }
}
