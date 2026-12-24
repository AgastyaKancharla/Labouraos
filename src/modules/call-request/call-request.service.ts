import { Injectable } from '@nestjs/common';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { shownNumber } from '../../common/phone/shown-number';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { WhatsAppInboxService } from '../whatsapp-inbox/whatsapp-inbox.service';
import { LeadCallService } from '../whatsapp-inbox/lead-call.service';
import { callLaneOf } from '../screens-call-agent/call-lane-scope';
import { CALL_LANE_MATCHMAKER } from '../staff/call-lane';
import { OpenRequest, openCallRequests } from './call-request.reach';
import { clipChatLine, requestNote, stageWords } from './call-request.rules';

export interface CallRequestActor {
  id: string;
  role: string;
}

/** Who may press "Ask call team to ring" and read the list: the people who work the chats and the calls. */
export const CALL_REQUEST_ROLES: readonly string[] = ['call_agent', 'team_lead', 'manager', 'ceo'];

type Kind = 'job_seeker' | 'business' | 'referral';

/**
 * "Ask call team to ring" (owner, 22 Dec 2026). From tomorrow the chats are handled by the CEO and one call agent while the
 * call agents take calls: when a chat says "please call me" the handler hands the person to the call team in one press.
 * Nothing is ever sent to the person (no WhatsApp, no SMS). One open request per chat; a second press changes nothing.
 */
