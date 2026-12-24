import { mobileLookupValues } from '../phone/indian-mobile';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { OwnTeam } from '../rbac/own-team';
import { managerTreeIds } from '../rbac/manager-scope';
import { PrismaService } from '../prisma/prisma.service';

/**
 * The standard row's "last contact" lines (WP7, 23 Dec 2026): the last call with a person or business and the last line of
 * their WhatsApp chat, read from existing tables only. Words and times only: no phone number and no rupee amount, so
 * every role may see it (the chat text only where the viewer may see that chat, the same rule as the Missed calls row).
 */
export interface LastContact {
  call: { at: string; direction: 'out' | 'in'; answered: boolean; by: string | null } | null;
  chat: { from: 'them' | 'agent' | 'auto'; at: string; text: string } | null;
}

export type ContactSubjectType = 'job_seeker' | 'business' | 'referral';

export interface ContactSubject {
  type: ContactSubjectType;
  id: string;
  /** The person's own numbers, used to find the chat when it is not linked to the record yet. */
  phones?: Array<string | null | undefined>;
}

export const contactKey = (type: ContactSubjectType, id: string) => `${type}:${id}`;

const mediaWord = (t: string | null) => (t === 'image' ? 'Photo' : t === 'audio' ? 'Voice note' : t === 'video' ? 'Video' : t === 'document' ? 'Document' : 'Message');

/**
 * `chatPeople`: null/undefined = the viewer may read every chat (CEO); a list = only chats of those staff or of nobody
 * (a Manager's tree, a Team Lead's team, the call agent himself). The call line never shows words, only when and how.
 */
