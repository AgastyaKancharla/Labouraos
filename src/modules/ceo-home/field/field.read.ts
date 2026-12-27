import type { PrismaService } from '../../../common/prisma/prisma.service';
import { onePerShop } from '../../field-visit/revisit-shops';
import { NOT_OWNER_ACCOUNT } from '../../staff/owner-account';
import { FIELD_CHECK_KINDS, shopsByAgent, visitsByOutcome } from './field.rules';

/** `from` / `to` are instants, `to` exclusive. Visits follow them; agents, shops and flags are "right now". */
export async function fieldSummary(prisma: PrismaService, range: { from: Date; to: Date }) {
  const [agents, visits, orphaned, flags, assigned] = await Promise.all([
    prisma.staff.findMany({
      where: { role: 'field_agent', ...NOT_OWNER_ACCOUNT },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, status: true, deactivatedAt: true },
    }),
    prisma.businessVisit.findMany({
      orderBy: { visitedAt: 'desc' },
      select: { businessId: true, shopName: true, latitude: true, longitude: true, outcome: true, visitedAt: true, revisitClosedAt: true, staffId: true },
    }),
    prisma.business.findMany({
      where: { anonymisedAt: null, accountAgentId: { not: null } },
      select: { accountAgentId: true },
    }),
    prisma.reviewFlag.groupBy({ by: ['kind'], where: { status: 'open', kind: { in: [...FIELD_CHECK_KINDS] } }, _count: { _all: true } }),
    prisma.visitAssignment.findMany({
      where: { status: { notIn: ['completed', 'cancelled'] }, assignedStaff: { is: { status: 'active' } } },
      select: { businessId: true },
    }),
  ]);
  const holderIds = [...new Set(orphaned.map((b) => b.accountAgentId as string))];
  const holders = await prisma.staff.findMany({ where: { id: { in: holderIds } }, select: { id: true, name: true, status: true } });
  const gone = new Map(holders.filter((h) => h.status !== 'active').map((h) => [h.id, h.name]));
  const shops = orphaned.filter((b) => gone.has(b.accountAgentId as string)).map((b) => ({ agentId: b.accountAgentId as string, agentName: gone.get(b.accountAgentId as string) as string }));

  const active = agents.filter((a) => a.status === 'active');
  const activeIds = new Set(active.map((a) => a.id));
  const assignedShops = new Set(assigned.map((a) => a.businessId));
  // A shop counts once, as its latest visit left it.
  const nobodyGoingBack = onePerShop(visits).filter(
    (v) => v.outcome === 'interested_later' && !v.revisitClosedAt && !(v.staffId && activeIds.has(v.staffId)) && !(v.businessId && assignedShops.has(v.businessId)),
  ).length;

  const inRange = visits.filter((v) => v.visitedAt >= range.from && v.visitedAt < range.to);
  const checks = Object.fromEntries(FIELD_CHECK_KINDS.map((k) => [k, flags.find((f) => f.kind === k)?._count._all ?? 0])) as Record<(typeof FIELD_CHECK_KINDS)[number], number>;
  return {
    agents: {
      active: active.length,
      switchedOff: agents
        .filter((a) => a.status === 'deactivated')
        .sort((a, b) => (b.deactivatedAt?.getTime() ?? 0) - (a.deactivatedAt?.getTime() ?? 0))
        .map((a) => ({ code: a.code, name: a.name, at: a.deactivatedAt?.toISOString() ?? null })),
    },
    visits: { count: inRange.length, allDays: visits.length, byOutcome: visitsByOutcome(inRange.map((v) => v.outcome)) },
    shopsWithoutAgent: { count: shops.length, byAgent: shopsByAgent(shops) },
    visitsToCheck: { count: checks.visit_short + checks.visit_far_from_pin, visitShort: checks.visit_short, visitFarFromPin: checks.visit_far_from_pin },
    nobodyGoingBack,
  };
}
