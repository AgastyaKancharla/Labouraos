import { SIGNED_AGREEMENT } from '../business/business-candidate-access';
import { businessCheckRequired } from '../business/business-check-switch';
import { Injectable, Logger } from '@nestjs/common';
import { BusyGate } from '../../common/busy-gate';
import { PrismaService } from '../../common/prisma/prisma.service';
import { supportContact } from '../../common/customer-auth/customer-app.constants';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { PricingService } from '../pricing/pricing.service';
import { answerSheet, ASSISTANT_RULES } from './app-chat-answers';
import { APP_ASSISTANT_SWITCH, APP_CHAT_TOPICS, type AppChatTopic, type HandoverReason, withoutPrivateNumbers } from './app-chat.constants';

const API_URL = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-haiku-5-5';
const TIMEOUT_MS = 20_000;
/** What of the talk goes along with each question. */
const HISTORY = 12;

export interface AssistantTurn { sender: string; text: string }
export interface AssistantAnswer { text: string; topic: AppChatTopic; needPerson: boolean; reason: HandoverReason; summary: string }
export interface AssistantPerson { kind: string | null; firstName: string | null; facts: string[]; language: string }

const REPLY_TOOL = {
  name: 'reply',
  description: 'Send the answer to the person.',
  input_schema: {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'What the person reads.' },
      topic: { type: 'string', enum: APP_CHAT_TOPICS },
      needPerson: { type: 'boolean' },
      reason: { type: 'string', enum: ['asked', 'unsure', 'money', 'angry'] },
      summary: { type: 'string', description: 'For the team, in English.' },
    },
    required: ['text', 'topic', 'needPerson', 'reason', 'summary'],
  },
} as const;

/**
 * The computer that answers in the app's Contact page. It has no tools and changes nothing: it gets the answer sheet, a few
 * facts of the person's own record and the last messages (long numbers removed), and gives back one short answer or
 * "a person is needed". Any problem (no key, slow, odd answer) means a person is needed; the customer never sees an error.
 */
@Injectable()
export class AppAssistantService {
  private readonly logger = new Logger(AppAssistantService.name);

