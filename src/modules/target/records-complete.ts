import { PrismaService } from '../../common/prisma/prisma.service';
import { outcomeCoverage } from '../contact-outcome/contact-outcome-coverage';

/**
 * Metric 9, "Records complete" (owner, 21 Dec 2026): of the agent's answered calls and chat rounds, the share with an
 * outcome recorded. This is the ONE place that reads the outcome: it asks `outcomeCoverage(staffId, from, to)` of the
 * contact-outcome module (answered calls and the chat rounds the agent replied to, with the ones that have an outcome).
 */
export interface RecordsCoverage {
  total: number;
  done: number;
}

export async function recordsCompleteFor(
  prisma: PrismaService,
  staffIds: string[],
  range: { start: Date; end: Date },
): Promise<Map<string, RecordsCoverage>> {
  const out = new Map<string, RecordsCoverage>();
  for (const id of staffIds) {
    const c = await outcomeCoverage(prisma, id, range.start, range.end);
    out.set(id, { total: c.answeredCalls + c.chatRounds, done: c.withOutcome });
  }
  return out;
}
