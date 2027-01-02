import { PrismaService } from '../../common/prisma/prisma.service';
import { percent } from './ceo-common';

/**
 * Calls, said two ways and never mixed (owner, 27 Dec 2026). The old "Calls 899" added calls we made to calls people made to us
 * and left out every missed call, so its connect rate meant nothing:
 *   - Calls we made: a call agent rang a person. "Picked up" = the person answered. Connect rate is ONLY this.
 *   - Calls to us: a person rang us. "Picked up" = a call agent answered. The ones nobody answered are the missed calls
 *     (see missed-people.ts), counted as people and as rings.
 * Home and the Calls screen both ask here, so the same days give the same numbers. Calls of staff who have since left
 * still count: the work is counted by the staff id on the row, whether or not the login is still active.
 */
export interface CallSplit {
  made: number;
  madePickedUp: number;
  /** madePickedUp ÷ made, whole percent: calls we made only. */
  madeConnectPercent: number;
  /** Calls to us that a call agent picked up. */
  incomingPickedUp: number;
}

/** The calls the split counts: also the rows behind the numbers on Home, so a number equals its list. */
export const callSplitWhere = (range: { from: Date; to: Date }) => ({ createdAt: { gte: range.from, lte: range.to }, staff: { role: 'call_agent' } });

export async function callSplit(prisma: Pick<PrismaService, 'callRecord'>, range: { from: Date; to: Date }): Promise<CallSplit> {
  const groups = await prisma.callRecord.groupBy({
    by: ['direction', 'answered'],
    where: callSplitWhere(range),
    _count: { _all: true },
  });
  let made = 0;
  let madePickedUp = 0;
  let incomingPickedUp = 0;
  for (const g of groups) {
    const n = g._count._all;
    if (g.direction === 'inbound') {
      if (g.answered) incomingPickedUp += n;
    } else {
      made += n;
      if (g.answered) madePickedUp += n;
    }
  }
  return { made, madePickedUp, madeConnectPercent: percent(madePickedUp, made), incomingPickedUp };
}
