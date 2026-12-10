import { PrismaService } from '../../common/prisma/prisma.service';

export interface LineRow {
  id: string;
  role: string;
  status: string;
  reportsToId: string | null;
  teamLeadId: string | null;
}

/** Everyone's place in the reporting line, read once. The company is small (tens of people), so one read is cheap. */
export async function loadLine(prisma: PrismaService): Promise<LineRow[]> {
  return prisma.staff.findMany({ select: { id: true, role: true, status: true, reportsToId: true, teamLeadId: true } });
}

/**
 * The person and everyone in their reporting line, both ways: the people above them (bosses, up the chain) and
 * the people below them (anyone who reports to them, directly or through others). Used so a complaint or a case
 * is never routed to, or shown to, someone who has a stake in the person it is about.
 */
export function lineOf(rows: readonly LineRow[], personId: string): Set<string> {
  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  for (const row of rows) {
    for (const parent of new Set([row.reportsToId, row.teamLeadId])) {
      if (!parent) continue;
      parents.set(row.id, [...(parents.get(row.id) ?? []), parent]);
      children.set(parent, [...(children.get(parent) ?? []), row.id]);
    }
  }
  const out = new Set<string>([personId]);
  for (const edges of [parents, children]) {
    const queue = [personId];
    while (queue.length) {
      const next = queue.pop() as string;
      for (const id of edges.get(next) ?? []) {
        if (!out.has(id)) {
          out.add(id);
          queue.push(id);
        }
      }
    }
  }
  return out;
}
