import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { mobileLookupValues, parseIndianMobile } from '../../common/phone/indian-mobile';
import { shownNumber } from '../../common/phone/shown-number';
import { AUTOMATIC_TEMPLATES } from '../message/messaging.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { seesMoney } from '../../common/rbac/money-visibility';
import { OwnTeam } from '../../common/rbac/own-team';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { eitherWheres } from '../ceo-portal/record-scope';
import { COPIED_LINK } from '../consent/consent-link.service';
import { firstPaymentPaiseOf } from '../consent/first-payment';
import { firstPaymentPrices } from '../pricing/first-payment-price';
import { formatINR } from '../../common/money/money';
import { CONTACT_OUTCOMES } from '../contact-outcome/contact-outcomes';
import { sectionScope } from '../screens-manager/record-section-scope';
import { callLaneOf, seesJobSeekerLists } from '../screens-call-agent/call-lane-scope';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { changesOf } from './person-timeline.changes';
import { TimelineActor, TimelineEvent, TimelineFilter, TimelineHeader, TimelinePage, TIMELINE_FILTERS, LinkState } from './person-timeline.types';
import { to12h } from '../../common/time/clock12';

export const PAGE = 40;
const TEXT_MAX = 120;
/** Rings of one number this close together are one missed call ("rang 4 times"). */
const RING_GAP_MS = 30 * 60 * 1000;
const FAILED_PAYMENT = ['failed', 'rejected', 'cancelled', 'expired', 'reversed'];
/** The edit audit rows the timeline reads, by kind of record. */
const EDIT_ACTIONS = { job_seeker: ['job_seeker.update', 'job_seeker.details_changed'], business: ['business.update'] };
const FILTER_KINDS: Record<TimelineFilter, ReadonlySet<string> | null> = {
  all: null,
  talk: new Set(['message', 'sent', 'call', 'missed', 'call_request', 'outcome']),
  money: new Set(['link', 'payment']),
  jobs: new Set(['interview', 'match']),
  changes: new Set(['change']),
  milestones: new Set(['status', 'registered']),
  calls: new Set(['call', 'missed', 'call_request']),
  chats: new Set(['message', 'sent']),
  links: new Set(['link']),
  payments: new Set(['payment']),
};

/** Whose chats the viewer may read. Null = everyone's (the CEO). */
type StaffSet = Set<string> | null;

interface Subject {
  kind: 'job_seeker' | 'business';
  id: string;
  code: string;
  name: string;
  status: string | null;
  phones: string[];
  trade: string | null;
  area: string | null;
  ownerId: string | null;
  registeredAt: Date;
  registeredBy: string | null;
  paid499At: Date | null;
}

/** What the page needs to find everything about a person: a saved record, or only a number. */
interface Target {
  subject: Subject | null;
  phones: string[];
}

const canonical = (values: Array<string | null | undefined>): string[] => [
  ...new Set(values.map((v) => (v ? parseIndianMobile(v) : null)).filter((v): v is string => v !== null)),
];

/** The number of a call with no record, opened on the server only (never sent to the screen). */
function numberOfCall(call: { dialledPhoneEncrypted: string | null }): string | null {
  if (!call.dialledPhoneEncrypted) return null;
  try {
    return parseIndianMobile(decryptDialledNumber(call.dialledPhoneEncrypted));
  } catch {
    return null;
  }
}

