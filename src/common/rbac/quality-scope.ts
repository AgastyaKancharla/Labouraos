import { PrismaService } from '../prisma/prisma.service';
import { managerTreeIds } from './manager-scope';

/** Whose calls a Quality Auditor can audit: call agents, field agents and Team Leads. Never Managers, never other auditors. */
export const QUALITY_AUDITABLE_ROLES: readonly string[] = ['call_agent', 'field_agent', 'team_lead'];

/**
 * The Quality Auditor's scope (owner, 9 Dec 2026): the call agents, field agents and Team Leads under the ONE
 * Manager he reports to, worked out live from the reporting line and never stored (so an agent who moves teams,
 * or an auditor who moves to another Manager, follows at once). Deactivated people stay in it: a leaver's old
 * calls are still his Manager's. Not in it: the Manager himself, the auditor, other auditors, anyone under another
 * Manager. An auditor with no active Manager line has an empty scope (default-deny).
 */
export async function qualityAuditorScopeIds(prisma: PrismaService, auditorId: string): Promise<string[]> {
  const auditor = await prisma.staff.findUnique({
    where: { id: auditorId },
    select: { role: true, reportsToId: true, reportsTo: { select: { role: true } } },
  });
  if (!auditor || auditor.role !== 'quality_auditor' || !auditor.reportsToId || auditor.reportsTo?.role !== 'manager') return [];
  const tree = (await managerTreeIds(prisma, auditor.reportsToId)).filter((id) => id !== auditor.reportsToId && id !== auditorId);
  if (tree.length === 0) return [];
  const rows = await prisma.staff.findMany({ where: { id: { in: tree }, role: { in: [...QUALITY_AUDITABLE_ROLES] } }, select: { id: true } });
  return rows.map((r) => r.id);
}
