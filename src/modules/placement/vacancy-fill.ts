import { Prisma } from '@prisma/client';
import { recordStatusChange } from '../../common/status-history/status-history.helper';

/**
 * A vacancy's opening is filled by a placement whose fee is paid and whose worker still holds the
 * seat (owner 1 Dec; CEO check 4 Dec) — the same rule as the "2 of 2 filled" count.
 */
export const FILLS_A_SEAT: Prisma.PlacementWhereInput = { paidAt: { not: null }, status: { in: ['confirmed', 'active', 'completed'] } };
/** A placement that still holds its seat (waiting for the fee included). */
export const HOLDS_A_SEAT: Prisma.PlacementWhereInput = { status: { notIn: ['cancelled', 'dropped_out', 'replaced', 'rejected'] } };
/** The status-history reasons this rule writes; only a vacancy it closed is reopened by it. */
export const AUTO_FILLED_REASON = 'all_positions_filled';
export const AUTO_REOPENED_REASON = 'position_open_again';

type Db = Prisma.TransactionClient;

/**
 * C2-05 (CEO check 5 Dec 2026): when the filled count reaches the headcount the vacancy closes as
 * filled (leaves "open vacancies / positions" and matching); if a hire is then refunded or the
 * worker leaves (fewer seats held than the headcount) a vacancy this rule closed opens again —
 * unless a replacement search took over (a replacement vacancy for one of its placements).
 * Replacement vacancies keep their own rule (filled at selection). Idempotent.
 */
export async function syncVacancyFill(db: Db, vacancyId: string, now: Date = new Date()): Promise<'filled' | 'reopened' | null> {
  const v = await db.vacancy.findUnique({ where: { id: vacancyId }, select: { id: true, status: true, headcount: true, replacementForPlacementId: true } });
  if (!v || v.replacementForPlacementId) return null;
  const headcount = Math.max(1, v.headcount ?? 1);
  if (v.status === 'open') {
    const filled = await db.placement.count({ where: { vacancyId: v.id, ...FILLS_A_SEAT } });
    if (filled < headcount) return null;
    const changed = await db.vacancy.updateMany({ where: { id: v.id, status: 'open' }, data: { status: 'filled' } });
    if (changed.count !== 1) return null;
    await recordStatusChange(db, { subjectType: 'vacancy', subjectId: v.id, fromStatus: 'open', toStatus: 'filled', changedByStaffId: null, reason: AUTO_FILLED_REASON, changedAt: now });
    return 'filled';
  }
  if (v.status === 'filled') {
    const last = await db.statusHistory.findFirst({ where: { subjectType: 'vacancy', subjectId: v.id }, orderBy: { changedAt: 'desc' }, select: { toStatus: true, reason: true } });
    if (!last || last.toStatus !== 'filled' || last.reason !== AUTO_FILLED_REASON) return null;
    const held = await db.placement.count({ where: { vacancyId: v.id, ...HOLDS_A_SEAT } });
    if (held >= headcount) return null;
    const replacing = await db.vacancy.count({ where: { replacementForPlacement: { vacancyId: v.id }, status: { notIn: ['cancelled'] } } });
    if (replacing > 0) return null;
    const changed = await db.vacancy.updateMany({ where: { id: v.id, status: 'filled' }, data: { status: 'open' } });
    if (changed.count !== 1) return null;
    await recordStatusChange(db, { subjectType: 'vacancy', subjectId: v.id, fromStatus: 'filled', toStatus: 'open', changedByStaffId: null, reason: AUTO_REOPENED_REASON, changedAt: now });
    return 'reopened';
  }
  return null;
}

/** The candidates for syncVacancyFill: open fresh vacancies with a paid seat, and those it closed. */
export async function vacanciesToSync(db: Pick<Db, 'vacancy'>): Promise<string[]> {
  const rows = await db.vacancy.findMany({
    where: {
      replacementForPlacementId: null,
      OR: [{ status: 'open', placements: { some: FILLS_A_SEAT } }, { status: 'filled' }],
    },
    select: { id: true },
    take: 2000,
  });
  return rows.map((r) => r.id);
}