@Injectable()
export class CallRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inbox: WhatsAppInboxService,
    private readonly leadCalls: LeadCallService,
    private readonly scope: ReportingScopeService,
  ) {}

  /** The press. Same sight of the chat as opening it; idempotent while a request for the chat is open. */
  async ask(actor: CallRequestActor, conversationId: unknown): Promise<{ id: string; alreadyAsked: boolean; requestedAt: string }> {
    if (!CALL_REQUEST_ROLES.includes(actor.role)) throw new ForbiddenException('Not allowed');
    if (typeof conversationId !== 'string' || !conversationId || conversationId.length > 64) throw new BadRequestException('conversationId is required');
    const conversation = await this.inbox.visibleConversation(actor, conversationId);
    const asker = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { name: true } });
    const last = await this.prisma.whatsAppMessage.findFirst({
      where: { conversationId: conversation.id, direction: 'in', body: { not: null }, NOT: { body: '' } },
      orderBy: { createdAt: 'desc' },
      select: { body: true },
    });
    const line = last?.body ?? conversation.lastMessagePreview;
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      // Two presses at once: the second waits here and then finds the first one's request.
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`call-request:${conversation.id}`}))`);
      const open = await tx.callRequest.findFirst({ where: { conversationId: conversation.id, status: 'open' }, select: { id: true, requestedAt: true } });
      if (open) return { id: open.id, alreadyAsked: true, requestedAt: open.requestedAt };
      const created = await tx.callRequest.create({
        data: {
          conversationId: conversation.id,
          phone: conversation.phone,
          subjectType: conversation.subjectType,
          subjectId: conversation.subjectId,
          note: requestNote(asker?.name ?? 'Staff', line),
          requestedByStaffId: actor.id,
          requestedAt: now,
          status: 'open',
        },
        select: { id: true, requestedAt: true },
      });
      // The existing "Wants a call" flag shows on the chat too (it goes when someone calls from the chat or closes it).
      if (!conversation.urgentAt) await tx.whatsAppConversation.updateMany({ where: { id: conversation.id, urgentAt: null }, data: { urgentAt: now } });
      return { id: created.id, alreadyAsked: false, requestedAt: created.requestedAt };
    });
    if (!result.alreadyAsked) {
      // Who pressed and when, on the chat's trail. No chat text and no number go into the audit log.
      await this.audit.log({
        actorId: actor.id,
        action: 'call_request.asked',
        entityType: 'whatsapp_conversation',
        entityCode: conversation.id,
        after: { callRequestId: result.id, linkedRecord: conversation.subjectType && conversation.subjectId ? `${conversation.subjectType}:${conversation.subjectId}` : null },
        reason: 'Asked the call team to ring this person',
      });
    }
    return { id: result.id, alreadyAsked: result.alreadyAsked, requestedAt: result.requestedAt.toISOString() };
  }

  /** The people each role may see requests of: the call agents see the pile; seniors the chats and askers in their scope. */
  private async scopeWhere(actor: CallRequestActor): Promise<Prisma.CallRequestWhereInput | null> {
    if (actor.role === 'call_agent' || actor.role === 'ceo') return null;
    const team = [actor.id, ...(await this.scope.peopleUnder(actor.id))];
    if (actor.role === 'manager') {
      const owners = await this.prisma.staff.findMany({ where: { isOwnerAccount: true }, select: { id: true } });
      for (const o of owners) if (!team.includes(o.id)) team.push(o.id);
    }
    const chats = await this.prisma.whatsAppConversation.findMany({ where: { OR: [{ assignedStaffId: null }, { assignedStaffId: { in: team } }] }, select: { id: true }, take: 5000 });
    return { OR: [{ requestedByStaffId: { in: team } }, { conversationId: { in: chats.map((c) => c.id) } }] };
  }

  /** People asked-to-ring and not yet reached, newest first. No rupee totals; numbers as office staff read them. */
  async list(actor: CallRequestActor, now: Date = new Date()) {
    if (!CALL_REQUEST_ROLES.includes(actor.role)) throw new ForbiddenException('Not allowed');
    const open = await openCallRequests(this.prisma, now);
    if (open.length === 0) return { total: 0, rows: [] };
    const scoped = await this.scopeWhere(actor);
    const allowed = scoped ? new Set((await this.prisma.callRequest.findMany({ where: { AND: [{ id: { in: open.map((o) => o.id) } }, scoped] }, select: { id: true } })).map((r) => r.id)) : null;
    let visible = allowed ? open.filter((o) => allowed.has(o.id)) : open;
    // A matchmaker works businesses: the job seeker side is not his (as in his queue).
    if (actor.role === 'call_agent' && (await callLaneOf(this.prisma, actor.id)) === CALL_LANE_MATCHMAKER) visible = visible.filter((o) => o.subjectType !== 'job_seeker');
    const newest = [...visible].sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime());
    const subjects = await this.subjectsOf(newest);
    const [askers, chats, lastLines] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: [...new Set(newest.map((r) => r.requestedByStaffId))] } }, select: { id: true, name: true } }),
      this.prisma.whatsAppConversation.findMany({ where: { id: { in: newest.map((r) => r.conversationId) } }, select: { id: true, profileName: true, lastMessageAt: true, lastMessagePreview: true } }),
      this.lastInboundLines(newest.map((r) => r.conversationId)),
    ]);
    const askerName = new Map(askers.map((a) => [a.id, a.name]));
    const chat = new Map(chats.map((c) => [c.id, c]));
    const rows = newest.map((r) => {
      const subject = r.subjectType && r.subjectId ? subjects.get(`${r.subjectType}:${r.subjectId}`) ?? null : null;
      const c = chat.get(r.conversationId);
      return {
        id: r.id,
        conversationId: r.conversationId,
        subjectType: subject ? subject.type : null,
        subjectId: subject ? subject.id : null,
        code: subject?.code ?? null,
        name: subject?.name ?? (c?.profileName ? `${c.profileName} (new)` : 'New person'),
        stage: stageWords(subject ? { type: subject.type, paid: subject.paid, status: subject.status } : null),
        maskedPhone: shownNumber(r.phone),
        note: r.note,
        askedBy: { id: r.requestedByStaffId, name: askerName.get(r.requestedByStaffId) ?? 'Staff' },
        requestedAt: r.requestedAt.toISOString(),
        waitingMinutes: Math.max(0, Math.floor((now.getTime() - r.requestedAt.getTime()) / 60_000)),
        rings: r.rings,
        lastChatLine: clipChatLine(lastLines.get(r.conversationId) ?? c?.lastMessagePreview ?? ''),
        lastContactAt: c?.lastMessageAt?.toISOString() ?? null,
      };
    });
    return { total: rows.length, rows };
  }

  /** "Call": the chat's number, through the same checks as the Call tab's dial pad (a person on a record is called through the record). */
  async call(actor: CallRequestActor, id: unknown, now: Date = new Date()) {
    if (!CALL_REQUEST_ROLES.includes(actor.role)) throw new ForbiddenException('Not allowed');
    if (typeof id !== 'string' || !id || id.length > 64) throw new NotFoundException('Request not found');
    const shown = await this.list(actor, now);
    const row = shown.rows.find((r) => r.id === id);
    if (!row) throw new NotFoundException('Request not found');
    const request = await this.prisma.callRequest.findUnique({ where: { id }, select: { phone: true } });
    if (!request) throw new NotFoundException('Request not found');
    return this.leadCalls.dialNumber(actor, request.phone, now);
  }

  private async lastInboundLines(conversationIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const conversationId of conversationIds) {
      const m = await this.prisma.whatsAppMessage.findFirst({ where: { conversationId, direction: 'in', body: { not: null }, NOT: { body: '' } }, orderBy: { createdAt: 'desc' }, select: { body: true } });
      if (m?.body) out.set(conversationId, m.body);
    }
    return out;
  }

  private async subjectsOf(rows: OpenRequest[]) {
    const out = new Map<string, { type: Kind; id: string; code: string; name: string; paid: boolean; status?: string }>();
    const ids = (type: string) => [...new Set(rows.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId!))];
    const [seekers, businesses, partners] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { id: { in: ids('job_seeker') } }, select: { id: true, code: true, name: true, status: true, paymentReceivedAt: true } }),
      this.prisma.business.findMany({ where: { id: { in: ids('business') } }, select: { id: true, code: true, name: true } }),
      this.prisma.referral.findMany({ where: { id: { in: ids('referral') } }, select: { id: true, code: true, name: true } }),
    ]);
    for (const s of seekers) out.set(`job_seeker:${s.id}`, { type: 'job_seeker', id: s.id, code: s.code, name: s.name, paid: Boolean(s.paymentReceivedAt), status: s.status });
    for (const b of businesses) out.set(`business:${b.id}`, { type: 'business', id: b.id, code: b.code, name: b.name, paid: false });
    for (const p of partners) out.set(`referral:${p.id}`, { type: 'referral', id: p.id, code: p.code, name: p.name, paid: false });
    return out;
  }
}
