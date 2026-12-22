import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { OwnTeam } from '../../common/rbac/own-team';
import { mobileLookupValues, parseIndianMobile } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';

export interface SummaryActor {
  id: string;
  role: string;
}

export interface SummaryInput {
  phone?: string;
  conversationId?: string;
  callbackTaskId?: string;
  callRecordId?: string;
}

const DAY_MS = 24 * 60 * 60_000;
/** Calls and rings older than this are not read (the number of a call with no record is kept 30 days at most). */
export const SUMMARY_DAYS = 14;
/** At most this many sealed numbers are opened to confirm a last-4 match. */
const MAX_DECRYPT = 60;

type PersonType = 'job_seeker' | 'business' | 'referral';

export interface ContactSummary {
  person: { type: PersonType; id: string; code: string; name: string } | null;
  /** Whoever holds the chat, else whoever holds the open missed call. */
  owner: { id: string; name: string } | null;
  chat: {
    id: string;
    status: string;
    owner: { id: string; name: string } | null;
    lastMessageAt: string | null;
    /** Who wrote the newest message: the person, an agent, or the software (bot or automatic message). */
    lastMessageFrom: 'them' | 'agent' | 'auto' | null;
    lastAgentReplyAt: string | null;
    lastAgentReplyBy: { id: string; name: string } | null;
    waitingSince: string | null;
  } | null;
  missedCalls: {
    total: number;
    waiting: number;
    latestAt: string | null;
    holder: { id: string; name: string } | null;
    /** A call back was placed (a call, never a WhatsApp reply: owner decision 3, 21 Dec 2026). */
    calledBack: boolean;
    calledBackAt: string | null;
    /** An agent wrote to them on WhatsApp after the latest missed call. It does NOT count as called back. */
    answeredOnWhatsApp: boolean;
    answeredOnWhatsAppAt: string | null;
    latestId: string | null;
  };
  calls: {
    total: number;
    outbound: number;
    answered: number;
    latestAt: string | null;
    latestDirection: 'inbound' | 'outbound' | null;
    latestAnswered: boolean | null;
    latestOutcome: string | null;
    latestBy: { id: string; name: string } | null;
  };
  days: number;
}

/**
 * "Same person" strip (inbox plan PR B, 21 Dec 2026): for one phone number, what the chat, the missed calls and the calls
 * say, in one answer. Read-only. No phone number and no money is ever in the answer. Scope: a call agent sees what is his
 * or nobody's (the pile), a Team Lead his team's, a Manager his tree's, the CEO everything.
 */
