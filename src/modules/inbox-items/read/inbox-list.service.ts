import { BadRequestException, Injectable } from '@nestjs/common';
import { InboxItem, Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { makeOffDay, officeMinutesBetween } from '../../target/scorecard-weeks';
import { PricingService } from '../../pricing/pricing.service';
import { ContactOutcomeClock } from '../../contact-outcome/contact-outcome.clock';
import { istDayStartUtc } from '../../telephony/call-agent-load';
import { effectivePriority } from '../inbox-state';
import { InboxActor, InboxScopeService } from './inbox-scope.service';

export const INBOX_TABS = ['todo', 'waiting', 'done', 'pile'] as const;
export type InboxTab = (typeof INBOX_TABS)[number];
export const PAGE_SIZE = 30;
/** The pile is sorted in memory (the aging bonus needs working hours): at most this many are looked at. */
export const PILE_LOOK_AT = 500;

/** States that need us to do something (To do for an owner; the pile for nobody). */
const WORK_STATES = ['new', 'waiting_us', 'tried', 'call_back'];

export interface InboxRow {
  id: string;
  /** The person's number under the existing key name; masked by the answer interceptor for everyone but the CEO. */
  phone: string;
  name: string | null;
  state: string;
  kind: string;
  needsReply: boolean;
  needsCall: boolean;
  waitingSince: string | null;
  lastEventAt: string | null;
  lastEventKind: string | null;
  dueAt: string | null;
  missedRings: number;
  priority: number;
  subjectType: string | null;
  business: boolean;
  paid: boolean;
  answeredOnWhatsApp: boolean;
  owner: { id: string; name: string } | null;
}

export interface InboxListAnswer {
  rows: InboxRow[];
  nextCursor: string | null;
  /** Only on the first page. */
  counts?: Record<InboxTab, number>;
}

function parseOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  if (!/^\d{1,6}$/.test(cursor)) throw new BadRequestException('Bad cursor');
  return Number(cursor);
}

