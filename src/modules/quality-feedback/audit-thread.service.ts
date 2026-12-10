import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam } from '../../common/rbac/own-team';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QualitySettings, containsPhoneNumber, maskPhonesInText } from '../screens-team-lead/quality';
import { loadQualitySettings } from '../screens-team-lead/quality-settings';
import { QualityBellsService } from './quality-bells.service';

const DAY_MS = 24 * 3600 * 1000;
export const THREAD_MAX_CHARS = 500;
/** A review in one of these states keeps the audit's chat open until it is decided. */
const OPEN_REVIEW = ['open', 'with_manager'];
const AGENT_ROLES = ['call_agent', 'field_agent', 'team_lead'];

export interface ThreadViewer {
  id: string;
  role: string;
}
export type ThreadSide = 'agent' | 'team_lead' | 'auditor' | 'manager' | 'ceo';

interface ThreadAudit {
  id: string;
  callRecordId: string;
  staffId: string;
  sharedAt: Date | null;
  createdAt: Date;
  review: { status: string } | null;
}

/**
 * The chat on one audit (audit feedback to agents, 9 Dec 2026 plan, PR 3b): one thread per audit, with or without a
 * review. The agent, his Team Lead, every auditor of that call, the Manager of his tree and the CEO may read and post;
 * everyone else gets 404 (an agent never sees another agent's audit or chat). Messages are 1 to 500 characters with no
 * phone number, cannot be edited or deleted, and each one is audit-logged by id and length only (never the text). The
 * chat takes messages for `qualityThreadOpenDays` after the audit was shared (a CEO setting, worked out on every
 * request, so a change applies at once), and longer while a review of it is open; after that it is read-only (409
 * THREAD_CLOSED). A post rings the other participants with one bell per person per audit, without the text.
 */
