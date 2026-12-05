import { DAY_MS } from './ceo-common';

/** One opening filled: the placement's fee-paid time and its vacancy. */
export interface FillRow {
  paidAt: Date | null;
  vacancyId: string;
  vacancy: { createdAt: Date };
}

type StatusHistoryReader = {
  statusHistory: {
    findMany(args: {
      where: { subjectType: string; subjectId: { in: string[] }; toStatus: string };
      select: { subjectId: true; changedAt: true };
    }): Promise<Array<{ subjectId: string; changedAt: Date }>>;
  };
};

/**
 * "Time to fill" (CEO check 5 Dec 2026), one calculation for the CEO Command Center, C-Vacancies
 * and the Manager's "Days to fill a job opening": from the vacancy's FIRST opening (its earliest
 * move to "open"; an edit that sends it back for the owner's confirmation does not restart the
 * clock) to the fee-paid fill (Placement.paidAt; owner, 1 Dec: an opening is filled once the fee
 * is paid). Average of the exact durations, to one decimal place (2 Dec 15:40 → 4 Dec 23:55 is
 * 2.3 days, not 1 or 2). A vacancy with no "open" in its history counts from when it was created.
 */
export async function averageDaysToFill(db: StatusHistoryReader, fills: readonly FillRow[]): Promise<number | null> {
  const paid = fills.filter((f): f is FillRow & { paidAt: Date } => f.paidAt !== null);
  if (!paid.length) return null;
  const opened = await firstOpenedAt(db, [...new Set(paid.map((f) => f.vacancyId))]);
  const days = paid.map((f) => Math.max(0, f.paidAt.getTime() - (opened.get(f.vacancyId) ?? f.vacancy.createdAt).getTime()) / DAY_MS);
  return roundDays(days.reduce((a, b) => a + b, 0) / days.length);
}

/** The same, per group (C-Vacancies "time to fill by trade"). */
export async function averageDaysToFillBy(db: StatusHistoryReader, fills: readonly FillRow[], key: (f: FillRow) => string): Promise<Map<string, number>> {
  const paid = fills.filter((f): f is FillRow & { paidAt: Date } => f.paidAt !== null);
  const opened = await firstOpenedAt(db, [...new Set(paid.map((f) => f.vacancyId))]);
  const groups = new Map<string, number[]>();
  for (const f of paid) {
    const list = groups.get(key(f)) ?? [];
    list.push(Math.max(0, f.paidAt.getTime() - (opened.get(f.vacancyId) ?? f.vacancy.createdAt).getTime()) / DAY_MS);
    groups.set(key(f), list);
  }
  return new Map([...groups].map(([k, list]) => [k, roundDays(list.reduce((a, b) => a + b, 0) / list.length)]));
}

export function roundDays(days: number): number {
  return Math.round(days * 10) / 10;
}

async function firstOpenedAt(db: StatusHistoryReader, vacancyIds: string[]): Promise<Map<string, Date>> {
  if (!vacancyIds.length) return new Map();
  const rows = (await db.statusHistory.findMany({ where: { subjectType: 'vacancy', subjectId: { in: vacancyIds }, toStatus: 'open' }, select: { subjectId: true, changedAt: true } })) ?? [];
  const first = new Map<string, Date>();
  for (const r of rows) {
    const seen = first.get(r.subjectId);
    if (!seen || r.changedAt < seen) first.set(r.subjectId, r.changedAt);
  }
  return first;
}
