import { Logger } from '@nestjs/common';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import type { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Each ring of one agent's phone (owner, 28 Dec 2026). One row per call and agent, so a repeated delivery changes nothing.
 * Only a keyed hash of the caller's number is kept. Neither function throws: losing a ring count must never turn the phone
 * system's delivery into an error.
 */
const logger = new Logger('AgentRing');
/** How far from a call report's own time a ring may be when the report does not carry the ring's call id. */
const MATCH_MARGIN_MS = 10 * 60_000;

const failed = (what: string, error: unknown) => logger.warn(`${what}: ${error instanceof Error ? error.message : 'unknown error'}`);

export async function recordRing(prisma: PrismaService, ring: { staffId: string; callId: string; phone: string | null; at: Date }): Promise<void> {
  try {
    await prisma.agentRing.createMany({
      data: [{ staffId: ring.staffId, providerCallId: ring.callId, customerPhoneHash: ring.phone ? phoneProofHash(ring.phone) : null, rangAt: ring.at }],
      skipDuplicates: true,
    });
  } catch (error) {
    failed('Ring not recorded', error);
  }
}

export interface CallEnd {
  /** Every id the report gives for the call. */
  callIds: (string | null | undefined)[];
  /** The caller's number, to find the rings when no id matches. */
  phone: string | null;
  at: Date;
  durationSec?: number | null;
  /** The call was answered (by `answeredBy`, or by somebody we do not know). */
  answered: boolean;
  answeredBy?: string | null;
}

/** The call is over: whoever answered it answered their ring; everyone else who was rung missed it. An answer is never undone. */
export async function settleRings(prisma: PrismaService, end: CallEnd): Promise<void> {
  try {
    const ids = end.callIds.filter((v): v is string => Boolean(v));
    const select = { id: true, staffId: true } as const;
    let rings = await prisma.agentRing.findMany({ where: { providerCallId: { in: ids } }, select });
    if (!rings.length && end.phone) {
      // Only rings no report has settled yet, so an earlier call from the same number is left as it was.
      const spread = (end.durationSec ?? 0) * 1000 + MATCH_MARGIN_MS;
      rings = await prisma.agentRing.findMany({
        where: {
          customerPhoneHash: phoneProofHash(end.phone),
          outcome: 'unknown',
          rangAt: { gte: new Date(end.at.getTime() - spread), lte: new Date(end.at.getTime() + spread) },
        },
        select,
      });
    }
    const answered = rings.filter((r) => end.answered && r.staffId === end.answeredBy).map((r) => r.id);
    const missed = rings.filter((r) => !answered.includes(r.id)).map((r) => r.id);
    if (answered.length) await prisma.agentRing.updateMany({ where: { id: { in: answered } }, data: { outcome: 'answered', answeredAt: end.at } });
    if (missed.length) await prisma.agentRing.updateMany({ where: { id: { in: missed }, outcome: { not: 'answered' } }, data: { outcome: 'missed' } });
  } catch (error) {
    failed('Rings not settled', error);
  }
}
