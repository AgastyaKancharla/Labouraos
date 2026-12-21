import { BadRequestException, Injectable } from '@nestjs/common';
import { InboxItem } from '@prisma/client';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { mobileLookupValues } from '../../../common/phone/indian-mobile';
import { phoneProofHash } from '../../../common/number-proof/number-proof.service';
import { CONTACT_OUTCOMES } from '../../contact-outcome/contact-outcomes';
import { ContactOutcomeClock } from '../../contact-outcome/contact-outcome.clock';
import { InboxListService, InboxRow } from './inbox-list.service';
import { InboxPresenceService, PresenceViewer } from './inbox-presence.service';
import { InboxActor, InboxScopeService } from './inbox-scope.service';

export const TIMELINE_PAGE = 50;
const TEXT_MAX = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

export type TimelineEvent =
  | {
      kind: 'message';
      id: string;
      at: string;
      direction: 'in' | 'out';
      /** customer, person (an agent wrote it), bot (the details bot), auto (an automatic message or a template). */
      by: 'customer' | 'person' | 'bot' | 'auto';
      staffName: string | null;
      text: string;
      media: string | null;
      status: string;
      failed: boolean;
    }
  | { kind: 'missed_ring'; id: string; at: string; callbackTaskId: string; status: string; staffName: string | null }
  | {
      kind: 'call';
      id: string;
      at: string;
      direction: 'inbound' | 'outbound';
      answered: boolean;
      durationSec: number | null;
      staffName: string | null;
      /** For the existing ▶ recording route (GET /calls/:id/recording). */
      callRecordId: string;
      hasRecording: boolean;
    }
  | { kind: 'outcome'; id: string; at: string; code: string; label: string; staffName: string | null; note: string | null };

export interface InboxItemAnswer {
  item: InboxRow & {
    conversationId: string | null;
    subjectId: string | null;
    ownerReason: string | null;
    callTries: number;
    /** The 24-hour WhatsApp window is open (a free-text reply can go). */
    windowOpen: boolean;
    /** The newest missed call that is still open, for the existing "call back" route. */
    openCallbackTaskId: string | null;
  };
  timeline: TimelineEvent[];
  hasMore: boolean;
  /** Pass as ?before= to read the events older than the first one returned. */
  olderBefore: string | null;
  others: PresenceViewer[];
}

