import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { testModeLinkEnabled } from '../../common/test-mode-link';

/**
 * Test outbox (test setup only, 4 Dec 2026). On the test site every vendor is pretend, so a
 * message a job sends by itself (the owner's interview result request at the slot end, reminders…)
 * reaches nobody, and its link is not returned to any staff member's screen. Each message the
 * pretend WhatsApp / SMS sender "sent" is kept here with its variables (links included) for the
 * CEO's "Test messages" screen (C-TestMessages).
 *
 * ON only under the same rule as the yellow "Test mode link" banner (testModeLinkEnabled:
 * LABOURA_SETUP=test, OTP test mode on, no vendor live). A live system never writes a row, so no
 * message body or link is ever stored there. Rows older than 7 days are deleted on each write.
 */
export function testOutboxEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return testModeLinkEnabled(env);
}

export const TEST_OUTBOX_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export interface TestOutboxInput {
  channel: string;
  template: string;
  subjectType: string;
  subjectId: string;
  relatedType?: string | null;
  relatedId?: string | null;
  variables?: Record<string, string>;
}

type Prismaish = Pick<PrismaService, 'testOutboxMessage' | 'jobSeeker' | 'business' | 'referral' | 'interview' | 'vacancy' | 'placement'>;

/** The record's code (JS-…, BZ-…, the interview's code…), or null for a kind without one. */
async function codeOf(prisma: Prismaish, type: string | null | undefined, id: string | null | undefined): Promise<string | null> {
  if (!type || !id) return null;
  const select = { code: true } as const;
  switch (type) {
    case 'job_seeker':
      return (await prisma.jobSeeker.findUnique({ where: { id }, select }))?.code ?? null;
    case 'business':
      return (await prisma.business.findUnique({ where: { id }, select }))?.code ?? null;
    case 'referral':
      return (await prisma.referral.findUnique({ where: { id }, select }))?.code ?? null;
    case 'interview':
      return (await prisma.interview.findUnique({ where: { id }, select }))?.code ?? null;
    case 'vacancy':
      return (await prisma.vacancy.findUnique({ where: { id }, select }))?.code ?? null;
    case 'placement':
      return (await prisma.placement.findUnique({ where: { id }, select }))?.code ?? null;
    default:
      return null;
  }
}

/** "••••1234" style: only the last 4 digits are kept. */
export function phoneLast4(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/**
 * Keeps one pretend-sent message (test mode only). Never fails the send: any error is swallowed.
 */
export async function recordTestOutbox(
  prisma: Prismaish,
  input: TestOutboxInput,
  phone: string | null | undefined,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!testOutboxEnabled(env)) return;
  try {
    const [subjectCode, relatedCode] = await Promise.all([
      codeOf(prisma, input.subjectType, input.subjectId),
      codeOf(prisma, input.relatedType, input.relatedId),
    ]);
    const variables: Prisma.InputJsonObject = Object.assign({}, input.variables ?? {});
    await prisma.testOutboxMessage.create({
      data: {
        channel: input.channel,
        template: input.template,
        recipientLast4: phoneLast4(phone),
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        subjectCode,
        relatedType: input.relatedType ?? null,
        relatedId: input.relatedId ?? null,
        relatedCode,
        variables,
        createdAt: now,
      },
    });
    await prisma.testOutboxMessage.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - TEST_OUTBOX_KEEP_MS) } } });
  } catch {
    // The outbox is a test aid: a failure here never stops a message.
  }
}

export interface TestOutboxQuery {
  template?: string;
  /** A record code (JS-…, BZ-…, an interview's code), matched on the subject or the related record. */
  code?: string;
}

const LINK = /^https?:\/\//i;

@Injectable()
export class TestOutboxService {
  constructor(private readonly prisma: PrismaService) {}

  /** C-TestMessages: newest first, at most 200 rows. 404 when not in test mode. */
  async list(q: TestOutboxQuery, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()) {
    if (!testOutboxEnabled(env)) throw new NotFoundException('Not found');
    const template = typeof q.template === 'string' ? q.template.trim() : '';
    const code = typeof q.code === 'string' ? q.code.trim() : '';
    // Only the last 7 days, even when no new message has run the clean-up for a while.
    const where: Prisma.TestOutboxMessageWhereInput = {
      createdAt: { gte: new Date(now.getTime() - TEST_OUTBOX_KEEP_MS) },
      ...(template ? { template } : {}),
      ...(code
        ? {
            OR: [
              { subjectCode: { contains: code, mode: 'insensitive' } },
              { relatedCode: { contains: code, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, templates] = await Promise.all([
      this.prisma.testOutboxMessage.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 }),
      this.prisma.testOutboxMessage.findMany({ distinct: ['template'], select: { template: true }, orderBy: { template: 'asc' } }),
    ]);
    return {
      templates: templates.map((t) => t.template),
      rows: rows.map((r) => {
        const variables = (r.variables && typeof r.variables === 'object' && !Array.isArray(r.variables) ? r.variables : {}) as Record<string, unknown>;
        const links = Object.entries(variables)
          .filter(([, value]) => typeof value === 'string' && LINK.test(value))
          .map(([name, value]) => ({ name, url: value as string }));
        return {
          id: r.id,
          at: r.createdAt.toISOString(),
          channel: r.channel,
          template: r.template,
          recipientLast4: r.recipientLast4,
          subject: { type: r.subjectType, id: r.subjectId, code: r.subjectCode },
          related: r.relatedType ? { type: r.relatedType, id: r.relatedId, code: r.relatedCode } : null,
          variables,
          links,
        };
      }),
    };
  }

  status(env: NodeJS.ProcessEnv = process.env) {
    return { enabled: testOutboxEnabled(env) };
  }
}
