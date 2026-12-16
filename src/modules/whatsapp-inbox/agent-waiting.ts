import { PrismaService } from '../../common/prisma/prisma.service';
import { phoneLast4 } from '../../common/phone/indian-mobile';
import { istDateKey } from '../signup-tracker/signup-timing';
import { botDetailsOf, type BotDetails } from './whatsapp-bot';

/**
 * What waits for one call agent in WhatsApp (owner decision 9 Dec 2026, call agent Home):
 * open conversations with a message nobody answered, and partner leads nobody has called.
 * `waitingForYou` holds those that were given to the agent while they were off shift (before they
 * signed in today); `waiting` the others. Both are additive fields on GET /call-work/home.
 */
export interface AgentWaitingRow {
  kind: 'conversation' | 'referral_lead';
  id: string;
  name: string;
  maskedPhone: string;
  waitingSince: string;
  assignedAt: string | null;
  assignmentReason: string | null;
  /** 16 Dec 2026 (additive): what the details bot learned, so the agent knows before opening the chat. Null for a partner lead or when nothing was answered. */
  lookingFor?: BotDetails['lookingFor'];
  botSummary?: string | null;
}

export interface AgentWaiting {
  waiting: AgentWaitingRow[];
  waitingForYou: AgentWaitingRow[];
}

const LIMIT = 50;

export async function loadAgentWaiting(prisma: PrismaService, staffId: string, now: Date): Promise<AgentWaiting> {
  const today = new Date(`${istDateKey(now.getTime())}T00:00:00.000Z`);
  const day = await prisma.attendanceDay.findFirst({ where: { staffId, date: today }, select: { loginAt: true } });
  // Anything given to the agent before they signed in today (or before today began, with no attendance day) was given while off shift.
  const since = day?.loginAt ?? new Date(today.getTime() - 330 * 60 * 1000);
  const [conversations, leads] = await Promise.all([
    prisma.whatsAppConversation.findMany({
      where: { assignedStaffId: staffId, status: 'open', waitingSince: { not: null } },
      orderBy: { waitingSince: 'asc' },
      take: LIMIT,
    }),
    prisma.referralLead.findMany({
      where: { assignedStaffId: staffId, status: 'open', firstCalledAt: null },
      orderBy: { createdAt: 'asc' },
      take: LIMIT,
    }),
  ]);
  const names = await subjectNames(prisma, conversations);
  const rows: AgentWaitingRow[] = [
    ...conversations.map((c) => ({
      kind: 'conversation' as const,
      id: c.id,
      name: names.get(c.id) ?? c.profileName ?? `New contact`,
      maskedPhone: `******${phoneLast4(c.phone)}`,
      waitingSince: (c.waitingSince ?? c.openedAt).toISOString(),
      assignedAt: c.assignedAt?.toISOString() ?? null,
      assignmentReason: c.assignmentReason ?? null,
      ...botSummaryOf(c.botAnswers, c.botDoneAt),
    })),
    ...leads.map((l) => ({
      kind: 'referral_lead' as const,
      id: l.id,
      name: l.name,
      maskedPhone: `******${phoneLast4(l.phone)}`,
      waitingSince: l.createdAt.toISOString(),
      assignedAt: l.assignedAt?.toISOString() ?? null,
      assignmentReason: l.assignmentReason ?? null,
    })),
  ].sort((a, b) => a.waitingSince.localeCompare(b.waitingSince));
  const offShift = (row: AgentWaitingRow) => Boolean(row.assignedAt) && new Date(row.assignedAt!) < since;
  return { waiting: rows.filter((r) => !offShift(r)), waitingForYou: rows.filter(offShift) };
}

/** "Job · cook · JP Nagar" or "Staff · Sri Foods · 3 cooks · JP Nagar", from the bot's answers. */
export function botSummaryOf(botAnswers: unknown, botDoneAt: Date | null): { lookingFor: BotDetails['lookingFor']; botSummary: string | null } {
  const d = botDetailsOf(botAnswers, botDoneAt);
  if (!d) return { lookingFor: null, botSummary: null };
  const kind = d.lookingFor === 'job' ? 'Job' : d.lookingFor === 'staff' ? 'Staff' : null;
  const parts = [kind, d.name, d.workOrBusiness, d.staffNeeded, d.area].filter((v): v is string => Boolean(v));
  return { lookingFor: d.lookingFor, botSummary: parts.join(' · ') || null };
}

async function subjectNames(prisma: PrismaService, conversations: Array<{ id: string; subjectType: string | null; subjectId: string | null }>) {
  const out = new Map<string, string>();
  const ids = (type: string) => conversations.filter((c) => c.subjectType === type && c.subjectId).map((c) => c.subjectId!);
  const [seekers, businesses, partners] = await Promise.all([
    prisma.jobSeeker.findMany({ where: { id: { in: ids('job_seeker') } }, select: { id: true, name: true } }),
    prisma.business.findMany({ where: { id: { in: ids('business') } }, select: { id: true, name: true } }),
    prisma.referral.findMany({ where: { id: { in: ids('referral') } }, select: { id: true, name: true } }),
  ]);
  const byId = new Map([...seekers, ...businesses, ...partners].map((r) => [r.id, r.name]));
  for (const c of conversations) if (c.subjectId && byId.has(c.subjectId)) out.set(c.id, byId.get(c.subjectId)!);
  return out;
}