@Injectable()
export class ContactSummaryService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly scope?: ReportingScopeService,
  ) {}

  /** The staff ids whose work the actor may see; null = everything (CEO). */
  private async visibleStaff(actor: SummaryActor): Promise<string[] | null> {
    if (actor.role === 'ceo') return null;
    if (actor.role === 'team_lead') return new OwnTeam(this.prisma).memberIds(actor.id);
    if (actor.role === 'manager') return [actor.id, ...(this.scope ? await this.scope.peopleUnder(actor.id) : [])];
    return [actor.id];
  }

  async summary(actor: SummaryActor, input: SummaryInput, now: Date = new Date()): Promise<ContactSummary> {
    const given = [input.phone, input.conversationId, input.callbackTaskId, input.callRecordId].filter((v) => v !== undefined && v !== '');
    if (given.length !== 1) throw new BadRequestException('Give exactly one of phone, conversationId, callbackTaskId or callRecordId');
    const staff = await this.visibleStaff(actor);
    const mine = (owner: string | null): boolean => staff === null || owner === null || staff.includes(owner);

    let ten: string | null = null;
    let onlyCall: { subjectType: string | null; subjectId: string | null } | null = null;
    if (input.phone !== undefined) {
      const parsed = parseIndianMobile(input.phone);
      if (!parsed) throw new BadRequestException('Enter a 10-digit mobile number');
      ten = parsed.slice(-10);
    } else if (input.conversationId) {
      const conv = await this.prisma.whatsAppConversation.findUnique({ where: { id: input.conversationId }, select: { phone: true, assignedStaffId: true } });
      if (!conv || !mine(conv.assignedStaffId)) throw new NotFoundException('Chat not found');
      ten = conv.phone.replace(/\D/g, '').slice(-10);
    } else if (input.callbackTaskId) {
      const task = await this.prisma.callbackTask.findUnique({ where: { id: input.callbackTaskId }, select: { phone: true, assignedToStaffId: true } });
      if (!task || !mine(task.assignedToStaffId)) throw new NotFoundException('Missed call not found');
      ten = task.phone.replace(/\D/g, '').slice(-10);
    } else if (input.callRecordId) {
      const call = await this.prisma.callRecord.findUnique({
        where: { id: input.callRecordId },
        select: { staffId: true, subjectType: true, subjectId: true, dialledPhoneEncrypted: true },
      });
      if (!call || !mine(call.staffId)) throw new NotFoundException('Call not found');
      onlyCall = { subjectType: call.subjectType, subjectId: call.subjectId };
      if (call.dialledPhoneEncrypted) {
        try {
          ten = decryptDialledNumber(call.dialledPhoneEncrypted).replace(/\D/g, '').slice(-10);
        } catch {
          ten = null;
        }
      }
    }

    const values = ten && /^\d{10}$/.test(ten) ? mobileLookupValues(ten) : [];
    const subjects = values.length ? await this.subjectsOnNumber(values) : [];
    // A call row with a record but no readable number: the record's own number leads the lookup.
    if (onlyCall?.subjectType && onlyCall.subjectId && !subjects.some((s) => s.id === onlyCall.subjectId)) {
      subjects.push({ type: onlyCall.subjectType as PersonType, id: onlyCall.subjectId });
    }
    const person = await this.personOf(subjects);
    return this.build({ staff, mine, ten: values.length ? (ten as string) : null, values, subjects, person, now });
  }

  private async subjectsOnNumber(values: string[]): Promise<Array<{ type: PersonType; id: string }>> {
    const [seekers, businesses, partners] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select: { id: true }, take: 3 }),
      this.prisma.business.findMany({ where: { OR: [{ phone: { in: values } }, { contactWhatsAppPhone: { in: values } }] }, select: { id: true }, take: 3 }),
      this.prisma.referral.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select: { id: true }, take: 3 }),
    ]);
    return [
      ...seekers.map((r) => ({ type: 'job_seeker' as const, id: r.id })),
      ...businesses.map((r) => ({ type: 'business' as const, id: r.id })),
      ...partners.map((r) => ({ type: 'referral' as const, id: r.id })),
    ];
  }

  private async personOf(subjects: Array<{ type: PersonType; id: string }>): Promise<ContactSummary['person']> {
    const first = subjects[0];
    if (!first) return null;
    const select = { id: true, name: true, code: true };
    const where = { id: first.id };
    const row =
      first.type === 'job_seeker'
        ? await this.prisma.jobSeeker.findUnique({ where, select })
        : first.type === 'business'
          ? await this.prisma.business.findUnique({ where, select })
          : await this.prisma.referral.findUnique({ where, select });
    return row ? { type: first.type, id: row.id, code: row.code, name: row.name } : null;
  }

  private async build(c: {
    staff: string[] | null;
    mine: (owner: string | null) => boolean;
    ten: string | null;
    values: string[];
    subjects: Array<{ type: PersonType; id: string }>;
    person: ContactSummary['person'];
    now: Date;
  }): Promise<ContactSummary> {
    const since = new Date(c.now.getTime() - SUMMARY_DAYS * DAY_MS);
    const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
    const staffName = async (ids: Array<string | null>) => {
      const unique = [...new Set(ids.filter((v): v is string => Boolean(v)))];
      if (!unique.length) return new Map<string, { id: string; name: string }>();
      const rows = await this.prisma.staff.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
      return new Map(rows.map((r) => [r.id, r]));
    };

    // --- chat (the one WhatsApp conversation of this number)
    const conv = c.values.length
      ? await this.prisma.whatsAppConversation.findFirst({
          where: { phone: { in: c.values } },
          select: { id: true, status: true, assignedStaffId: true, lastMessageAt: true, waitingSince: true },
        })
      : null;
    const convVisible = Boolean(conv && c.mine(conv.assignedStaffId));
    let lastAgent: { createdAt: Date; sentByStaffId: string | null } | null = null;
    let lastAny: { direction: string; sentByStaffId: string | null } | null = null;
    if (conv) {
      const [newest, human] = await Promise.all([
        this.prisma.whatsAppMessage.findFirst({ where: { conversationId: conv.id, reaction: null }, orderBy: { createdAt: 'desc' }, select: { direction: true, sentByStaffId: true } }),
        this.prisma.whatsAppMessage.findFirst({ where: { conversationId: conv.id, direction: 'out', sentByStaffId: { not: null }, status: { not: 'failed' } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, sentByStaffId: true } }),
      ]);
      lastAny = newest;
      lastAgent = human;
    }

    // --- missed calls: the last 14 days, plus any still waiting
    const rings = c.values.length
      ? await this.prisma.callbackTask.findMany({
          where: {
            phone: { in: c.values },
            OR: [{ createdAt: { gte: since } }, { status: { in: ['pending', 'assigned'] } }],
          },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: { id: true, status: true, assignedToStaffId: true, createdAt: true, completedAt: true, firstAttemptAt: true },
        })
      : [];
    const ringsInScope = rings.filter((r) => c.mine(r.assignedToStaffId));
    const waitingRings = ringsInScope.filter((r) => r.status !== 'completed');
    const latestRing = ringsInScope[0] ?? null;
    const latestDone = ringsInScope.filter((r) => r.completedAt).sort((a, b) => (b.completedAt as Date).getTime() - (a.completedAt as Date).getTime())[0] ?? null;
    // Called back = the newest ring is completed (a call was placed). A WhatsApp reply never completes it.
    const calledBack = Boolean(latestRing && latestRing.status === 'completed');
    // Answered on WhatsApp = a person (not the bot or an automatic message) wrote after the newest ring, and it is still not called back.
    const answeredOnWhatsApp = Boolean(latestRing && !calledBack && lastAgent && lastAgent.createdAt.getTime() >= latestRing.createdAt.getTime());

    // --- calls: by record, and for a number with no record by last 4 digits then confirmed by opening the sealed number
    const staffFilter = c.staff === null ? {} : { OR: [{ staffId: null }, { staffId: { in: c.staff } }] };
    const callSelect = { id: true, direction: true, answered: true, agentOutcome: true, staffId: true, startedAt: true, createdAt: true, providerStatus: true } as const;
    type CallRow = { id: string; direction: string | null; answered: boolean; agentOutcome: string | null; staffId: string | null; startedAt: Date | null; createdAt: Date; providerStatus: string };
    const byRecord: CallRow[] = c.subjects.length
      ? await this.prisma.callRecord.findMany({
          where: { createdAt: { gte: since }, providerStatus: { not: 'failed' }, AND: [staffFilter, { OR: c.subjects.map((s) => ({ subjectType: s.type, subjectId: s.id })) }] },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: callSelect,
        })
      : [];
    let byNumber: CallRow[] = [];
    if (c.ten) {
      const candidates = await this.prisma.callRecord.findMany({
        where: { createdAt: { gte: since }, providerStatus: { not: 'failed' }, dialledPhoneLast4: c.ten.slice(-4), dialledPhoneEncrypted: { not: null }, subjectId: null, AND: [staffFilter] },
        orderBy: { createdAt: 'desc' },
        take: MAX_DECRYPT,
        select: { ...callSelect, dialledPhoneEncrypted: true },
      });
      byNumber = candidates.filter((row) => {
        try {
          return decryptDialledNumber(row.dialledPhoneEncrypted as string).replace(/\D/g, '').slice(-10) === c.ten;
        } catch {
          return false;
        }
      });
    }
    const seen = new Set<string>();
    const calls = [...byRecord, ...byNumber]
      .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
      // An unanswered incoming call is a missed call, listed above.
      .filter((r) => r.direction !== 'inbound' || r.answered)
      .sort((a, b) => (b.startedAt ?? b.createdAt).getTime() - (a.startedAt ?? a.createdAt).getTime());
    const latestCall = calls[0] ?? null;

    const names = await staffName([conv && convVisible ? conv.assignedStaffId : null, lastAgent?.sentByStaffId ?? null, latestRing?.assignedToStaffId ?? null, latestCall?.staffId ?? null]);
    const named = (id: string | null | undefined) => (id ? names.get(id) ?? null : null);
    const chatOwner = conv && convVisible ? named(conv.assignedStaffId) : null;
    const holder = named(latestRing?.assignedToStaffId);

    return {
      person: c.person,
      owner: chatOwner ?? holder,
      chat:
        conv && convVisible
          ? {
              id: conv.id,
              status: conv.status,
              owner: chatOwner,
              lastMessageAt: iso(conv.lastMessageAt),
              lastMessageFrom: !lastAny ? null : lastAny.direction === 'in' ? 'them' : lastAny.sentByStaffId ? 'agent' : 'auto',
              lastAgentReplyAt: iso(lastAgent?.createdAt),
              lastAgentReplyBy: named(lastAgent?.sentByStaffId),
              waitingSince: iso(conv.waitingSince),
            }
          : null,
      missedCalls: {
        total: ringsInScope.length,
        waiting: waitingRings.length,
        latestAt: iso(latestRing?.createdAt),
        holder,
        calledBack,
        calledBackAt: calledBack ? iso(latestDone?.completedAt) : null,
        answeredOnWhatsApp,
        answeredOnWhatsAppAt: answeredOnWhatsApp ? iso(lastAgent?.createdAt) : null,
        latestId: latestRing?.id ?? null,
      },
      calls: {
        total: calls.length,
        outbound: calls.filter((r) => r.direction !== 'inbound').length,
        answered: calls.filter((r) => r.answered).length,
        latestAt: iso(latestCall ? latestCall.startedAt ?? latestCall.createdAt : null),
        latestDirection: latestCall ? (latestCall.direction === 'inbound' ? 'inbound' : 'outbound') : null,
        latestAnswered: latestCall ? latestCall.answered : null,
        latestOutcome: latestCall?.agentOutcome ?? null,
        latestBy: named(latestCall?.staffId),
      },
      days: SUMMARY_DAYS,
    };
  }
}
