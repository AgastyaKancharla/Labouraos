import { PrismaService } from '../../common/prisma/prisma.service';
import { BusinessOwnerFields, businessOwners } from '../../common/rbac/own-team';
import { StaffDirectory } from '../notification/staff-directory';

/**
 * Who a business's "Team Lead check" waits for (owner decision, 5 Dec 2026; AGENTS.md §6 Businesses):
 *
 * - the onboarding agent's Team Lead (the account agent, else the agent who created the lead —
 *   `businessOwners`);
 * - an agent with no (active) Team Lead who reports to a Manager → that Manager;
 * - an agent who reports to the CEO, a CEO account, an owner account, or a business nobody
 *   onboarded → the CEO queue (any CEO may decide; a CEO may approve one onboarded by a CEO
 *   account — there are only the two owners);
 * - a Team Lead who onboarded it himself → his Manager (else the CEO); a Manager, Finance → the CEO.
 *
 * Nothing is stored: the route is worked out from the reporting line every time, so a business
 * already waiting goes to the right queue as soon as this runs (no migration, no auto-approval).
 * The reporting line is walked like the bells walk it (StaffDirectory.chainOf: reportsToId, or
 * teamLeadId for an agent); someone who has left (not active) is skipped.
 */
export type BusinessCheckTo = 'team_lead' | 'manager' | 'ceo';

export interface BusinessCheckRoute {
  to: BusinessCheckTo;
  /** The Team Lead or Manager it waits for; null for the CEO queue (every CEO). */
  staffId: string | null;
  name: string | null;
  /** Who onboarded it (the account agent, else the lead's creator); null when nobody did. */
  onboardedBy: { id: string; name: string; role: string; ownerAccount: boolean } | null;
  /** "Waiting for the CEO's check" / "Waiting for the Team Lead's check (Asha)". */
  label: string;
}

const AGENT_ROLES = ['call_agent', 'field_agent'];

export function businessCheckLabel(to: BusinessCheckTo, name: string | null): string {
  if (to === 'ceo') return "Waiting for the CEO's check";
  const who = to === 'manager' ? "the Manager's" : "the Team Lead's";
  return `Waiting for ${who} check${name ? ` (${name})` : ''}`;
}

export function businessCheckRoute(business: BusinessOwnerFields, dir: StaffDirectory): BusinessCheckRoute {
  const onboarderId = businessOwners(business)[0] ?? null;
  const person = dir.get(onboarderId);
  const onboardedBy = person ? { id: person.id, name: person.name, role: person.role, ownerAccount: Boolean(person.isOwnerAccount) } : null;
  const route = (to: BusinessCheckTo, staff: { id: string; name: string } | null): BusinessCheckRoute => ({
    to,
    staffId: staff?.id ?? null,
    name: staff?.name ?? null,
    onboardedBy,
    label: businessCheckLabel(to, staff?.name ?? null),
  });
  const ceo = route('ceo', null);
  if (!person || person.role === 'ceo' || person.isOwnerAccount) return ceo;
  const chain = dir.chainOf(person.id);
  const active = <T extends { status: string }>(row: T | null): T | null => (row && row.status === 'active' ? row : null);
  if (AGENT_ROLES.includes(person.role)) {
    const lead = active(chain.teamLead);
    if (lead) return route('team_lead', lead);
  }
  if (AGENT_ROLES.includes(person.role) || person.role === 'team_lead') {
    const manager = active(chain.manager);
    if (manager) return route('manager', manager);
  }
  return ceo;
}

/**
 * Owner decision 5 Dec 2026 (AGENTS.md §7): a Team Lead may not approve a business he onboarded
 * himself — his Manager does (the CEO may too). "Onboarded" is the same person the route uses:
 * the account agent, else the agent who created the lead.
 */
export const TL_OWN_BUSINESS_MESSAGE = 'You onboarded this business yourself, so you cannot approve it. Your Manager checks it.';
export function teamLeadOnboardedHimself(business: BusinessOwnerFields, actor: { id: string; role: string }): boolean {
  return actor.role === 'team_lead' && businessOwners(business)[0] === actor.id;
}

/** True when the route's queue is the viewer's own ("Waiting for your check"). */
export function checkWaitsFor(route: BusinessCheckRoute, viewer: { id: string; role: string } | null | undefined): boolean {
  if (!viewer) return false;
  if (route.to === 'ceo') return viewer.role === 'ceo';
  return route.staffId === viewer.id;
}

/** Everyone's reporting line in one query (the company is small), for routing many businesses at once. */
export async function loadCheckDirectory(prisma: Pick<PrismaService, 'staff'>): Promise<StaffDirectory> {
  const rows = await prisma.staff.findMany({
    select: { id: true, code: true, name: true, role: true, status: true, reportsToId: true, teamLeadId: true, isOwnerAccount: true },
  });
  return new StaffDirectory(rows);
}

/** The route for every business given, keyed by business id. */
export async function businessCheckRoutes(
  prisma: Pick<PrismaService, 'staff'>,
  businesses: Array<BusinessOwnerFields & { id: string }>,
): Promise<Map<string, BusinessCheckRoute>> {
  if (!businesses.length) return new Map();
  const dir = await loadCheckDirectory(prisma);
  return new Map(businesses.map((b) => [b.id, businessCheckRoute(b, dir)]));
}

/**
 * Owner decision 5 Dec 2026 (CEO test C2-15): a check routed to the CEO (nobody's Team Lead) can be
 * cleared by a CEO with a written reason, ticking what was actually verified — instead of the
 * Team Lead's own steps (his answered verification call for a business without documents; the small
 * business checks with the Team Lead's video call). Audited as an override. The Team Lead path is
 * unchanged, and a Manager or Team Lead can never use it.
 * 18 Dec 2026 (owner: no Team Lead check): Approve no longer asks for those steps, so the override
 * skips nothing; it is still accepted (and audited) so an older screen's request keeps working.
 */
export const CEO_OVERRIDE_CHECKS = {
  spoke_to_owner: 'Spoke to the owner',
  owner_id_seen: "Saw the owner's ID",
  workplace_seen: 'Saw the workplace (visit, photo or video)',
  address_confirmed: 'Confirmed the address',
  business_proof_seen: 'Saw a business proof (licence, GST, bills, UPI)',
  knows_owner_personally: 'Knows the owner personally',
} as const;
export type CeoOverrideCheck = keyof typeof CEO_OVERRIDE_CHECKS;
export const CEO_OVERRIDE_MIN_REASON = 10;

export interface CeoOverride {
  reason: string;
  verified: CeoOverrideCheck[];
}

/** The override as sent (`{ reason, verified? }`), checked; null when none was sent. Throws a plain Error with the reason. */
export function parseCeoOverride(raw: unknown): CeoOverride | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('override must be { reason, verified }');
  const { reason, verified } = raw as { reason?: unknown; verified?: unknown };
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (text.length < CEO_OVERRIDE_MIN_REASON) throw new Error(`Write why you approve without the checks (at least ${CEO_OVERRIDE_MIN_REASON} characters)`);
  if (text.length > 1000) throw new Error('The reason is too long (1000 characters at most)');
  if (verified !== undefined && !Array.isArray(verified)) throw new Error('verified must be a list');
  const ticks = [...new Set((verified as unknown[] | undefined) ?? [])];
  for (const tick of ticks) {
    if (typeof tick !== 'string' || !(tick in CEO_OVERRIDE_CHECKS)) throw new Error(`Unknown check '${String(tick)}'`);
  }
  return { reason: text, verified: ticks as CeoOverrideCheck[] };
}
