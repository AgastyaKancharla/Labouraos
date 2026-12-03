import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportingScopeService } from '../../modules/staff/reporting-scope.service';
import { RecordWheres, scopeWheres } from '../../modules/ceo-portal/record-scope';

/**
 * A Manager's own records (AGENTS.md §7, Master Guide rev 182): "A Manager
 * reads only their own teams' records, plus records with no owner yet". The
 * owners are those of own-team.ts and the filters those of the Manager's
 * pipeline (record-scope.ts scopeWheres), so the shared routes (GET
 * /job-seekers/:id, /businesses, /search, /calls …) answer a Manager exactly
 * what /manager/* does: his reporting tree (deactivated people included, a
 * leaver's records stay his teams') and records with no owner. Another tree's
 * record is 404, as on the Manager's own profiles.
 */
export async function managerTreeIds(prisma: PrismaService, managerId: string): Promise<string[]> {
  const under = await new ReportingScopeService(prisma).peopleUnder(managerId);
  return [managerId, ...under.filter((id) => id !== managerId)];
}

/** One filter per kind of record: what a Manager may read (his tree's records and unowned ones). */
export async function managerRecordWheres(prisma: PrismaService, managerId: string): Promise<RecordWheres> {
  return scopeWheres({ staffIds: await managerTreeIds(prisma, managerId) });
}

/** A call a Manager may open: made by someone in his tree, or by nobody (no owner yet). */
export function managerCallWhere(treeIds: string[]): Prisma.CallRecordWhereInput {
  return { OR: [{ staffId: { in: treeIds } }, { staffId: null }] };
}
