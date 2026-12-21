import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam } from '../../common/rbac/own-team';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { NotificationService } from '../notification/notification.service';
import { notificationLink, type NotificationKind } from '../notification/notification.constants';

export type RegisterKind = 'job_seeker' | 'referral' | 'business' | 'vacancy';

/** The seniors who may save a registration on behalf of an agent (owner, 21 Dec 2026). */
export const REGISTER_FOR_AGENT_ROLES = ['ceo', 'manager', 'team_lead'] as const;

export interface RegisterActor {
  /** The JWT subject: the staff id. */
  sub: string;
  role: string;
}

/** Who a saved record belongs to. `forStaffId` is null when an agent saved it for themselves (nothing changes for them). */
export interface RegisterOwner {
  forStaffId: string | null;
  fieldAgentId: string | null;
}

const NO_OWNER: RegisterOwner = { forStaffId: null, fieldAgentId: null };

const KIND_WORD: Record<RegisterKind, string> = { job_seeker: 'job seeker', referral: 'referral partner', business: 'business', vacancy: 'vacancy' };
const BELL: Record<RegisterKind, { kind: NotificationKind; title: string }> = {
  job_seeker: { kind: 'job_seeker_assigned', title: 'New job seeker registered for you' },
  referral: { kind: 'referral_assigned', title: 'New referral partner registered for you' },
  business: { kind: 'business_assigned', title: 'New business registered for you' },
  vacancy: { kind: 'business_assigned', title: 'New vacancy added for you' },
};

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Owner, 21 Dec 2026: when the CEO, a Manager or a Team Lead registers a job seeker, a business, a
 * referral partner or a vacancy, the form asks "Who will handle this?" and saving is refused (400)
 * until an agent is picked. The picked agent becomes the registrar (the scorecard credit and the
 * follow-up); the audit row of the saving keeps who typed it. An agent's own form never carries the
 * field (400 if it does), so an agent cannot give a registration to someone else.
 */
@Injectable()
export class RegisterForAgentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  static isSenior(role: string): boolean {
    return (REGISTER_FOR_AGENT_ROLES as readonly string[]).includes(role);
  }

  /** Checks the picked agent(s) before anything is saved. */
  async resolve(actor: RegisterActor, kind: RegisterKind, input: { forStaffId?: unknown; fieldAgentId?: unknown }): Promise<RegisterOwner> {
    const forStaffId = text(input?.forStaffId);
    const fieldAgentId = text(input?.fieldAgentId);
    if (!RegisterForAgentService.isSenior(actor.role)) {
      if (forStaffId || fieldAgentId) throw new BadRequestException('Only the CEO, a Manager or a Team Lead can register for another agent');
      return NO_OWNER;
    }
    if (!forStaffId) throw new BadRequestException(`Pick who will handle this ${KIND_WORD[kind]} (forStaffId is required)`);
    if (fieldAgentId && kind !== 'business') throw new BadRequestException('A field agent can only be picked for a business');
    const inScope = await this.scopeOf(actor);
    const agent = await this.activeAgent(forStaffId, inScope);
    // A business's follow-up is a call agent; a job seeker, partner or vacancy may also be a field agent's.
    const allowed = kind === 'business' ? ['call_agent'] : ['call_agent', 'field_agent'];
    if (!allowed.includes(agent.role)) {
      throw new BadRequestException(kind === 'business' ? 'Pick a call agent to follow up this business' : 'Pick a call agent or a field agent');
    }
    let fieldAgent: string | null = null;
    if (fieldAgentId) {
      const field = await this.activeAgent(fieldAgentId, inScope);
      if (field.role !== 'field_agent') throw new BadRequestException('The shop visit goes to a field agent');
      fieldAgent = field.id;
    }
    return { forStaffId: agent.id, fieldAgentId: fieldAgent };
  }

  /** null = everyone (the CEO); else the staff ids the actor may pick from. */
  private async scopeOf(actor: RegisterActor): Promise<string[] | null> {
    if (actor.role === 'ceo') return null;
    if (actor.role === 'team_lead') return new OwnTeam(this.prisma).memberIds(actor.sub);
    return managerTreeIds(this.prisma, actor.sub);
  }

  private async activeAgent(id: string, inScope: string[] | null) {
    const row = await this.prisma.staff.findUnique({ where: { id }, select: { id: true, role: true, status: true } });
    if (!row || row.status !== 'active') throw new BadRequestException('Pick an active agent');
    if (row.role !== 'call_agent' && row.role !== 'field_agent') throw new BadRequestException('Pick a call agent or a field agent');
    if (inScope && !inScope.includes(row.id)) throw new ForbiddenException('That agent is not in your team');
    return row;
  }

  /** The agents the picker offers (active call and field agents in the actor's scope), with their roles. */
  async pickable(actor: RegisterActor) {
    if (!RegisterForAgentService.isSenior(actor.role)) throw new ForbiddenException('Only seniors register for an agent');
    const inScope = await this.scopeOf(actor);
    const rows = await this.prisma.staff.findMany({
      where: { status: 'active', role: { in: ['call_agent', 'field_agent'] }, ...(inScope ? { id: { in: inScope } } : {}) },
      select: { id: true, code: true, name: true, role: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
    return { rows };
  }

  /** After the save: one audit row ("Registered by <senior> for <agent>") and the agent's bell. Never undoes the save. */
  async afterSaved(actor: RegisterActor, kind: RegisterKind, record: { id: string; code: string; name?: string | null; city?: string | null }, owner: RegisterOwner): Promise<void> {
    if (!owner.forStaffId) return;
    const [typist, agent] = await Promise.all([
      this.prisma.staff.findUnique({ where: { id: actor.sub }, select: { name: true } }),
      this.prisma.staff.findUnique({ where: { id: owner.forStaffId }, select: { id: true, name: true, role: true } }),
    ]);
    await this.audit.log({
      actorId: actor.sub,
      action: 'record_registered_for_agent',
      entityType: kind,
      entityCode: record.code,
      after: { kind, id: record.id, forStaffId: owner.forStaffId, ...(owner.fieldAgentId ? { fieldAgentId: owner.fieldAgentId } : {}) },
      changedFields: ['registeredByStaffId'],
      reason: `Registered by ${typist?.name ?? actor.role} for ${agent?.name ?? owner.forStaffId}`,
      ...(record.city ? { city: record.city } : {}),
    });
    const receivers = [owner.forStaffId, ...(owner.fieldAgentId ? [owner.fieldAgentId] : [])];
    for (const staffId of receivers) {
      const to = staffId === owner.forStaffId ? agent : await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, name: true, role: true } });
      if (!to) continue;
      const bell = BELL[kind];
      await this.notifications
        .open({
          recipientStaffId: to.id,
          kind: bell.kind,
          title: bell.title,
          body: `${record.code}${record.name ? ` · ${record.name}` : ''} — from ${typist?.name ?? 'a senior'}`,
          link: notificationLink(to.role, bell.kind, { id: record.id }),
          subjectType: kind === 'vacancy' ? 'vacancy' : kind,
          subjectId: record.id,
          once: true,
        })
        .catch(() => undefined);
    }
  }
}