  /** Questions with the AI company at the same moment; more wait, and too many go to the team. */
  private readonly gate = new BusyGate(20, 40);

  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
    private readonly pricing: PricingService,
  ) {}

  private key(): string | null {
    return process.env.ANTHROPIC_API_KEY?.trim() || null;
  }

  /** The switch is on and the key is there. */
  async isOn(): Promise<boolean> {
    return Boolean(this.key()) && (await this.switches.isOn(APP_ASSISTANT_SWITCH).catch(() => false));
  }

  /** The person's own state in a few words: no phone, no address, no ID data, no amounts paid. */
  async facts(profile: { kind: string; jobSeekerId: string | null; businessId: string | null; referralId: string | null } | null, now: Date): Promise<{ firstName: string | null; facts: string[] }> {
    const first = (name: string | null | undefined) => name?.trim().split(/\s+/)[0]?.slice(0, 30) ?? null;
    if (profile?.jobSeekerId) {
      const id = profile.jobSeekerId;
      const [seeker, check, interview] = await Promise.all([
        this.prisma.jobSeeker.findUnique({ where: { id }, select: { name: true, status: true, photoStoragePath: true, paymentReceivedAt: true } }),
        this.prisma.identityVerification.findFirst({ where: { jobSeekerId: id }, orderBy: { createdAt: 'desc' }, select: { status: true } }),
        this.prisma.interview.findFirst({ where: { jobSeekerId: id, status: { in: ['offered', 'confirmed'] }, slotStartsAt: { gt: now } }, orderBy: { slotStartsAt: 'asc' }, select: { status: true, slotStartsAt: true } }),
      ]);
      const idWords: Record<string, string> = { verified: 'ID check passed', pending: 'ID is being checked by the team', failed: 'last ID check did not pass, can try again in the app' };
      return {
        firstName: first(seeker?.name),
        facts: [
          seeker?.photoStoragePath ? 'selfie done' : 'selfie not done yet',
          check ? (idWords[check.status] ?? 'ID check started') : 'ID check not done yet',
          seeker?.paymentReceivedAt ? 'registration fee received' : 'registration fee not paid',
          interview
            ? `next interview (${interview.status}): ${interview.slotStartsAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}`
            : 'no interview booked now',
          ...(seeker?.status === 'paused' ? ['profile is paused'] : []),
        ],
      };
    }
    if (profile?.businessId) {
      const [business, open] = await Promise.all([
        this.prisma.business.findUnique({ where: { id: profile.businessId }, select: { verificationStatus: true, ...SIGNED_AGREEMENT } }),
        this.prisma.vacancy.count({ where: { businessId: profile.businessId, status: 'open' } }),
      ]);
      // 27 Dec 2026: with the business check off the assistant is told about the signature, never about a check.
      const standing = businessCheckRequired()
        ? `business check: ${business?.verificationStatus ?? 'not started'}`
        : `business agreement: ${business?.agreements?.length ? 'signed' : 'not signed'}`;
      return { firstName: null, facts: [standing, `open vacancies: ${open}`] };
    }
    if (profile?.referralId) {
      const partner = await this.prisma.referral.findUnique({ where: { id: profile.referralId }, select: { name: true } });
      return { firstName: first(partner?.name), facts: ['registered as a referral partner'] };
    }
    return { firstName: null, facts: ['has not registered yet'] };
  }

  /** One answer, or null when the computer could not answer (then a person takes over). */
  async answer(person: AssistantPerson, turns: AssistantTurn[]): Promise<AssistantAnswer | null> {
    const key = this.key();
    if (!key) return null;
    const messages: { role: 'user' | 'assistant'; content: string }[] = [];
    for (const turn of turns.slice(-HISTORY)) {
      const role = turn.sender === 'customer' ? 'user' : 'assistant';
      const content = withoutPrivateNumbers(turn.text);
      const last = messages[messages.length - 1];
      if (last?.role === role) last.content += `\n${content}`;
      else if (messages.length || role === 'user') messages.push({ role, content });
    }
    if (messages[messages.length - 1]?.role !== 'user') return null;

    const support = supportContact();
    try {
      const sheet = answerSheet(await this.pricing.current(), support);
      const response = await this.gate.run(() => fetch(API_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: process.env.APP_ASSISTANT_MODEL?.trim() || DEFAULT_MODEL,
          max_tokens: 700,
          system: [
            { type: 'text', text: `${ASSISTANT_RULES}\n\nANSWER SHEET\n${sheet}`, cache_control: { type: 'ephemeral' } },
            { type: 'text', text: `THIS PERSON\nKind: ${person.kind ?? 'not registered yet'}\nFirst name: ${person.firstName ?? 'not known'}\nApp language: ${person.language}\n${person.facts.map((f) => `- ${f}`).join('\n')}` },
          ],
          tools: [REPLY_TOOL],
          tool_choice: { type: 'tool', name: 'reply' },
          messages,
        }),
      }));
      if (!response.ok) {
        this.logger.warn(`Assistant not answering: HTTP ${response.status}`);
        return null;
      }
      const body = (await response.json()) as { content?: { type: string; name?: string; input?: unknown }[] };
      return checkedAnswer(body.content?.find((block) => block.type === 'tool_use')?.input, support.phone);
    } catch (error) {
      this.logger.warn(`Assistant not answering: ${(error as Error).name}`);
      return null;
    }
  }
}

/** The answer in the right shape and safe to show: no web address, and no phone number but our own. */
export function checkedAnswer(input: unknown, ownPhone: string | null): AssistantAnswer | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const text = typeof raw.text === 'string' ? raw.text.trim() : '';
  if (!text || typeof raw.needPerson !== 'boolean') return null;
  const own = (ownPhone ?? '').replace(/\D/g, '').slice(-10);
  const numbers = (text.match(/\+?\d(?:[\s-]?\d){7,}/g) ?? []).map((n) => n.replace(/\D/g, '').slice(-10));
  if (/https?:|www\./i.test(text) || numbers.some((n) => n !== own)) return null;
  const reasons: readonly HandoverReason[] = ['asked', 'unsure', 'money', 'angry'];
  return {
    text: text.slice(0, 900),
    topic: (APP_CHAT_TOPICS as readonly unknown[]).includes(raw.topic) ? (raw.topic as AppChatTopic) : 'other',
    needPerson: raw.needPerson,
    reason: (reasons as readonly unknown[]).includes(raw.reason) ? (raw.reason as HandoverReason) : 'unsure',
    summary: typeof raw.summary === 'string' ? withoutPrivateNumbers(raw.summary.trim()).slice(0, 500) : '',
  };
}