@Injectable()
export class AuditThreadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly audit: AuditService,
    private readonly bells: QualityBellsService,
  ) {}

  // ------------------------------------------------------------ who may see the thread

  /**
   * The audit and the viewer's place in it, or 404 (an unknown audit, someone else's, and one he has no part in look
   * the same). `asAgent` is the agent's own door (`/me/quality`): the audit must be his and already shared.
   */
  async access(viewer: ThreadViewer, auditId: string, asAgent: boolean, now: Date): Promise<{ audit: ThreadAudit; side: ThreadSide }> {
    const notYours = new NotFoundException('That review is not available to you');
    const audit = await this.prisma.callQualityScore.findUnique({
      where: { id: auditId },
      select: { id: true, callRecordId: true, staffId: true, sharedAt: true, createdAt: true, review: { select: { status: true } } },
    });
    if (!audit) throw notYours;
    if (asAgent) {
      if (audit.staffId !== viewer.id || !AGENT_ROLES.includes(viewer.role) || !audit.sharedAt || audit.sharedAt.getTime() > now.getTime()) throw notYours;
      return { audit, side: 'agent' };
    }
    if (audit.staffId === viewer.id) throw notYours; // his own audit is read through /me/quality
    if (viewer.role === 'ceo') return { audit, side: 'ceo' };
    if (viewer.role === 'team_lead') {
      if (await new OwnTeam(this.prisma).includes(viewer.id, audit.staffId)) return { audit, side: 'team_lead' };
    } else if (viewer.role === 'manager') {
      const tree = await managerTreeIds(this.prisma, viewer.id);
      if (tree.includes(audit.staffId)) return { audit, side: 'manager' };
    } else if (viewer.role !== 'quality_auditor') {
      throw notYours;
    }
    // An auditor of that same call may follow it up (a Manager or Team Lead who wrote one of the call's audits).
    const wrote = await this.prisma.callQualityScore.findFirst({ where: { callRecordId: audit.callRecordId, scoredByStaffId: viewer.id }, select: { id: true } });
    if (wrote) return { audit, side: 'auditor' };
    // The person who decides the review of it (the Manager's Quality Auditor on a Team Lead's audit) joins its chat.
    const deciding = await this.prisma.callQualityReview.findFirst({ where: { callQualityScoreId: audit.id, OR: [{ deciderStaffId: viewer.id }, { managerStaffId: viewer.id }] }, select: { id: true } });
    if (deciding) return { audit, side: 'auditor' };
    throw notYours;
  }

  /** When the chat closes. `openUntil` counts from `sharedAt` (an old audit never shared counts from its date). */
  windowOf(audit: Pick<ThreadAudit, 'sharedAt' | 'createdAt' | 'review'>, settings: QualitySettings, now: Date) {
    const openUntil = new Date((audit.sharedAt ?? audit.createdAt).getTime() + settings.threadOpenDays * DAY_MS);
    const heldOpenByReview = audit.review !== null && OPEN_REVIEW.includes(audit.review.status);
    return { openUntil, heldOpenByReview, open: now.getTime() < openUntil.getTime() || heldOpenByReview };
  }

  // ------------------------------------------------------------ reading

  /** Unread messages (written by someone else after he last opened the chat) for each audit in `auditIds`. */
  async unreadFor(staffId: string, auditIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (auditIds.length === 0) return out;
    const [messages, reads] = await Promise.all([
      this.prisma.callQualityAuditMessage.findMany({ where: { callQualityScoreId: { in: auditIds }, authorStaffId: { not: staffId } }, select: { callQualityScoreId: true, createdAt: true } }),
      this.prisma.callQualityThreadRead.findMany({ where: { staffId, callQualityScoreId: { in: auditIds } }, select: { callQualityScoreId: true, lastReadAt: true } }),
    ]);
    const readAt = new Map(reads.map((r) => [r.callQualityScoreId, r.lastReadAt]));
    for (const m of messages) {
      const last = readAt.get(m.callQualityScoreId);
      if (!last || m.createdAt.getTime() > last.getTime()) out.set(m.callQualityScoreId, (out.get(m.callQualityScoreId) ?? 0) + 1);
    }
    return out;
  }

  /** The thread as the viewer reads it. Opening it marks it read for him and clears his message bell. */
  async view(viewer: ThreadViewer, audit: ThreadAudit, now: Date, markRead = true) {
    const settings = await loadQualitySettings(this.prisma, now);
    const window = this.windowOf(audit, settings, now);
    const rows = await this.prisma.callQualityAuditMessage.findMany({ where: { callQualityScoreId: audit.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const unread = (await this.unreadFor(viewer.id, [audit.id])).get(audit.id) ?? 0;
    const authors = rows.length ? await this.prisma.staff.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorStaffId))] } }, select: { id: true, name: true, role: true } }) : [];
    const byId = new Map(authors.map((a) => [a.id, a]));
    if (markRead) {
      await this.prisma.callQualityThreadRead.upsert({
        where: { callQualityScoreId_staffId: { callQualityScoreId: audit.id, staffId: viewer.id } },
        create: { callQualityScoreId: audit.id, staffId: viewer.id, lastReadAt: now },
        update: { lastReadAt: now },
      });
      await this.bells.onThreadOpened(viewer.id, audit.id);
    }
    return {
      auditId: audit.id,
      open: window.open,
      canPost: window.open,
      openUntil: window.openUntil.toISOString(),
      heldOpenByReview: window.heldOpenByReview,
      /** How many were new when he opened it (the screen can mark them). */
      unread,
      messages: rows.map((m) => ({
        id: m.id,
        kind: m.kind,
        text: maskPhonesInText(m.text) ?? '',
        by: byId.get(m.authorStaffId) ? { name: byId.get(m.authorStaffId)?.name ?? null, role: m.authorRole } : { name: null, role: m.authorRole },
        mine: m.authorStaffId === viewer.id,
        at: m.createdAt.toISOString(),
      })),
    };
  }

  /** GET /quality/audits/:auditId/messages (Team Lead, Manager, CEO, the call's auditors). */
  async read(viewer: ThreadViewer, auditId: string) {
    const now = this.clock.now();
    const { audit } = await this.access(viewer, auditId, false, now);
    return this.view(viewer, audit, now);
  }

  // ------------------------------------------------------------ posting

  /** POST .../messages: `{ text }`. 400 for an empty or long text or one with a phone number; 409 THREAD_CLOSED after the window. */
  async post(viewer: ThreadViewer, auditId: string, body: unknown, asAgent: boolean) {
    const now = this.clock.now();
    const { audit, side } = await this.access(viewer, auditId, asAgent, now);
    const raw = (body as { text?: unknown } | null | undefined)?.text;
    if (typeof raw !== 'string') throw new BadRequestException('Write a message');
    const text = raw.trim();
    if (!text) throw new BadRequestException('Write a message');
    if (text.length > THREAD_MAX_CHARS) throw new BadRequestException(`Keep a message under ${THREAD_MAX_CHARS} characters`);
    if (containsPhoneNumber(text)) throw new BadRequestException('Do not write a phone number in a message');
    const settings = await loadQualitySettings(this.prisma, now);
    const window = this.windowOf(audit, settings, now);
    if (!window.open) {
      throw new ConflictException({ statusCode: 409, code: 'THREAD_CLOSED', message: 'This chat is closed. It was open for a few days after the review was shared.', openUntil: window.openUntil.toISOString() });
    }
    const message = await this.prisma.callQualityAuditMessage.create({
      data: { callQualityScoreId: audit.id, authorStaffId: viewer.id, authorRole: viewer.role, text, kind: 'message', createdAt: now },
    });
    // Posting does not mark the chat as read: only opening it does (what he wrote himself is never unread for him anyway).
    const call = await this.prisma.callRecord.findUnique({ where: { id: audit.callRecordId }, select: { code: true } });
    await this.audit.log({ actorId: viewer.id, action: 'quality.audit_message', entityType: 'call_record', entityCode: call?.code ?? audit.callRecordId, after: { auditId: audit.id, length: text.length, side } });
    await this.bells.onThreadMessage({ auditId: audit.id, callRecordId: audit.callRecordId, agentId: audit.staffId, authorId: viewer.id });
    return { id: message.id, auditId: audit.id, at: message.createdAt.toISOString() };
  }
}
