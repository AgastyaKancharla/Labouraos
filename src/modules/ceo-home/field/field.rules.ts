/** CEO Home section 7 "Field" (approved design, 28 Dec 2026). Pure: the sums behind the four tiles and the strip. */

export const VISIT_GROUPS = ['interested_later', 'owner_not_there', 'not_interested', 'onboarded', 'no_outcome'] as const;
export type VisitGroup = (typeof VISIT_GROUPS)[number];
export const FIELD_CHECK_KINDS = ['visit_short', 'visit_far_from_pin'] as const;

export function visitsByOutcome(outcomes: readonly (string | null)[]): Record<VisitGroup, number> {
  const out: Record<VisitGroup, number> = { interested_later: 0, owner_not_there: 0, not_interested: 0, onboarded: 0, no_outcome: 0 };
  for (const o of outcomes) out[(VISIT_GROUPS as readonly string[]).includes(o ?? '') ? (o as VisitGroup) : 'no_outcome'] += 1;
  return out;
}

/** Shops counted under the agent who left, the most shops first. */
export function shopsByAgent(shops: readonly { agentId: string; agentName: string }[]) {
  const agents = new Map<string, { name: string; shops: number }>();
  for (const s of shops) {
    const row = agents.get(s.agentId) ?? { name: s.agentName, shops: 0 };
    row.shops += 1;
    agents.set(s.agentId, row);
  }
  return [...agents.values()].sort((a, b) => b.shops - a.shops || a.name.localeCompare(b.name));
}
