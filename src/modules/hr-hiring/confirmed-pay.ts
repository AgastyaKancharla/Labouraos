import { PrismaService } from '../../common/prisma/prisma.service';

/** A claim older than this with no salary row is a call that died half way: the CEO may apply again. */
export const CONFIRMED_PAY_CLAIM_STALE_MINUTES = 5;

/**
 * Joiners whose confirmed pay is waiting for the CEO: login made, probation confirmed (`StaffProfile.confirmedOn`),
 * and the confirmed pay not yet applied. "Applied" means a salary row at the confirmed amount exists (this also
 * recognises pay set earlier on the salary screen, before the one-click flow existed) or a fresh claim is in progress.
 */
export async function pendingConfirmedPay(prisma: PrismaService, now: Date, onlyId?: string) {
  const stale = new Date(now.getTime() - CONFIRMED_PAY_CLAIM_STALE_MINUTES * 60_000);
  const rows = await prisma.hrJoinerRequest.findMany({
    where: { id: onlyId, status: 'login_created', staffId: { not: null }, confirmedPaise: { not: null }, OR: [{ confirmedPayAppliedAt: null }, { confirmedPayAppliedAt: { lt: stale } }] },
    orderBy: { createdAt: 'asc' },
  });
  const staffIds = rows.map((r) => r.staffId).filter((i): i is string => Boolean(i));
  if (staffIds.length === 0) return { rows: [], confirmedOn: new Map<string, Date>() };
  const [salaries, profiles] = await Promise.all([
    prisma.staffSalary.findMany({ where: { staffId: { in: staffIds } }, select: { staffId: true, monthlyPaise: true } }),
    prisma.staffProfile.findMany({ where: { staffId: { in: staffIds }, confirmedOn: { not: null } }, select: { staffId: true, confirmedOn: true } }),
  ]);
  const applied = new Set(salaries.map((s) => `${s.staffId}:${s.monthlyPaise}`));
  const confirmedOn = new Map<string, Date>();
  for (const p of profiles) if (p.confirmedOn) confirmedOn.set(p.staffId, p.confirmedOn);
  const due = rows.filter((r) => r.staffId && confirmedOn.has(r.staffId) && !applied.has(`${r.staffId}:${r.confirmedPaise}`));
  return { rows: due, confirmedOn };
}
