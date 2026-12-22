import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { recordFullNumberSearch } from '../../common/phone/full-number-search';
import { mobileLookupValues, parseIndianMobile } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { parseSearchQuery } from '../screens-call-agent/search.service';
import { botDetailsOf } from '../whatsapp-inbox/whatsapp-bot';
import { decryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { HistoryActor, Person, SubjectType } from './contact-history.types';

const PEOPLE_MAX = 30;
const PREFIX: Record<SubjectType, string> = { job_seeker: 'js', business: 'bz', referral: 'rf' };
const ID = /^[A-Za-z0-9-]{1,64}$/;

/** Every staff member who had to do with a person, and how much there is to read. */
export interface Touches {
  staffIds: Set<string>;
  calls: number;
  missed: number;
  lastAt: Date | null;
  chat: { id: string; assignedStaffId: string | null } | null;
}

const canonical = (values: Array<string | null | undefined>): string[] => [
  ...new Set(values.map((v) => (v ? parseIndianMobile(v) : null)).filter((v): v is string => v !== null)),
];
const lookups = (phones: string[]): string[] => [...new Set(phones.flatMap((p) => mobileLookupValues(p)))];

/** The number of a call with no record, opened on the server only. Null when it was not kept (30 days) or cannot be opened. */
export function numberOfCall(call: { dialledPhoneEncrypted: string | null }): string | null {
  if (!call.dialledPhoneEncrypted) return null;
  try {
    return parseIndianMobile(decryptDialledNumber(call.dialledPhoneEncrypted));
  } catch {
    return null;
  }
}

/**
 * Finds the person behind a name, a number, a code, a chat or a call: registered or not (owner, 22 Dec 2026: "find one job
 * seeker who called us"). The normal search knows only saved records; this one also reads WhatsApp chats, missed calls
 * and numbers dialled or answered that nobody registered. Read only.
 */
@Injectable()
export class ContactPeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ one person from a reference

  async byRef(ref: string): Promise<Person | null> {
    const dash = ref.indexOf('-');
    const kind = ref.slice(0, dash);
    const id = ref.slice(dash + 1);
    if (dash < 1 || !ID.test(id)) return null;
    if (kind === 'js' || kind === 'bz' || kind === 'rf') {
      const type = kind === 'js' ? 'job_seeker' : kind === 'bz' ? 'business' : 'referral';
      return (await this.records(type, { id }, 1))[0] ?? null;
    }
    if (kind === 'wa') {
      const chat = await this.prisma.whatsAppConversation.findUnique({ where: { id }, select: { phone: true } });
      return chat ? (await this.byPhones([chat.phone])).get(parseIndianMobile(chat.phone) ?? chat.phone) ?? null : null;
    }
    if (kind === 'mc') {
      const task = await this.prisma.callbackTask.findUnique({ where: { id }, select: { phone: true } });
      const phone = task ? parseIndianMobile(task.phone) : null;
      if (!phone) return null;
      return (await this.byPhones([phone])).get(phone) ?? this.unknown(ref, phone);
    }
    if (kind === 'ca') {
      const call = await this.prisma.callRecord.findUnique({ where: { id }, select: { subjectType: true, subjectId: true, dialledPhoneEncrypted: true } });
      if (!call) return null;
      if (call.subjectId && (call.subjectType === 'job_seeker' || call.subjectType === 'business' || call.subjectType === 'referral')) {
        return (await this.records(call.subjectType, { id: call.subjectId }, 1))[0] ?? null;
      }
      const phone = numberOfCall(call);
      if (phone) return (await this.byPhones([phone])).get(phone) ?? this.unknown(ref, phone);
      return { ...this.unknown(ref, null), onlyCallId: id };
    }
    return null;
  }

  private unknown(ref: string, phone: string | null): Person {
    return { ref, kind: 'new', id: null, code: null, name: null, status: null, phones: phone ? [phone] : [], owners: [], registeredAt: null, registeredBy: null, onlyCallId: null };
  }

  // ------------------------------------------------------------------ saved records

  /** Records of one kind, with every number the person has (main, WhatsApp, extra numbers). Erased people are never found. */
  async records(type: SubjectType, where: Record<string, unknown>, take = PEOPLE_MAX): Promise<Person[]> {
    const and = { AND: [where, { anonymisedAt: null }] };
    let rows: Array<{ id: string; code: string; name: string; status: string | null; phones: Array<string | null>; owners: Array<string | null>; createdAt: Date; by: string | null }>;
    if (type === 'job_seeker') {
      const found = await this.prisma.jobSeeker.findMany({
        where: and as Prisma.JobSeekerWhereInput, take, orderBy: { createdAt: 'desc' },
        select: { id: true, code: true, name: true, status: true, phone: true, whatsappPhone: true, registeredByStaffId: true, assignedStaffId: true, createdAt: true },
      });
      rows = found.map((r) => ({ id: r.id, code: r.code, name: r.name, status: r.status, phones: [r.phone, r.whatsappPhone], owners: [r.registeredByStaffId, r.assignedStaffId], createdAt: r.createdAt, by: r.registeredByStaffId }));
    } else if (type === 'business') {
      const found = await this.prisma.business.findMany({
        where: and as Prisma.BusinessWhereInput, take, orderBy: { createdAt: 'desc' },
        select: { id: true, code: true, name: true, verificationStatus: true, phone: true, contactWhatsAppPhone: true, additionalContactPhone: true, accountAgentId: true, leadCreatedByStaffId: true, createdAt: true },
      });
      rows = found.map((r) => ({ id: r.id, code: r.code, name: r.name, status: r.verificationStatus, phones: [r.phone, r.contactWhatsAppPhone, r.additionalContactPhone], owners: [r.accountAgentId, r.leadCreatedByStaffId], createdAt: r.createdAt, by: r.leadCreatedByStaffId }));
    } else {
      const found = await this.prisma.referral.findMany({
        where: and as Prisma.ReferralWhereInput, take, orderBy: { createdAt: 'desc' },
        select: { id: true, code: true, name: true, phone: true, whatsappPhone: true, registeredByStaffId: true, assignedStaffId: true, createdAt: true },
      });
      rows = found.map((r) => ({ id: r.id, code: r.code, name: r.name, status: null, phones: [r.phone, r.whatsappPhone], owners: [r.registeredByStaffId, r.assignedStaffId], createdAt: r.createdAt, by: r.registeredByStaffId }));
    }
    if (rows.length === 0) return [];
    const extras = await this.prisma.extraContactNumber.findMany({ where: { subjectType: type, subjectId: { in: rows.map((r) => r.id) } }, select: { subjectId: true, phone: true } });
    return rows.map((r) => ({
      ref: `${PREFIX[type]}-${r.id}`,
      kind: type,
      id: r.id,
      code: r.code,
      name: r.name,
      status: r.status,
      phones: canonical([...r.phones, ...extras.filter((e) => e.subjectId === r.id).map((e) => e.phone)]),
      owners: r.owners.filter((o): o is string => Boolean(o)),
      registeredAt: r.createdAt,
      registeredBy: r.by,
      onlyCallId: null,
    }));
  }

  /** Who each number belongs to: a saved record first, else the WhatsApp chat's name. Numbers nobody knows are left out. */
  async byPhones(numbers: string[]): Promise<Map<string, Person>> {
    const phones = canonical(numbers);
    const out = new Map<string, Person>();
    if (phones.length === 0) return out;
    const any = lookups(phones);
    const extras = await this.prisma.extraContactNumber.findMany({ where: { phone: { in: any } }, select: { subjectType: true, subjectId: true } });
    const extraIds = (type: SubjectType) => extras.filter((e) => e.subjectType === type).map((e) => e.subjectId);
    const take = Math.max(PEOPLE_MAX, phones.length * 3);
    const [seekers, businesses, partners, chats] = await Promise.all([
      this.records('job_seeker', { OR: [{ phone: { in: any } }, { whatsappPhone: { in: any } }, { id: { in: extraIds('job_seeker') } }] }, take),
      this.records('business', { OR: [{ phone: { in: any } }, { contactWhatsAppPhone: { in: any } }, { additionalContactPhone: { in: any } }, { id: { in: extraIds('business') } }] }, take),
      this.records('referral', { OR: [{ phone: { in: any } }, { whatsappPhone: { in: any } }, { id: { in: extraIds('referral') } }] }, take),
      this.prisma.whatsAppConversation.findMany({ where: { phone: { in: any } }, select: { id: true, phone: true, profileName: true, botAnswers: true, botDoneAt: true } }),
    ]);
    // A person's own main number wins over somebody else's extra number, and a job seeker over a business and a partner.
    const all = [...seekers, ...businesses, ...partners];
    for (const person of all) if (person.phones[0] && phones.includes(person.phones[0]) && !out.has(person.phones[0])) out.set(person.phones[0], person);
    for (const person of all) for (const p of person.phones) if (phones.includes(p) && !out.has(p)) out.set(p, person);
    for (const chat of chats) {
      const phone = parseIndianMobile(chat.phone);
      if (!phone || out.has(phone)) continue;
      out.set(phone, { ...this.unknown(`wa-${chat.id}`, phone), name: botDetailsOf(chat.botAnswers, chat.botDoneAt)?.name ?? chat.profileName ?? null });
    }
    return out;
  }

  // ------------------------------------------------------------------ search

  /** Everyone who fits what was typed: a name, a number (whole or last 4), or a code. */
  async search(actor: HistoryActor, raw: string): Promise<Person[]> {
    const parsed = parseSearchQuery(raw);
    if (!parsed) return [];
    if (parsed.kind === 'id') {
      const type = parsed.idType;
      if (type !== 'job_seeker' && type !== 'business' && type !== 'referral') return [];
      return this.records(type, { code: parsed.code!.endsWith('-') ? { startsWith: parsed.code! } : parsed.code! });
    }
    if (parsed.kind === 'phone') {
      const digits = parsed.digits!;
      // A search by a whole number is audited and limited, as on every other search (security AC-2).
      if (parsed.full) await recordFullNumberSearch(this.prisma, this.audit, actor, 'calls_and_chats', digits);
      return this.byDigits(digits);
    }
    return this.byName(parsed.name!);
  }

  private async byDigits(digits: string): Promise<Person[]> {
    const ends = { endsWith: digits };
    const last4 = digits.slice(-4);
    const [seekers, businesses, partners, extras, chats, missed, calls] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { anonymisedAt: null, OR: [{ phone: ends }, { whatsappPhone: ends }] }, select: { phone: true, whatsappPhone: true }, take: PEOPLE_MAX }),
      this.prisma.business.findMany({ where: { anonymisedAt: null, OR: [{ phone: ends }, { contactWhatsAppPhone: ends }, { additionalContactPhone: ends }] }, select: { phone: true, contactWhatsAppPhone: true, additionalContactPhone: true }, take: PEOPLE_MAX }),
      this.prisma.referral.findMany({ where: { anonymisedAt: null, OR: [{ phone: ends }, { whatsappPhone: ends }] }, select: { phone: true, whatsappPhone: true }, take: PEOPLE_MAX }),
      this.prisma.extraContactNumber.findMany({ where: { phone: ends }, select: { phone: true }, take: PEOPLE_MAX }),
      this.prisma.whatsAppConversation.findMany({ where: { phone: ends }, select: { phone: true }, orderBy: { updatedAt: 'desc' }, take: PEOPLE_MAX }),
      this.prisma.callbackTask.findMany({ where: { phone: ends }, select: { id: true, phone: true }, orderBy: { createdAt: 'desc' }, distinct: ['phone'], take: PEOPLE_MAX }),
      this.prisma.callRecord.findMany({ where: { dialledPhoneLast4: last4, dialledPhoneEncrypted: { not: null } }, select: { id: true, dialledPhoneEncrypted: true }, orderBy: { createdAt: 'desc' }, take: 200 }),
    ]);
    const refs = new Map<string, string>();
    const phones: string[] = [];
    const add = (value: string | null | undefined, ref?: string) => {
      const phone = value ? parseIndianMobile(value) : null;
      if (!phone || !phone.endsWith(digits)) return;
      phones.push(phone);
      if (ref && !refs.has(phone)) refs.set(phone, ref);
    };
    for (const r of seekers) [r.phone, r.whatsappPhone].forEach((p) => add(p));
    for (const r of businesses) [r.phone, r.contactWhatsAppPhone, r.additionalContactPhone].forEach((p) => add(p));
    for (const r of partners) [r.phone, r.whatsappPhone].forEach((p) => add(p));
    for (const r of [...extras, ...chats]) add(r.phone);
    for (const t of missed) add(t.phone, `mc-${t.id}`);
    for (const c of calls) add(numberOfCall(c), `ca-${c.id}`);
    return this.peopleOf(phones, refs);
  }

  private async byName(name: string): Promise<Person[]> {
    const has = { contains: name, mode: 'insensitive' as const };
    const like = `%${name.replace(/[\\%_]/g, '\\$&')}%`;
    const [seekers, businesses, partners, chats, bot, missed] = await Promise.all([
      this.records('job_seeker', { name: has }),
      this.records('business', { OR: [{ name: has }, { ownerName: has }] }),
      this.records('referral', { name: has }),
      this.prisma.whatsAppConversation.findMany({ where: { profileName: has }, select: { phone: true }, orderBy: { updatedAt: 'desc' }, take: PEOPLE_MAX }),
      this.prisma.$queryRaw<Array<{ phone: string }>>(Prisma.sql`SELECT "phone" FROM "WhatsAppConversation" WHERE "botAnswers"->>'name' ILIKE ${like} ORDER BY "updatedAt" DESC LIMIT ${PEOPLE_MAX}`),
      this.prisma.callbackTask.findMany({ where: { callerName: has }, select: { id: true, phone: true }, orderBy: { createdAt: 'desc' }, distinct: ['phone'], take: PEOPLE_MAX }),
    ]);
    const refs = new Map(missed.map((t) => [parseIndianMobile(t.phone) ?? t.phone, `mc-${t.id}`]));
    const others = await this.peopleOf([...chats, ...bot, ...missed].map((r) => r.phone), refs);
    return this.once([...seekers, ...businesses, ...partners, ...others]);
  }

  private async peopleOf(numbers: string[], refs: Map<string, string>): Promise<Person[]> {
    const phones = canonical(numbers).slice(0, PEOPLE_MAX * 2);
    const known = await this.byPhones(phones);
    return this.once(phones.map((p) => known.get(p) ?? (refs.has(p) ? this.unknown(refs.get(p)!, p) : null)).filter((p): p is Person => p !== null));
  }

  private once(people: Person[]): Person[] {
    const seen = new Map<string, Person>();
    for (const p of people) if (!seen.has(p.ref)) seen.set(p.ref, p);
    return [...seen.values()].slice(0, PEOPLE_MAX);
  }

  // ------------------------------------------------------------------ who had to do with them

  async touches(people: Person[]): Promise<Map<string, Touches>> {
    const out = new Map<string, Touches>(people.map((p) => [p.ref, { staffIds: new Set(p.owners), calls: 0, missed: 0, lastAt: null, chat: null }]));
    if (people.length === 0) return out;
    const refsOfPhone = new Map<string, string[]>();
    const refsOfHash = new Map<string, string[]>();
    const refOfSubject = new Map<string, string>();
    for (const p of people) {
      if (p.id) refOfSubject.set(`${p.kind}:${p.id}`, p.ref);
      for (const phone of p.phones) {
        refsOfPhone.set(phone, [...(refsOfPhone.get(phone) ?? []), p.ref]);
        const hash = phoneProofHash(phone);
        refsOfHash.set(hash, [...(refsOfHash.get(hash) ?? []), p.ref]);
      }
    }
    const phones = [...refsOfPhone.keys()];
    const any = lookups(phones);
    const subjects = people.filter((p) => p.id).map((p) => ({ subjectType: p.kind as string, subjectId: p.id as string }));
    const only = people.map((p) => p.onlyCallId).filter((id): id is string => id !== null);
    const [chats, tasks, calls, kept] = await Promise.all([
      this.prisma.whatsAppConversation.findMany({ where: { phone: { in: any } }, select: { id: true, phone: true, assignedStaffId: true, lastMessageAt: true, updatedAt: true } }),
      this.prisma.callbackTask.findMany({ where: { phone: { in: any } }, select: { phone: true, assignedToStaffId: true, createdAt: true } }),
      this.prisma.callRecord.findMany({
        where: { OR: [{ customerPhoneHash: { in: [...refsOfHash.keys()] } }, ...subjects, { id: { in: only } }] },
        select: { id: true, staffId: true, subjectType: true, subjectId: true, customerPhoneHash: true, createdAt: true, direction: true, answered: true },
      }),
      this.incomingOf(phones),
    ]);
    const at = (t: Touches, when: Date | null) => {
      if (when && (!t.lastAt || when > t.lastAt)) t.lastAt = when;
    };
    const each = (refs: string[] | undefined, run: (t: Touches) => void) => new Set(refs ?? []).forEach((ref) => run(out.get(ref)!));
    for (const c of chats) {
      each(refsOfPhone.get(parseIndianMobile(c.phone) ?? c.phone), (t) => {
        if (c.assignedStaffId) t.staffIds.add(c.assignedStaffId);
        if (!t.chat) t.chat = { id: c.id, assignedStaffId: c.assignedStaffId };
        at(t, c.lastMessageAt ?? c.updatedAt);
      });
    }
    for (const c of tasks) {
      each(refsOfPhone.get(parseIndianMobile(c.phone) ?? c.phone), (t) => {
        if (c.assignedToStaffId) t.staffIds.add(c.assignedToStaffId);
        t.missed += 1;
        at(t, c.createdAt);
      });
    }
    const counted = new Set<string>();
    const count = (c: { id: string; staffId: string | null; createdAt: Date; direction: string | null; answered: boolean }, refs: string[]) => {
      if (counted.has(c.id)) return;
      counted.add(c.id);
      each(refs, (t) => {
        if (c.staffId) t.staffIds.add(c.staffId);
        // An incoming call nobody answered is a missed call, counted from the missed-call list above.
        if (c.direction !== 'inbound' || c.answered) t.calls += 1;
        at(t, c.createdAt);
      });
    };
    for (const c of calls) {
      const subject = c.subjectType && c.subjectId ? refOfSubject.get(`${c.subjectType}:${c.subjectId}`) : undefined;
      const own = people.find((p) => p.onlyCallId === c.id)?.ref;
      count(c, [...(c.customerPhoneHash ? refsOfHash.get(c.customerPhoneHash) ?? [] : []), ...(subject ? [subject] : []), ...(own ? [own] : [])]);
    }
    for (const k of kept) count(k.call, refsOfPhone.get(k.phone) ?? []);
    return out;
  }

  /** Calls kept only by their sealed number (an answered incoming call from someone not registered then), matched on the server. */
  async incomingOf(phones: string[]) {
    if (phones.length === 0) return [];
    const rows = await this.prisma.callRecord.findMany({
      where: { customerPhoneHash: null, dialledPhoneEncrypted: { not: null }, dialledPhoneLast4: { in: [...new Set(phones.map((p) => p.slice(-4)))] } },
      select: { id: true, staffId: true, createdAt: true, direction: true, answered: true, dialledPhoneEncrypted: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return rows.map((call) => ({ call, phone: numberOfCall(call) })).filter((r): r is { call: (typeof rows)[number]; phone: string } => r.phone !== null && phones.includes(r.phone));
  }
}