function prettify(code: string): string {
  const words = code.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function decodeCursor(raw: string | undefined): { at: Date; id: string } | null {
  if (!raw) return null;
  const cut = raw.indexOf('_');
  const ms = Number(raw.slice(0, cut));
  if (cut < 1 || !Number.isFinite(ms) || ms <= 0) throw new BadRequestException('Bad cursor');
  return { at: new Date(ms), id: raw.slice(cut + 1) };
}

/**
 * One person page (owner, 23 Dec 2026): everything that happened with a job seeker or a business, newest first, in one
 * list, so staff do not jump between the job seekers, WhatsApp and calls tabs. Read only.
 *
 * Who opens whom is the profile's rule, not a new one: a call agent opens every business and every job seeker (a
 * matchmaker-lane agent no job seekers); a Team Lead or Manager a person in his team or tree, or one nobody holds yet; the
 * CEO everyone. Chat text follows the WhatsApp tab: only the chat's agent and his seniors read it (or anyone while nobody
 * holds it). A rupee amount goes only to a role that sees money; everyone else gets the words (received, waiting, failed).
 */
@Injectable()
export class PersonTimelineService {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------------ who may open whom

  /** Whose chats the viewer may read. */
  async chatStaff(actor: TimelineActor): Promise<StaffSet> {
    if (actor.role === 'ceo') return null;
    if (actor.role === 'call_agent') return new Set([actor.id]);
    if (actor.role === 'team_lead') return new Set(await new OwnTeam(this.prisma).memberIds(actor.id));
    if (actor.role === 'manager') {
      const tree = await managerTreeIds(this.prisma, actor.id);
      // An owner's own call agent login is a Manager's to see, like in the WhatsApp tab.
      const owners = await this.prisma.staff.findMany({ where: { isOwnerAccount: true }, select: { id: true } });
      return new Set([...tree, ...owners.map((o) => o.id)]);
    }
    throw new ForbiddenException('Not allowed');
  }

  /** A Team Lead's or Manager's "My team" and "Not assigned" sections: the same filter the profile pages use. */
  private async sections(actor: TimelineActor) {
    if (actor.role === 'team_lead') {
      const [staffIds, me] = await Promise.all([new OwnTeam(this.prisma).memberIds(actor.id), this.prisma.staff.findUnique({ where: { id: actor.id }, select: { city: true } })]);
      return sectionScope(this.prisma, actor, staffIds, [me?.city ?? 'Bengaluru'], [actor.id]);
    }
    const staffIds = await managerTreeIds(this.prisma, actor.id);
    const people = await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { city: true } });
    return sectionScope(this.prisma, actor, staffIds, [...new Set(people.map((p) => p.city))], [actor.id]);
  }

  async mayOpen(actor: TimelineActor, kind: 'job_seeker' | 'business', id: string): Promise<boolean> {
    if (actor.role === 'ceo') return true;
    if (actor.role === 'call_agent') {
      if (kind === 'job_seeker' && !seesJobSeekerLists(await callLaneOf(this.prisma, actor.id))) throw new ForbiddenException('Job seekers are not part of the matchmaker lane');
      return true;
    }
    if (actor.role !== 'team_lead' && actor.role !== 'manager') throw new ForbiddenException('Not allowed');
    const sections = await this.sections(actor);
    const view = eitherWheres(sections.team, sections.unassigned);
    return kind === 'job_seeker'
      ? (await this.prisma.jobSeeker.count({ where: { AND: [{ id }, view.seeker] } })) > 0
      : (await this.prisma.business.count({ where: { AND: [{ id }, view.business] } })) > 0;
  }

  // ------------------------------------------------------------------ the person

  private async subjectOf(kind: 'job_seeker' | 'business', id: string): Promise<Subject> {
    if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new NotFoundException('Not found');
    const extras = (subjectId: string) => this.prisma.extraContactNumber.findMany({ where: { subjectType: kind, subjectId }, select: { phone: true } });
    if (kind === 'job_seeker') {
      const r = await this.prisma.jobSeeker.findFirst({
        where: { OR: [{ id }, { code: id.toUpperCase() }], anonymisedAt: null },
        select: { id: true, code: true, name: true, status: true, phone: true, whatsappPhone: true, locality: true, trades: { select: { trade: true, isPrimary: true } }, registeredByStaffId: true, assignedStaffId: true, createdAt: true, paymentReceivedAt: true },
      });
      if (!r) throw new NotFoundException('Not found');
      const trade = (r.trades.find((t) => t.isPrimary) ?? r.trades[0])?.trade ?? null;
      return {
        kind, id: r.id, code: r.code, name: r.name, status: r.status, phones: canonical([r.phone, r.whatsappPhone, ...(await extras(r.id)).map((e) => e.phone)]),
        trade, area: r.locality, ownerId: r.assignedStaffId ?? r.registeredByStaffId, registeredAt: r.createdAt, registeredBy: r.registeredByStaffId, paid499At: r.paymentReceivedAt,
      };
    }
    const b = await this.prisma.business.findFirst({
      where: { OR: [{ id }, { code: id.toUpperCase() }], anonymisedAt: null },
      select: { id: true, code: true, name: true, verificationStatus: true, phone: true, contactWhatsAppPhone: true, additionalContactPhone: true, locality: true, staffNeeded: true, businessType: true, accountAgentId: true, leadCreatedByStaffId: true, createdAt: true },
    });
    if (!b) throw new NotFoundException('Not found');
    return {
      kind, id: b.id, code: b.code, name: b.name, status: b.verificationStatus, phones: canonical([b.phone, b.contactWhatsAppPhone, b.additionalContactPhone, ...(await extras(b.id)).map((e) => e.phone)]),
      trade: b.staffNeeded[0] ?? b.businessType ?? null, area: b.locality, ownerId: b.accountAgentId ?? b.leadCreatedByStaffId, registeredAt: b.createdAt, registeredBy: b.leadCreatedByStaffId, paid499At: null,
    };
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  // ------------------------------------------------------------------ routes

  async record(actor: TimelineActor, kind: 'job_seeker' | 'business', id: string, q: { filter?: string; cursor?: string }): Promise<TimelinePage> {
    const filter = this.filterOf(q.filter);
    const cursor = decodeCursor(q.cursor);
    const chatStaff = await this.chatStaff(actor);
    const subject = await this.subjectOf(kind, id);
    if (!(await this.mayOpen(actor, kind, subject.id))) throw new NotFoundException('Not found');
    return this.build(actor, chatStaff, { subject, phones: subject.phones }, filter, cursor);
  }

  /** A number nobody registered (or one registered since: the answer then names the record). */
  async phone(actor: TimelineActor, raw: unknown, q: { filter?: string; cursor?: string }): Promise<TimelinePage> {
    if (typeof raw !== 'string') throw new BadRequestException('phone is one number');
    const phone = parseIndianMobile(raw);
    if (!phone) throw new BadRequestException('That is not an Indian mobile number');
    const filter = this.filterOf(q.filter);
    const cursor = decodeCursor(q.cursor);
    const chatStaff = await this.chatStaff(actor);
    const [registered, chats, tasks, calls] = await Promise.all([this.registeredAs(phone), this.chatsOf([phone]), this.prisma.callbackTask.findMany({ where: { phone: { in: mobileLookupValues(phone) } }, select: { assignedToStaffId: true } }), this.callsOf([phone], null)]);
    // A team's number is the team's: somebody else's chat, missed call or call keeps it out of reach; nobody's is everyone's.
    if (actor.role === 'team_lead' || actor.role === 'manager') {
      const touched = new Set<string>();
      for (const c of chats) if (c.assignedStaffId) touched.add(c.assignedStaffId);
      for (const t of tasks) if (t.assignedToStaffId) touched.add(t.assignedToStaffId);
      for (const c of calls) if (c.staffId) touched.add(c.staffId);
      if (touched.size > 0 && ![...touched].some((s) => chatStaff!.has(s))) throw new NotFoundException('Not found');
    }
    const page = await this.build(actor, chatStaff, { subject: null, phones: [phone] }, filter, cursor);
    page.header.registeredAs = registered;
    return page;
  }

  private filterOf(raw: string | undefined): TimelineFilter {
    if (raw === undefined || raw === '') return 'all';
    if (!(TIMELINE_FILTERS as readonly string[]).includes(raw)) throw new BadRequestException(`filter is ${TIMELINE_FILTERS.join(', ')}`);
    return raw as TimelineFilter;
  }

  private async registeredAs(phone: string) {
    const any = mobileLookupValues(phone);
    const [seeker, business, extra] = await Promise.all([
      this.prisma.jobSeeker.findFirst({ where: { anonymisedAt: null, OR: [{ phone: { in: any } }, { whatsappPhone: { in: any } }] }, select: { id: true, code: true, name: true } }),
      this.prisma.business.findFirst({ where: { anonymisedAt: null, OR: [{ phone: { in: any } }, { contactWhatsAppPhone: { in: any } }, { additionalContactPhone: { in: any } }] }, select: { id: true, code: true, name: true } }),
      this.prisma.extraContactNumber.findFirst({ where: { phone: { in: any } }, select: { subjectType: true, subjectId: true } }),
    ]);
    if (seeker) return { kind: 'job_seeker' as const, ...seeker };
    if (business) return { kind: 'business' as const, ...business };
    if (extra?.subjectType === 'job_seeker') {
      const r = await this.prisma.jobSeeker.findFirst({ where: { id: extra.subjectId, anonymisedAt: null }, select: { id: true, code: true, name: true } });
      if (r) return { kind: 'job_seeker' as const, ...r };
    }
    if (extra?.subjectType === 'business') {
      const r = await this.prisma.business.findFirst({ where: { id: extra.subjectId, anonymisedAt: null }, select: { id: true, code: true, name: true } });
      if (r) return { kind: 'business' as const, ...r };
    }
    return null;
  }

  // ------------------------------------------------------------------ finding the rows

  private chatsOf(phones: string[]) {
    const any = phones.flatMap((p) => mobileLookupValues(p));
    if (any.length === 0) return Promise.resolve([] as Array<{ id: string; phone: string; assignedStaffId: string | null; lastMessageAt: Date | null }>);
    return this.prisma.whatsAppConversation.findMany({ where: { phone: { in: any } }, select: { id: true, phone: true, assignedStaffId: true, lastMessageAt: true }, orderBy: { updatedAt: 'desc' } });
  }

  /** Calls by this person's number or record. An answered incoming call from a number nobody had saved is kept by its sealed number only. */
  private async callsOf(phones: string[], subject: Subject | null, extra: Prisma.CallRecordWhereInput = {}) {
    const hashes = phones.map((p) => phoneProofHash(p));
    const or: Prisma.CallRecordWhereInput[] = [{ customerPhoneHash: { in: hashes } }];
    if (subject) or.push({ subjectType: subject.kind, subjectId: subject.id });
    if (phones.length) {
      const sealed = await this.prisma.callRecord.findMany({
        where: { customerPhoneHash: null, dialledPhoneEncrypted: { not: null }, dialledPhoneLast4: { in: [...new Set(phones.map((p) => p.slice(-4)))] } },
        select: { id: true, dialledPhoneEncrypted: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      const mine = sealed.filter((c) => {
        const n = numberOfCall(c);
        return n !== null && phones.includes(n);
      });
      if (mine.length) or.push({ id: { in: mine.map((c) => c.id) } });
    }
    return this.prisma.callRecord.findMany({
      // An incoming call nobody answered is listed from the missed-call list, never twice.
      where: { AND: [{ providerStatus: { not: 'failed' } }, { OR: [{ direction: { not: 'inbound' } }, { direction: null }, { answered: true }] }, { OR: or }, extra] },
      orderBy: { createdAt: 'desc' },
      take: PAGE + 20,
    });
  }

  // ------------------------------------------------------------------ build the page

  private async build(actor: TimelineActor, chatStaff: StaffSet, target: Target, filter: TimelineFilter, cursor: { at: Date; id: string } | null): Promise<TimelinePage> {
    const { subject, phones } = target;
    const money = seesMoney(actor.role) && actor.role === 'ceo';
    const wanted = FILTER_KINDS[filter];
    const want = (...kinds: string[]) => wanted === null || kinds.some((k) => wanted.has(k));
    const lookup = phones.flatMap((p) => mobileLookupValues(p));
    const hashes = phones.map((p) => phoneProofHash(p));
    const take = PAGE + 1;
    const older: { createdAt?: { lte: Date } } = cursor ? { createdAt: { lte: cursor.at } } : {};
    const newest = { orderBy: { createdAt: 'desc' as const }, take: take + 5 };
    const subj = subject ? { subjectType: subject.kind, subjectId: subject.id } : null;

    const chats = await this.chatsOf(phones);
    const readable = chats.filter((c) => chatStaff === null || c.assignedStaffId === null || chatStaff.has(c.assignedStaffId));
    const chatIds = readable.map((c) => c.id);
    const allChatIds = chats.map((c) => c.id);

    const prices = await firstPaymentPrices(this.prisma);
    const neverSent = want('link') && subj ? await this.neverSentLinkIds(subj) : [];
    const copies = want('link') && subject ? await this.copiesOf(subject, cursor) : [];
    const [messages, tasks, calls, outcomes, requests, logs, links, payments, history, interviews, intros] = await Promise.all([
      want('message') && chatIds.length ? this.prisma.whatsAppMessage.findMany({ where: { conversationId: { in: chatIds }, ...older }, ...newest }) : [],
      want('missed') && lookup.length ? this.prisma.callbackTask.findMany({ where: { phone: { in: lookup }, ...older }, ...newest }) : [],
      want('call') ? this.callsOf(phones, subject, older) : [],
      want('outcome', 'call') ? this.prisma.contactOutcome.findMany({ where: { OR: [...(hashes.length ? [{ phoneHash: { in: hashes } }] : []), ...(allChatIds.length ? [{ conversationId: { in: allChatIds } }] : []), ...(subj ? [subj] : [])], ...older }, ...newest }) : [],
      want('call_request') && lookup.length ? this.prisma.callRequest.findMany({ where: { OR: [{ phone: { in: lookup } }, ...(subj ? [subj] : [])], ...older }, ...newest }) : [],
      // App and phone notices are not a contact with the person; WhatsApp and SMS are. Messages inside a chat are listed once, from the chat.
      want('sent') && subj ? this.prisma.messageLog.findMany({ where: { ...subj, channel: { in: ['whatsapp', 'sms'] }, NOT: [{ template: { startsWith: 'whatsapp_' } }, { status: 'blocked', template: { in: [...AUTOMATIC_TEMPLATES] } }], ...older }, orderBy: { createdAt: 'desc' }, take: take * 5 }) : [],
      want('link') && subj ? this.prisma.publicLink.findMany({ where: { ...subj, ...older, ...(neverSent.length ? { id: { notIn: neverSent } } : {}) }, ...newest }) : [],
      want('payment') && subj ? this.prisma.payment.findMany({ where: { OR: [{ ...subj }, subject!.kind === 'job_seeker' ? { jobSeekerId: subject!.id } : { businessId: subject!.id }], type: { in: ['activation', 'reactivation', 'first_hire_fee'] }, ...older }, ...newest }) : [],
      want('status') && subj ? this.prisma.statusHistory.findMany({ where: { ...subj, ...(cursor ? { changedAt: { lte: cursor.at } } : {}) }, orderBy: { changedAt: 'desc' }, take }) : [],
      want('interview') && subject ? this.prisma.interview.findMany({ where: { ...(subject.kind === 'job_seeker' ? { jobSeekerId: subject.id } : { businessId: subject.id }), ...older }, select: { id: true, status: true, slotStartsAt: true, createdAt: true, proposedByStaffId: true, business: { select: { name: true } }, jobSeeker: { select: { name: true } } }, ...newest }) : [],
      want('match') && subject ? this.prisma.candidateIntroduction.findMany({ where: { ...(subject.kind === 'job_seeker' ? { jobSeekerId: subject.id } : { businessId: subject.id }), ...(cursor ? { shownAt: { lte: cursor.at } } : {}) }, select: { id: true, shownAt: true, shownByStaffId: true, business: { select: { name: true } }, jobSeeker: { select: { name: true } } }, orderBy: { shownAt: 'desc' }, take }) : [],
    ]);

    const edits = want('change') && subject ? await this.prisma.auditLog.findMany({ where: { entityType: subject.kind, entityCode: subject.code, action: { in: EDIT_ACTIONS[subject.kind] }, ...older }, ...newest }) : [];

    const signals = want('link') && subject && links.length ? await this.finishSignals(subject) : null;
    const staff = await this.names([
      subject?.ownerId, subject?.registeredBy,
      ...messages.map((m) => m.sentByStaffId), ...tasks.map((t) => t.assignedToStaffId), ...calls.map((c) => c.staffId), ...outcomes.map((o) => o.staffId),
      ...copies.map((c) => c.actorId), ...requests.map((r) => r.requestedByStaffId), ...links.map((l) => l.createdByStaffId), ...history.map((h) => h.changedByStaffId), ...interviews.map((i) => i.proposedByStaffId),
      ...intros.map((i) => i.shownByStaffId), ...chats.map((c) => c.assignedStaffId), ...edits.map((e) => e.actorId),
    ]);
    const nameOf = (id: string | null | undefined) => (id ? staff.get(id) ?? null : null);

    const all: Array<{ sort: Date; event: TimelineEvent }> = [];
    const push = (sort: Date, event: TimelineEvent) => all.push({ sort, event });
    const inChat = new Set(messages.map((m) => m.providerMessageId).filter(Boolean));
    const outcomeOfCall = new Map(outcomes.filter((o) => o.callRecordId).map((o) => [o.callRecordId as string, CONTACT_OUTCOMES.find((d) => d.code === o.outcome)?.label ?? prettify(o.outcome)]));

    for (const m of messages) {
      const out = m.direction !== 'in';
      push(m.createdAt, {
        kind: 'message', id: m.id, at: m.createdAt.toISOString(), direction: out ? 'out' : 'in',
        by: !out ? 'customer' : m.sentByStaffId ? 'staff' : m.kind === 'bot' ? 'bot' : 'automatic',
        staffName: nameOf(m.sentByStaffId), text: (m.body ?? '').slice(0, TEXT_MAX), templateName: out && !m.sentByStaffId ? m.templateName : null,
        media: m.mediaType, status: m.status, failed: m.status === 'failed',
      });
    }
    for (const group of this.foldRings(tasks)) {
      const last = group[0];
      push(last.createdAt, { kind: 'missed', id: last.id, at: last.createdAt.toISOString(), rings: group.length, firstAt: group[group.length - 1].createdAt.toISOString(), status: last.status, staffName: nameOf(last.assignedToStaffId), calledBackAt: group.map((g) => g.firstAttemptAt).find(Boolean)?.toISOString() ?? null });
    }
    for (const c of calls) {
      const outcomeCode = c.agentOutcome;
      push(c.createdAt, {
        kind: 'call', id: c.id, at: (c.startedAt ?? c.createdAt).toISOString(), direction: c.direction === 'inbound' ? 'in' : 'out', answered: c.answered, durationSec: c.durationSec,
        staffName: nameOf(c.staffId), recording: Boolean(c.recordingStoragePath) && !c.recordingDeletedAt,
        outcome: outcomeOfCall.get(c.id) ?? (outcomeCode ? CONTACT_OUTCOMES.find((d) => d.code === outcomeCode)?.label ?? prettify(outcomeCode) : null), ownPhone: false,
      });
    }
    if (want('outcome')) {
      for (const o of outcomes) {
        push(o.createdAt, { kind: 'outcome', id: o.id, at: o.createdAt.toISOString(), label: CONTACT_OUTCOMES.find((d) => d.code === o.outcome)?.label ?? prettify(o.outcome), staffName: nameOf(o.staffId), note: o.note, followUpAt: o.followUpAt?.toISOString() ?? null });
      }
    }
    for (const r of requests) {
      push(r.requestedAt, { kind: 'call_request', id: r.id, at: r.requestedAt.toISOString(), status: r.status, note: r.note, staffName: nameOf(r.requestedByStaffId), reachedAt: r.reachedAt?.toISOString() ?? null });
    }
    for (const group of this.foldLogs(logs.filter((l) => !l.providerMessageId || !inChat.has(l.providerMessageId)))) {
      const last = group[0];
      push(last.createdAt, { kind: 'sent', id: last.id, at: last.createdAt.toISOString(), channel: last.channel, template: last.template, status: last.status, times: group.length });
    }
    const now = new Date();
    // A link made by "Copy link" was sent to nobody: it shows once, as "Link copied by <name>", from the audit row.
    for (const l of links) {
      const event = this.linkEvent(l, signals, nameOf(l.createdByStaffId), now);
      if (event.kind !== 'link' || !event.copied) push(l.createdAt, event);
    }
    for (const c of copies) {
      push(c.createdAt, { kind: 'link', id: c.id, at: c.createdAt.toISOString(), purpose: 'copy', label: 'Link', staffName: nameOf(c.actorId), copied: true, state: 'sent', opened: false, openedAt: null, finished: false, finishedAt: null });
    }
    for (const e of edits) {
      const changes = changesOf(e);
      if (changes.length) push(e.createdAt, { kind: 'change', id: e.id, at: e.createdAt.toISOString(), staffName: nameOf(e.actorId), changes });
    }
    for (const p of payments) {
      const received = RECEIVED_STATUSES.includes(p.status);
      const at = (received ? p.confirmedAt ?? p.paidAt : null) ?? p.createdAt;
      push(p.createdAt, {
        kind: 'payment', id: p.id, at: at.toISOString(), type: p.type, label: this.paymentLabel(p, prices),
        state: received ? 'received' : FAILED_PAYMENT.includes(p.status) ? 'failed' : 'waiting', ...(money ? { amountPaise: p.amount } : {}),
      });
    }
    for (const h of history) push(h.changedAt, { kind: 'status', id: h.id, at: h.changedAt.toISOString(), from: h.fromStatus, to: h.toStatus, reason: h.reason, staffName: nameOf(h.changedByStaffId) });
    for (const i of interviews) {
      push(i.createdAt, { kind: 'interview', id: i.id, at: i.createdAt.toISOString(), with: subject!.kind === 'job_seeker' ? i.business.name : i.jobSeeker.name, status: i.status, slotAt: i.slotStartsAt.toISOString(), staffName: nameOf(i.proposedByStaffId) });
    }
    for (const i of intros) push(i.shownAt, { kind: 'match', id: i.id, at: i.shownAt.toISOString(), with: subject!.kind === 'job_seeker' ? i.business.name : i.jobSeeker.name, staffName: nameOf(i.shownByStaffId) });
    if (subject && want('registered') && (!cursor || subject.registeredAt <= cursor.at)) {
      push(subject.registeredAt, { kind: 'registered', id: `reg-${subject.id}`, at: subject.registeredAt.toISOString(), staffName: nameOf(subject.registeredBy), code: subject.code });
    }

    all.sort((a, b) => b.sort.getTime() - a.sort.getTime() || b.event.id.localeCompare(a.event.id));
    // Page after the cursor: strictly older in (time, id) order, so the row the cursor names is never shown twice.
    const after = cursor ? all.filter((e) => e.sort.getTime() < cursor.at.getTime() || (e.sort.getTime() === cursor.at.getTime() && e.event.id.localeCompare(cursor.id) < 0)) : all;
    const page = after.slice(0, PAGE);
    const hasMore = after.length > page.length;
    const last = page[page.length - 1];
    const header = await this.header(actor, chatStaff, target, chats, nameOf, money);
    return { header, filter, events: page.map((p) => p.event), hasMore, nextCursor: hasMore && last ? `${last.sort.getTime()}_${last.event.id}` : null };
  }

  // ------------------------------------------------------------------ the top block

  private async header(actor: TimelineActor, chatStaff: StaffSet, target: Target, chats: Array<{ id: string; assignedStaffId: string | null; lastMessageAt: Date | null }>, nameOf: (id: string | null | undefined) => string | null, money: boolean): Promise<TimelineHeader> {
    const { subject, phones } = target;
    const lookup = phones.flatMap((p) => mobileLookupValues(p));
    const hashes = phones.map((p) => phoneProofHash(p));
    const [lastCall, lastMissed, lastMessage] = await Promise.all([
      this.prisma.callRecord.findFirst({ where: { providerStatus: { not: 'failed' }, OR: [{ customerPhoneHash: { in: hashes } }, ...(subject ? [{ subjectType: subject.kind, subjectId: subject.id }] : [])], AND: [{ OR: [{ direction: { not: 'inbound' } }, { direction: null }, { answered: true }] }] }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      lookup.length ? this.prisma.callbackTask.findFirst({ where: { phone: { in: lookup } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }) : null,
      chats.length ? this.prisma.whatsAppMessage.findFirst({ where: { conversationId: { in: chats.map((c) => c.id) } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }) : null,
    ]);
    const lasts = [
      { at: lastCall?.createdAt ?? null, via: 'call' as const },
      { at: lastMissed?.createdAt ?? null, via: 'missed' as const },
      { at: lastMessage?.createdAt ?? null, via: 'chat' as const },
    ].filter((l): l is { at: Date; via: 'call' | 'missed' | 'chat' } => l.at !== null).sort((a, b) => b.at.getTime() - a.at.getTime());
    const chat = chats[0] ?? null;
    const readable = chat !== null && (chatStaff === null || chat.assignedStaffId === null || chatStaff.has(chat.assignedStaffId));
    return {
      kind: subject ? subject.kind : 'phone',
      id: subject?.id ?? null,
      code: subject?.code ?? null,
      name: subject?.name ?? null,
      phone: phones[0] ? shownNumber(phones[0]) : null,
      trade: subject?.trade ?? null,
      area: subject?.area ?? null,
      status: subject?.status ?? null,
      stage: subject ? await this.stage(subject) : null,
      owner: subject?.ownerId && nameOf(subject.ownerId) ? { id: subject.ownerId, name: nameOf(subject.ownerId)! } : null,
      lastContactAt: lasts[0]?.at.toISOString() ?? null,
      lastContactVia: lasts[0]?.via ?? null,
      // The chat's id goes to anyone who may open it in the inbox; the text follows the same rule on the timeline.
      chat: chat ? { id: readable ? chat.id : null, with: chat.assignedStaffId ? nameOf(chat.assignedStaffId) : null, readable } : null,
      registeredAs: null,
      details: subject ? await this.details(subject, nameOf) : [],
      seesMoney: money,
    };
  }

  /** The short read-only list: what an agent wants at a glance. Nothing from an ID, nothing about health, religion or caste. */
  private async details(s: Subject, nameOf: (id: string | null | undefined) => string | null): Promise<Array<{ label: string; value: string }>> {
    const out: Array<{ label: string; value: string }> = [];
    const add = (label: string, value: string | null | undefined) => {
      if (value && value.trim()) out.push({ label, value: value.trim() });
    };
    const extras = await this.prisma.extraContactNumber.findMany({ where: { subjectType: s.kind, subjectId: s.id }, select: { name: true, relation: true, phone: true }, orderBy: { createdAt: 'asc' } });
    if (s.kind === 'job_seeker') {
      const r = await this.prisma.jobSeeker.findUnique({
        where: { id: s.id },
        select: { dateOfBirth: true, heardFrom: true, preferredCallWindowStart: true, preferredCallWindowEnd: true, trades: { select: { trade: true, yearsExperience: true, isPrimary: true }, orderBy: { isPrimary: 'desc' } }, languages: { where: { speaks: true }, select: { language: true } } },
      });
      if (r?.dateOfBirth) add('Age', String(Math.floor((Date.now() - r.dateOfBirth.getTime()) / (365.25 * 24 * 3600 * 1000))));
      add('Trades', r?.trades.map((t) => (t.yearsExperience > 0 ? `${t.trade} (${t.yearsExperience} y)` : t.trade)).join(', '));
      add('Speaks', r?.languages.map((l) => l.language).join(', '));
      add('Area', s.area);
      add('Best time to call', r ? `${to12h(r.preferredCallWindowStart)} to ${to12h(r.preferredCallWindowEnd)}` : null);
      add('Heard from', r?.heardFrom ? prettify(r.heardFrom) : null);
    } else {
      const r = await this.prisma.business.findUnique({
        where: { id: s.id },
        select: { ownerName: true, contactRole: true, businessType: true, staffNeeded: true, shopNumber: true, street: true, landmark: true, openingTime: true, closingTime: true },
      });
      add('Owner', r?.ownerName);
      add('Contact role', r?.contactRole);
      add('Type', r?.businessType ? prettify(r.businessType) : null);
      add('Staff needed', r?.staffNeeded.join(', '));
      add('Address', [r?.shopNumber, r?.street, r?.landmark, s.area].filter(Boolean).join(', '));
      add('Open', r?.openingTime && r.closingTime ? `${r.openingTime} to ${r.closingTime}` : null);
    }
    for (const e of extras) add(`Other number (${e.relation})`, `${e.name}, ${shownNumber(e.phone)}`);
    add('Registered by', nameOf(s.registeredBy));
    add('Registered on', s.registeredAt.toISOString().slice(0, 10));
    return out;
  }

  /** Stage in words, from the real records: consent given, the ₹99 and ₹499 received, the agreement signed. */
  private async stage(s: Subject): Promise<NonNullable<TimelineHeader['stage']>> {
    if (s.kind === 'job_seeker') {
      const prices = await firstPaymentPrices(this.prisma);
      const [consent, first] = await Promise.all([
        this.prisma.consent.findFirst({ where: { subjectType: 'job_seeker', subjectId: s.id, granted: true, withdrawnAt: null }, select: { id: true } }),
        this.prisma.payment.findFirst({ where: { jobSeekerId: s.id, type: { in: ['activation', 'reactivation'] }, status: { in: RECEIVED_STATUSES }, OR: [{ amount: { in: prices } }, { expectedAmountPaise: { in: prices } }] }, select: { id: true, amount: true } }),
      ]);
      const paid499 = s.paid499At !== null;
      const consented = consent !== null || s.status !== 'lead';
      const label = paid499 ? 'Paid ₹499' : first ? `Paid ${formatINR(first.amount)}` : consented ? 'Consented' : 'Lead';
      return { label, consented, paid99: paid499 || first !== null, paid499, agreementSigned: null };
    }
    const [agreement, fee] = await Promise.all([
      this.prisma.businessAgreement.findFirst({ where: { businessId: s.id }, select: { id: true } }),
      this.prisma.payment.findFirst({ where: { businessId: s.id, type: 'first_hire_fee', status: { in: RECEIVED_STATUSES } }, select: { id: true } }),
    ]);
    const label = fee ? 'Paid ₹499' : agreement ? 'Agreement signed' : s.status === 'lead' || !s.status ? 'Lead' : prettify(s.status);
    return { label, consented: null, paid99: null, paid499: fee !== null, agreementSigned: agreement !== null };
  }

  // ------------------------------------------------------------------ links and payments

  private paymentLabel(p: { type: string; laterVacancy?: boolean; amount: number; expectedAmountPaise: number | null }, prices: readonly number[]): string {
    if (p.type === 'first_hire_fee') return p.laterVacancy ? 'Upfront payment for another vacancy' : 'First hire payment';
    if (p.type === 'position_fee') return 'Position fee (Laboura app)';
    const first = [p.expectedAmountPaise, p.amount].find((value) => value !== null && prices.includes(value));
    if (first) return `${formatINR(first)} payment`;
    return p.type === 'reactivation' ? 'Activation again (₹499)' : '₹499 payment';
  }

  /**
   * What really finishes a link. The old `usedAt` mark is not used alone: none of the registration links ever carried it, so a
   * finished registration showed "not finished". A link is finished when the thing it was for was recorded, after it was made
   * and while it still worked: consent (the consent row names the link, or was given in its window), the payment received, the
   * agreement signed.
   */
  private async finishSignals(subject: Subject) {
    const [consents, payments, agreements] = await Promise.all([
      this.prisma.consent.findMany({ where: { subjectType: subject.kind, subjectId: subject.id, granted: true }, select: { grantedAt: true, createdAt: true, proofLinkId: true } }),
      this.prisma.payment.findMany({ where: { OR: [{ subjectType: subject.kind, subjectId: subject.id }, subject.kind === 'job_seeker' ? { jobSeekerId: subject.id } : { businessId: subject.id }], status: { in: RECEIVED_STATUSES } }, select: { type: true, confirmedAt: true, paidAt: true, createdAt: true } }),
      subject.kind === 'business' ? this.prisma.businessAgreement.findMany({ where: { businessId: subject.id }, select: { signedAt: true, proofLinkId: true } }) : [],
    ]);
    return {
      consents: consents.map((c) => ({ at: c.grantedAt ?? c.createdAt, linkId: c.proofLinkId })),
      payments: payments.map((p) => ({ at: p.confirmedAt ?? p.paidAt ?? p.createdAt, type: p.type })),
      agreements: agreements.map((a) => ({ at: a.signedAt, linkId: a.proofLinkId })),
    };
  }

  /**
   * Links the software made for a reminder while automatic messages were off (23 Dec 2026 to 1 Jan 2027): the reminder was held
   * back, so nobody got the link and nobody opened it. They are not something that happened to the person, so the page leaves them out.
   */
  private async neverSentLinkIds(subj: { subjectType: string; subjectId: string }): Promise<string[]> {
    const rows = await this.prisma.publicLink.findMany({
      where: { ...subj, createdByStaffId: null, openedAt: null, usedAt: null, metadata: { path: ['issuedTo'], equals: 'whatsapp_nudge' } },
      select: { id: true, createdAt: true },
    });
    if (!rows.length) return [];
    const held = await this.prisma.messageLog.findMany({ where: { ...subj, status: 'blocked', template: { in: [...AUTOMATIC_TEMPLATES] } }, select: { createdAt: true } });
    const times = held.map((h) => h.createdAt.getTime());
    return rows.filter((r) => times.some((t) => t >= r.createdAt.getTime() && t - r.createdAt.getTime() < 60_000)).map((r) => r.id);
  }

  private linkEvent(
    l: { id: string; purpose: string; createdAt: Date; expiresAt: Date; usedAt: Date | null; revokedAt: Date | null; openedAt: Date | null; metadata: unknown },
    signals: Awaited<ReturnType<PersonTimelineService['finishSignals']>> | null,
    staffName: string | null,
    now: Date,
  ): TimelineEvent {
    const meta = (l.metadata && typeof l.metadata === 'object' ? l.metadata : {}) as { registrationOnly?: boolean; issuedTo?: string };
    const firstPayment = firstPaymentPaiseOf(l.metadata) !== null;
    let label = 'Link';
    let at: Date | null = null;
    // The window a signal must fall in to belong to this link: from the day it was made to the day it stopped working.
    const to = new Date(Math.max(l.expiresAt.getTime(), l.usedAt?.getTime() ?? 0));
    const within = (when: Date) => when.getTime() >= l.createdAt.getTime() && when.getTime() <= to.getTime();
    const firstAt = (dates: Date[]) => dates.filter(within).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    if (l.purpose === 'registration') {
      label = meta.registrationOnly ? 'Consent link' : firstPayment ? `${formatINR(firstPaymentPaiseOf(l.metadata)!)} payment link` : 'Registration link';
      if (signals) {
        if (firstPayment) at = firstAt(signals.payments.filter((p) => p.type === 'activation' || p.type === 'reactivation').map((p) => p.at));
        else at = signals.consents.find((c) => c.linkId === l.id)?.at ?? firstAt(signals.consents.map((c) => c.at));
      }
    } else if (l.purpose === 'payment_only') {
      label = '₹499 payment link';
      if (signals) at = firstAt(signals.payments.filter((p) => p.type === 'activation' || p.type === 'reactivation').map((p) => p.at));
    } else if (l.purpose === 'business_agreement') {
      label = 'Agreement link';
      if (signals) at = signals.agreements.find((a) => a.linkId === l.id)?.at ?? firstAt(signals.agreements.map((a) => a.at));
    } else {
      label = { referral_registration: 'Partner sign-up link', interview_owner_result: 'Interview result link', interview_candidate_result: 'Interview result link', offer_reply: 'Offer reply link', payout_details: 'Payout details link', vacancy_confirm: 'Vacancy confirm link' }[l.purpose] ?? 'Link';
    }
    // The old "used" mark still counts when somebody set it; it is just no longer the only way to be finished.
    if (!at && l.usedAt) at = l.usedAt;
    const finished = at !== null;
    const state: LinkState = finished ? 'finished' : l.revokedAt ? 'cancelled' : l.expiresAt.getTime() < now.getTime() ? 'expired' : l.openedAt ? 'opened' : 'sent';
    return {
      kind: 'link', id: l.id, at: l.createdAt.toISOString(), purpose: l.purpose, label, staffName, copied: meta.issuedTo === COPIED_LINK,
      state, opened: l.openedAt !== null || finished, openedAt: l.openedAt?.toISOString() ?? null, finished, finishedAt: at?.toISOString() ?? null,
    };
  }

  /** Every "Copy link" press for this person: audited under their own id or code, or a payment's or placement's code. */
  private async copiesOf(subject: Subject, cursor: { at: Date } | null) {
    const [payments, placements] = await Promise.all([
      this.prisma.payment.findMany({ where: { OR: [{ subjectType: subject.kind, subjectId: subject.id }, subject.kind === 'job_seeker' ? { jobSeekerId: subject.id } : { businessId: subject.id }] }, select: { code: true } }),
      subject.kind === 'business' ? this.prisma.placement.findMany({ where: { businessId: subject.id }, select: { code: true } }) : [],
    ]);
    const codes = [subject.id, ...(subject.code ? [subject.code] : []), ...payments.map((p) => p.code), ...placements.map((p) => p.code)];
    return this.prisma.auditLog.findMany({
      where: {
        entityType: { in: ['job_seeker', 'business', 'Business', 'payment', 'Placement'] },
        entityCode: { in: codes },
        action: { in: ['job_seeker.link_copied', 'business.link_copied', 'payment.link_copied', 'placement.link_copied'] },
        ...(cursor ? { createdAt: { lte: cursor.at } } : {}),
      },
      select: { id: true, actorId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: PAGE + 6,
    });
  }

  // ------------------------------------------------------------------ folding

  /** Newest first in, newest first out: rings of the same number close together become one. */
  private foldRings<T extends { phone: string; createdAt: Date }>(tasks: T[]): T[][] {
    const groups: T[][] = [];
    const open = new Map<string, T[]>();
    for (const t of tasks) {
      const key = parseIndianMobile(t.phone) ?? t.phone;
      const group = open.get(key);
      if (group && group[group.length - 1].createdAt.getTime() - t.createdAt.getTime() <= RING_GAP_MS) {
        group.push(t);
        continue;
      }
      const fresh = [t];
      open.set(key, fresh);
      groups.push(fresh);
    }
    return groups;
  }

  /** The same automatic message failing again and again (a reminder that keeps failing) is one line with a count. */
  private foldLogs<T extends { template: string; channel: string; status: string }>(logs: T[]): T[][] {
    const groups = new Map<string, T[]>();
    const out: T[][] = [];
    for (const l of logs) {
      const key = `${l.channel}|${l.template}|${l.status}`;
      const group = l.status === 'failed' ? groups.get(key) : undefined;
      if (group) {
        group.push(l);
        continue;
      }
      const fresh = [l];
      groups.set(key, fresh);
      out.push(fresh);
    }
    return out;
  }
}
