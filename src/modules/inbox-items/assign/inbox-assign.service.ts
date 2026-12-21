import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../../common/runtime-switch/runtime-switch.service';
import { PricingService } from '../../pricing/pricing.service';
import { shiftFor } from '../../attendance/staff-shift';
import { agentsWithPendingOutcome } from '../../contact-outcome/pending-outcome';
import { workingCallAgents } from '../../telephony/call-agent-load';
import { MissedCallAssigner } from '../../telephony/missed-call-assigner.service';
import { WhatsAppInboxService } from '../../whatsapp-inbox/whatsapp-inbox.service';
import { takesChats, takesInboundCalls } from '../../staff/work-queue';
import { makeOffDay, officeMinutesBetween } from '../../target/scorecard-weeks';
import { InboxProjectorService } from '../inbox-projector.service';
import { INBOX_ASSIGN_REASON, INBOX_CAP, inboxAssignActive } from './inbox-assign-active';
import { PlanAgent, PlanItem, TODO_STATES, planHandOut } from './inbox-assign-plan';

/** At most this many pile rows are read per tick (a flood is drained 15 per agent at a time anyway). */
const PILE_LIMIT = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface HandOutResult {
  ran: boolean;
  given: number;
}

/**
 * The one hand-out engine (owner decisions 21 Dec 2026). After each inbox projection, when `inbox_assign` is on, every
 * working agent is filled up to 15 to-do items from the pile, in priority order. It gives through the existing paths (chat
 * assign, missed-call assign) so the old owner columns, audit rows and live events stay as today, then projects the number
 * again. With the switch off it does nothing.
 */
@Injectable()
export class InboxAssignService implements OnModuleInit {
  private readonly logger = new Logger(InboxAssignService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
    private readonly pricing: PricingService,
    private readonly projector: InboxProjectorService,
    private readonly chats: WhatsAppInboxService,
    private readonly missedCalls: MissedCallAssigner,
  ) {}

  onModuleInit(): void {
    this.projector.onAfterTick((_phones, now) => this.handOut(now).then(() => undefined));
  }

  async handOut(now: Date): Promise<HandOutResult> {
    if (!(await inboxAssignActive(this.switches))) return { ran: false, given: 0 };
    const policy = await this.pricing.current();
    // Working agents as today (day open, not in Start of day, shift not over, not an owner account), every queue; the queue decides what he gets.
    const ids = await workingCallAgents(this.prisma, now, policy, { ready: true, anyQueue: true });
    if (ids.length === 0) return { ran: true, given: 0 };
    const staff = await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, workQueue: true } });
    const owing = await agentsWithPendingOutcome(this.prisma, ids);
    const holding = await this.prisma.inboxItem.groupBy({
      by: ['ownerStaffId'],
      where: { ownerStaffId: { in: ids }, ownerReason: INBOX_ASSIGN_REASON, state: { in: [...TODO_STATES] } },
      _count: { _all: true },
    });
    const heldBy = new Map(holding.map((h) => [h.ownerStaffId as string, h._count._all]));
    const agents: PlanAgent[] = staff.map((s) => ({ id: s.id, code: s.code, workQueue: s.workQueue, held: heldBy.get(s.id) ?? 0, owesOutcome: owing.has(s.id) }));
    if (!agents.some((a) => a.held < INBOX_CAP)) return { ran: true, given: 0 };

    const rows = await this.prisma.inboxItem.findMany({
      where: { ownerStaffId: null, state: { in: [...TODO_STATES] }, OR: [{ needsReply: true }, { needsCall: true }] },
      orderBy: [{ priority: 'desc' }, { waitingSince: 'asc' }],
      take: PILE_LIMIT,
      select: { phone: true, conversationId: true, state: true, needsReply: true, needsCall: true, priority: true, waitingSince: true, dueAt: true, lastHandledByStaffId: true, ownerStaffId: true },
    });
    if (rows.length === 0) return { ran: true, given: 0 };
    const items: PlanItem[] = rows;
    const chatOf = new Map(rows.map((r) => [r.phone, r.conversationId]));
    const itemOf = new Map(items.map((i) => [i.phone, i]));

    const holidays = new Set((await this.prisma.holiday.findMany({ where: { date: { gte: new Date(now.getTime() - 30 * DAY_MS) } }, select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)));
    const shift = shiftFor(null, policy);
    const off = makeOffDay(policy.weeklyOffDays, holidays);
    const steps = planHandOut(items, agents, now, (from, to) => officeMinutesBetween(from, to, { start: shift.start, end: shift.end }, off));

    const queueOf = new Map(agents.map((a) => [a.id, a.workQueue]));
    let given = 0;
    for (const step of steps) {
      const item = itemOf.get(step.phone);
      if (!item) continue;
      let gave = false;
      try {
        // Only the part his queue takes: the chat to someone who takes chats, the missed call to someone who takes calls.
        if (item.needsReply && chatOf.get(step.phone) && takesChats(queueOf.get(step.staffId))) {
          gave = (await this.chats.assignFromEngine(chatOf.get(step.phone) as string, step.staffId, now)) || gave;
        }
        if (item.needsCall && takesInboundCalls(queueOf.get(step.staffId))) {
          gave = (await this.missedCalls.assignFromEngine(step.phone, step.staffId, now)) > 0 || gave;
        }
        if (gave) {
          given += 1;
          await this.projector.project(step.phone);
        }
      } catch (error) {
        this.logger.warn(`inbox hand-out failed for one item: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { ran: true, given };
  }
}
