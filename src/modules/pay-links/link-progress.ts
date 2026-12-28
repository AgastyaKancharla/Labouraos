import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Owner, 28 Dec 2026: every link button shows Sent · Opened · (Consent | Signed | Paid). Read-only; worked out from the
 * records each time. `sentAt`: a message that carried the link went (a copy alone is not "sent"). `openedAt`: the page was
 * open. `here`: the person had it open in the last 2 minutes and this step is not done yet (the half dot).
 */
export interface LinkProgress {
  sentAt: Date | null;
  openedAt: Date | null;
  lastSeenAt: Date | null;
  done: boolean;
  here: boolean;
}

export const ON_PAGE_MS = 2 * 60_000;

/** The audit action written once when a payment's pay page is first opened (upi-collection.service.ts). */
export const PAY_PAGE_OPENED = 'payment.page_opened';

const NOT_SENT = ['failed', 'blocked'];
const PAID = ['succeeded', 'completed'];

export function progressOf(now: Date, sentAt: Date | null, openedAt: Date | null, lastSeenAt: Date | null, done: boolean, atStep = true): LinkProgress {
  const seen = lastSeenAt ?? openedAt;
  return { sentAt, openedAt, lastSeenAt: seen, done, here: !done && atStep && Boolean(seen && now.getTime() - seen.getTime() < ON_PAGE_MS) };
}

const latest = (dates: (Date | null | undefined)[]): Date | null =>
  dates.reduce<Date | null>((best, d) => (d && (!best || d > best) ? d : best), null);

export interface PaymentLinkFacts {
  id: string;
  code: string;
  status: string;
  expectedAmountPaise: number | null;
  amount: number;
}

/** For a set of payment requests: when their link last went, when their pay page was first opened, and whether one is paid. */
export async function paymentLinkFacts(prisma: PrismaService, payments: PaymentLinkFacts[]) {
  const [messages, opens] = payments.length
    ? await Promise.all([
        prisma.messageLog.findMany({
          where: { relatedType: 'payment', relatedId: { in: payments.map((p) => p.id) }, status: { notIn: NOT_SENT } },
          select: { relatedId: true, createdAt: true },
        }),
        prisma.auditLog.findMany({
          where: { action: PAY_PAGE_OPENED, entityType: 'Payment', entityCode: { in: payments.map((p) => p.code) } },
          select: { entityCode: true, createdAt: true },
        }),
      ])
    : [[], []];
  return (some: PaymentLinkFacts[]) => {
    const ids = new Set(some.map((p) => p.id));
    const codes = new Set(some.map((p) => p.code));
    return {
      sentAt: latest(messages.filter((m) => m.relatedId && ids.has(m.relatedId)).map((m) => m.createdAt)),
      openedAt: latest(opens.filter((o) => codes.has(o.entityCode)).map((o) => o.createdAt)),
      paid: some.some((p) => PAID.includes(p.status)),
    };
  };
}

/** The last time one of these link messages went to this record. */
export async function messageSentAt(prisma: PrismaService, subjectType: string, subjectId: string, templates: string[]): Promise<Date | null> {
  const row = await prisma.messageLog.findFirst({
    where: { subjectType, subjectId, template: { in: templates }, status: { notIn: NOT_SENT } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}

export async function publicLinksOf(prisma: PrismaService, purpose: 'registration' | 'business_agreement', subjectType: string, subjectId: string) {
  return prisma.publicLink.findMany({
    where: { purpose, subjectType, subjectId },
    select: { openedAt: true, lastSeenAt: true, metadata: true },
  });
}

export const openedOf = (links: { openedAt: Date | null; lastSeenAt: Date | null }[]) => latest(links.map((l) => l.openedAt ?? l.lastSeenAt));
export const seenOf = (links: { openedAt: Date | null; lastSeenAt: Date | null }[]) => latest(links.map((l) => l.lastSeenAt ?? l.openedAt));
export const newest = latest;