@Injectable()
export class InboxTimelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: InboxScopeService,
    private readonly list: InboxListService,
    private readonly presence: InboxPresenceService,
    private readonly clock: ContactOutcomeClock,
  ) {}

  async open(actor: InboxActor, id: string, beforeText: string | undefined): Promise<InboxItemAnswer> {
    const item = await this.scope.loadVisible(actor, id);
    let before: Date | null = null;
    if (beforeText) {
      before = new Date(beforeText);
      if (Number.isNaN(before.getTime())) throw new BadRequestException('Bad "before"');
    }
    const [row] = await this.list.rowsOf([item]);
    const chat = item.conversationId
      ? await this.prisma.whatsAppConversation.findUnique({ where: { id: item.conversationId }, select: { lastInboundAt: true } })
      : null;
    const openTask = await this.prisma.callbackTask.findFirst({
      where: { phone: { in: mobileLookupValues(item.phone) }, status: { not: 'completed' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    const { events, hasMore } = await this.events(item, before);
    return {
      item: {
        ...row,
        conversationId: item.conversationId,
        subjectId: item.subjectId,
        ownerReason: item.ownerReason,
        callTries: item.callTries,
        windowOpen: Boolean(chat?.lastInboundAt && this.clock.now().getTime() - chat.lastInboundAt.getTime() < DAY_MS),
        openCallbackTaskId: openTask?.id ?? null,
      },
      timeline: events,
      hasMore,
      olderBefore: hasMore && events.length > 0 ? events[0].at : null,
      others: this.presence.others(item.id, actor.id),
    };
  }

  /** The last 50 events, oldest first (newest last). Read from the existing tables only; nothing is copied. */
  private async events(item: InboxItem, before: Date | null): Promise<{ events: TimelineEvent[]; hasMore: boolean }> {
    const take = TIMELINE_PAGE + 1;
    const lookup = mobileLookupValues(item.phone);
    const hash = phoneProofHash(item.phone);
    const older = before ? { lt: before } : undefined;
    const subject = item.subjectType && item.subjectId ? { subjectType: item.subjectType, subjectId: item.subjectId } : null;

    const [messages, tasks, calls, outcomes] = await Promise.all([
      item.conversationId
        ? this.prisma.whatsAppMessage.findMany({ where: { conversationId: item.conversationId, ...(older ? { createdAt: older } : {}) }, orderBy: { createdAt: 'desc' }, take })
        : Promise.resolve([]),
      this.prisma.callbackTask.findMany({ where: { phone: { in: lookup }, ...(older ? { createdAt: older } : {}) }, orderBy: { createdAt: 'desc' }, take }),
      this.prisma.callRecord.findMany({
        where: { OR: [{ customerPhoneHash: hash }, ...(subject ? [subject] : [])], ...(older ? { createdAt: older } : {}) },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.contactOutcome.findMany({
        where: {
          OR: [{ phoneHash: hash }, ...(item.conversationId ? [{ conversationId: item.conversationId }] : []), ...(subject ? [subject] : [])],
          ...(older ? { createdAt: older } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take,
      }),
    ]);

    const staffIds = [
      ...new Set(
        [
          ...messages.map((m) => m.sentByStaffId),
          ...tasks.map((t) => t.assignedToStaffId),
          ...calls.map((c) => c.staffId),
          ...outcomes.map((o) => o.staffId),
        ].filter((s): s is string => !!s),
      ),
    ];
    const names = new Map(
      (staffIds.length ? await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : []).map((s) => [s.id, s.name]),
    );
    const nameOf = (id: string | null | undefined) => (id ? names.get(id) ?? null : null);

    const all: Array<{ at: Date; event: TimelineEvent }> = [];
    for (const m of messages) {
      const by: 'customer' | 'person' | 'bot' | 'auto' = m.direction === 'in' ? 'customer' : m.sentByStaffId ? 'person' : m.kind === 'bot' ? 'bot' : 'auto';
      all.push({
        at: m.createdAt,
        event: {
          kind: 'message',
          id: m.id,
          at: m.createdAt.toISOString(),
          direction: m.direction === 'in' ? 'in' : 'out',
          by,
          staffName: nameOf(m.sentByStaffId),
          text: (m.body ?? '').slice(0, TEXT_MAX),
          media: m.mediaType,
          status: m.status,
          failed: m.status === 'failed',
        },
      });
    }
    for (const t of tasks) {
      all.push({ at: t.createdAt, event: { kind: 'missed_ring', id: t.id, at: t.createdAt.toISOString(), callbackTaskId: t.id, status: t.status, staffName: nameOf(t.assignedToStaffId) } });
    }
    for (const c of calls) {
      all.push({
        at: c.createdAt,
        event: {
          kind: 'call',
          id: c.id,
          at: c.createdAt.toISOString(),
          direction: c.direction === 'inbound' ? 'inbound' : 'outbound',
          answered: c.answered,
          durationSec: c.durationSec,
          staffName: nameOf(c.staffId),
          callRecordId: c.id,
          hasRecording: Boolean(c.recordingStoragePath) && !c.recordingDeletedAt,
        },
      });
    }
    for (const o of outcomes) {
      all.push({
        at: o.createdAt,
        event: {
          kind: 'outcome',
          id: o.id,
          at: o.createdAt.toISOString(),
          code: o.outcome,
          label: CONTACT_OUTCOMES.find((d) => d.code === o.outcome)?.label ?? o.outcome,
          staffName: nameOf(o.staffId),
          note: o.note ? o.note.slice(0, TEXT_MAX) : null,
        },
      });
    }
    // Newest first to cut the page, then oldest first for the screen (newest last).
    all.sort((a, b) => b.at.getTime() - a.at.getTime() || b.event.id.localeCompare(a.event.id));
    const hasMore = all.length > TIMELINE_PAGE;
    const page = all.slice(0, TIMELINE_PAGE).reverse();
    return { events: page.map((p) => p.event), hasMore };
  }
}