export async function loadLastContact(prisma: PrismaService, subjects: ContactSubject[], opts: { chatPeople?: string[] | null } = {}): Promise<Map<string, LastContact>> {
  const out = new Map<string, LastContact>();
  for (const s of subjects) out.set(contactKey(s.type, s.id), { call: null, chat: null });
  if (subjects.length === 0) return out;

  // --- last call per record
  const callIds = subjects.map((s) => s.id);
  const calls = await prisma.callRecord.findMany({
    where: { subjectId: { in: callIds }, subjectType: { in: [...new Set(subjects.map((s) => s.type))] }, providerStatus: { not: 'failed' } },
    orderBy: [{ subjectId: 'asc' }, { createdAt: 'desc' }],
    distinct: ['subjectType', 'subjectId'],
    select: { subjectType: true, subjectId: true, direction: true, answered: true, startedAt: true, createdAt: true, staff: { select: { name: true } } },
  });
  for (const c of calls) {
    const slot = out.get(`${c.subjectType}:${c.subjectId}`);
    if (!slot) continue;
    const outbound = c.direction !== 'inbound';
    slot.call = { at: (c.startedAt ?? c.createdAt).toISOString(), direction: outbound ? 'out' : 'in', answered: c.answered, by: outbound ? (c.staff?.name ?? null) : null };
  }

  // --- last chat line per record (the conversation is linked to the record, or found by its number)
  const needPhones = subjects.filter((s) => !s.phones?.length);
  const idsOf = (type: ContactSubjectType) => needPhones.filter((s) => s.type === type).map((s) => s.id);
  const [seekerPhones, businessPhones, partnerPhones] = await Promise.all([
    idsOf('job_seeker').length ? prisma.jobSeeker.findMany({ where: { id: { in: idsOf('job_seeker') } }, select: { id: true, phone: true, whatsappPhone: true } }) : [],
    idsOf('business').length ? prisma.business.findMany({ where: { id: { in: idsOf('business') } }, select: { id: true, phone: true, contactWhatsAppPhone: true } }) : [],
    idsOf('referral').length ? prisma.referral.findMany({ where: { id: { in: idsOf('referral') } }, select: { id: true, phone: true, whatsappPhone: true } }) : [],
  ]);
  const ownPhones = new Map<string, string[]>();
  for (const r of seekerPhones) ownPhones.set(`job_seeker:${r.id}`, [r.phone, r.whatsappPhone].filter((p): p is string => Boolean(p)));
  for (const r of businessPhones) ownPhones.set(`business:${r.id}`, [r.phone, r.contactWhatsAppPhone].filter((p): p is string => Boolean(p)));
  for (const r of partnerPhones) ownPhones.set(`referral:${r.id}`, [r.phone, r.whatsappPhone].filter((p): p is string => Boolean(p)));
  const phonesOf = (s: ContactSubject): string[] => (s.phones?.length ? s.phones.filter((p): p is string => Boolean(p)) : (ownPhones.get(contactKey(s.type, s.id)) ?? []));
  const phoneValues = [...new Set(subjects.flatMap((s) => phonesOf(s).flatMap((p) => mobileLookupValues(p))))];
  const convs = await prisma.whatsAppConversation.findMany({
    where: { OR: [{ subjectId: { in: callIds } }, ...(phoneValues.length ? [{ phone: { in: phoneValues } }] : [])] },
    select: { id: true, phone: true, subjectType: true, subjectId: true, assignedStaffId: true, lastMessagePreview: true },
  });
  const convOf = new Map<string, (typeof convs)[number]>();
  const byPhone = new Map(convs.map((c) => [c.phone, c]));
  for (const s of subjects) {
    const linked = convs.find((c) => c.subjectType === s.type && c.subjectId === s.id);
    const viaPhone = phonesOf(s).flatMap((p) => mobileLookupValues(p)).map((v) => byPhone.get(v)).find(Boolean);
    const conv = linked ?? viaPhone;
    if (conv) convOf.set(contactKey(s.type, s.id), conv);
  }
  const seeable = (assigned: string | null) => !opts.chatPeople || assigned === null || opts.chatPeople.includes(assigned);
  const convIds = [...new Set([...convOf.values()].filter((c) => seeable(c.assignedStaffId)).map((c) => c.id))];
  if (convIds.length === 0) return out;
  const lines = await prisma.whatsAppMessage.findMany({
    where: { conversationId: { in: convIds }, reaction: null },
    orderBy: [{ conversationId: 'asc' }, { createdAt: 'desc' }],
    distinct: ['conversationId'],
    select: { conversationId: true, direction: true, sentByStaffId: true, body: true, mediaType: true, createdAt: true },
  });
  const lineOf = new Map(lines.map((l) => [l.conversationId, l]));
  for (const [key, conv] of convOf) {
    if (!seeable(conv.assignedStaffId)) continue;
    const line = lineOf.get(conv.id);
    const slot = out.get(key);
    if (!line || !slot) continue;
    slot.chat = {
      from: line.direction === 'in' ? 'them' : line.sentByStaffId ? 'agent' : 'auto',
      at: line.createdAt.toISOString(),
      text: (line.body ?? conv.lastMessagePreview ?? mediaWord(line.mediaType)).slice(0, 80),
    };
  }
  return out;
}

/** Puts `lastContact` on each row (rows keep every field they had). `subjectOf` says which record a row's contact is about. */
export async function attachLastContact<R extends object>(
  prisma: PrismaService,
  rows: R[],
  subjectOf: (row: R) => ContactSubject | null,
  opts: { chatPeople?: string[] | null } = {},
): Promise<Array<R & { lastContact: LastContact | null }>> {
  const subjects = rows.map(subjectOf);
  const map = await loadLastContact(prisma, subjects.filter((s): s is ContactSubject => s !== null), opts);
  return rows.map((row, i) => {
    const s = subjects[i];
    return Object.assign(row, { lastContact: s ? (map.get(contactKey(s.type, s.id)) ?? null) : null });
  });
}

/** Whose chats this viewer may read in the "last chat" line: the CEO all (null), a Manager his tree, a Team Lead his team, anyone else himself. */
export async function chatPeopleFor(prisma: PrismaService, user: Pick<JwtPayload, 'sub' | 'role'>): Promise<string[] | null> {
  if (user.role === 'ceo') return null;
  if (user.role === 'manager') return managerTreeIds(prisma, user.sub);
  if (user.role === 'team_lead') return [user.sub, ...(await new OwnTeam(prisma).memberIds(user.sub))];
  return [user.sub];
}