@Injectable()
export class InboxListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: InboxScopeService,
    private readonly pricing: PricingService,
    private readonly clock: ContactOutcomeClock,
  ) {}

  async list(actor: InboxActor, tab: string | undefined, cursor: string | undefined, staffId: string | undefined): Promise<InboxListAnswer> {
    if (!INBOX_TABS.includes(tab as InboxTab)) throw new BadRequestException('tab must be todo, waiting, done or pile');
    const which = tab as InboxTab;
    const scope = await this.scope.scopeOf(actor);
    this.scope.checkStaffFilter(scope, staffId);
    const now = this.clock.now();
    const offset = parseOffset(cursor);
    const where = (t: InboxTab) => this.whereOf(t, scope, staffId, now);

    let items: InboxItem[];
    let more: boolean;
    if (which === 'pile') {
      const looked = await this.prisma.inboxItem.findMany({
        where: where('pile'),
        orderBy: [{ priority: 'desc' }, { waitingSince: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
        take: PILE_LOOK_AT,
      });
      const officeMinutes = await this.officeMinutes();
      const ranked = looked
        .map((item) => ({ item, eff: effectivePriority(item, now, officeMinutes) }))
        .sort((a, b) => b.eff - a.eff || (a.item.waitingSince?.getTime() ?? Infinity) - (b.item.waitingSince?.getTime() ?? Infinity) || a.item.id.localeCompare(b.item.id));
      items = ranked.slice(offset, offset + PAGE_SIZE).map((r) => r.item);
      more = ranked.length > offset + PAGE_SIZE;
    } else {
      const orderBy: Prisma.InboxItemOrderByWithRelationInput[] =
        which === 'done'
          ? [{ updatedAt: 'desc' }, { id: 'asc' }]
          : [{ priority: 'desc' }, { waitingSince: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
      const page = await this.prisma.inboxItem.findMany({ where: where(which), orderBy, skip: offset, take: PAGE_SIZE + 1 });
      more = page.length > PAGE_SIZE;
      items = page.slice(0, PAGE_SIZE);
    }
    const answer: InboxListAnswer = { rows: await this.rowsOf(items), nextCursor: more ? String(offset + PAGE_SIZE) : null };
    if (!cursor) {
      const [todo, waiting, done, pile] = await Promise.all(INBOX_TABS.map((t) => this.prisma.inboxItem.count({ where: where(t) })));
      answer.counts = { todo, waiting, done, pile };
    }
    return answer;
  }

  private whereOf(tab: InboxTab, scope: Awaited<ReturnType<InboxScopeService['scopeOf']>>, staffId: string | undefined, now: Date): Prisma.InboxItemWhereInput {
    const mine = this.scope.mineWhere(scope, staffId);
    // "Due": a tried or call-back item shows in To do only when its time has come (or has no time).
    const due: Prisma.InboxItemWhereInput = { OR: [{ dueAt: null }, { dueAt: { lte: now } }] };
    switch (tab) {
      case 'todo':
        return { AND: [mine, { OR: [{ state: { in: ['new', 'waiting_us'] } }, { state: { in: ['tried', 'call_back'] }, ...due }] }] };
      case 'waiting':
        return { AND: [mine, { state: 'waiting_them' }] };
      case 'done':
        return { AND: [mine, { state: 'done', updatedAt: { gte: istDayStartUtc(now) } }] };
      case 'pile':
        return { ownerStaffId: null, state: { in: WORK_STATES } };
    }
  }

  /** Working minutes between two instants on the company shift and off days (nobody owns a pile item, so no personal shift). */
  private async officeMinutes(): Promise<(from: Date, to: Date) => number> {
    const policy = await this.pricing.current();
    const holidays = new Set((await this.prisma.holiday.findMany({ select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)));
    const off = makeOffDay(policy.weeklyOffDays, holidays);
    const shift = { start: policy.shiftStart, end: policy.shiftEnd };
    return (from, to) => officeMinutesBetween(from, to, shift, off);
  }

  /** Names, the paid and business badges, and the holder, for one page, in a handful of queries. */
  async rowsOf(items: InboxItem[]): Promise<InboxRow[]> {
    if (items.length === 0) return [];
    const chatIds = items.map((i) => i.conversationId).filter((id): id is string => !!id);
    const seekerIds = items.filter((i) => i.subjectType === 'job_seeker' && i.subjectId).map((i) => i.subjectId as string);
    const businessIds = items.filter((i) => i.subjectType === 'business' && i.subjectId).map((i) => i.subjectId as string);
    const referralIds = items.filter((i) => i.subjectType === 'referral' && i.subjectId).map((i) => i.subjectId as string);
    const ownerIds = [...new Set(items.map((i) => i.ownerStaffId).filter((id): id is string => !!id))];
    const [chats, seekers, businesses, referrals, owners] = await Promise.all([
      chatIds.length ? this.prisma.whatsAppConversation.findMany({ where: { id: { in: chatIds } }, select: { id: true, profileName: true } }) : [],
      seekerIds.length ? this.prisma.jobSeeker.findMany({ where: { id: { in: seekerIds } }, select: { id: true, name: true, paymentReceivedAt: true } }) : [],
      businessIds.length ? this.prisma.business.findMany({ where: { id: { in: businessIds } }, select: { id: true, name: true, firstHirePaidAt: true, firstHirePaidOutside: true } }) : [],
      referralIds.length ? this.prisma.referral.findMany({ where: { id: { in: referralIds } }, select: { id: true, name: true } }) : [],
      ownerIds.length ? this.prisma.staff.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true } }) : [],
    ]);
    const chatName = new Map(chats.map((c) => [c.id, c.profileName]));
    const seekerBy = new Map(seekers.map((s) => [s.id, s]));
    const businessBy = new Map(businesses.map((b) => [b.id, b]));
    const referralBy = new Map(referrals.map((r) => [r.id, r]));
    const ownerBy = new Map(owners.map((o) => [o.id, o.name]));
    return items.map((item) => {
      let name: string | null = null;
      let paid = false;
      if (item.subjectType === 'job_seeker' && item.subjectId && seekerBy.has(item.subjectId)) {
        const s = seekerBy.get(item.subjectId)!;
        name = s.name;
        paid = Boolean(s.paymentReceivedAt);
      } else if (item.subjectType === 'business' && item.subjectId && businessBy.has(item.subjectId)) {
        const b = businessBy.get(item.subjectId)!;
        name = b.name;
        paid = Boolean(b.firstHirePaidAt || b.firstHirePaidOutside);
      } else if (item.subjectType === 'referral' && item.subjectId && referralBy.has(item.subjectId)) {
        name = referralBy.get(item.subjectId)!.name;
      }
      if (!name && item.conversationId) name = chatName.get(item.conversationId) ?? null;
      return {
        id: item.id,
        phone: item.phone,
        name,
        state: item.state,
        kind: item.kind,
        needsReply: item.needsReply,
        needsCall: item.needsCall,
        waitingSince: item.waitingSince?.toISOString() ?? null,
        lastEventAt: item.lastEventAt?.toISOString() ?? null,
        lastEventKind: item.lastEventKind,
        dueAt: item.dueAt?.toISOString() ?? null,
        missedRings: item.missedRings,
        priority: item.priority,
        subjectType: item.subjectType,
        business: item.subjectType === 'business',
        paid,
        answeredOnWhatsApp: item.answeredOnWhatsAppAt !== null,
        owner: item.ownerStaffId ? { id: item.ownerStaffId, name: ownerBy.get(item.ownerStaffId) ?? '' } : null,
      };
    });
  }
}
