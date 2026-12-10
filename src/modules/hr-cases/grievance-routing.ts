import { LineRow, lineOf } from './reporting-line';

export interface RoutingInput {
  /** The person complained about, when there is one. */
  about: LineRow | null;
  raisedByStaffId: string;
  staff: readonly LineRow[];
  /** Open grievances each person already owns (to share the work). */
  openCounts: ReadonlyMap<string, number>;
}

/** Why no owner was found (the screen tells HR to ask the CEO to arrange it by hand). */
export class NoGrievanceOwner extends Error {}

/**
 * Who owns a staff grievance (plan 4.2, 4.3 and Q-N11): HR first, else the CEO. Never the person complained
 * about nor anyone in their reporting line (above or below them), and never the person who raised it.
 * A complaint about the HR person goes straight to the CEO, and a complaint about a CEO goes to the other CEO.
 * HR people are shared out by who has the fewest open grievances, then by staff id, so the answer never
 * depends on the order the database returns.
 *
 * The CEO is the end of the line for every complaint, so he is excluded only when he IS the person
 * complained about (or raised it); sitting above the person in the reporting line does not bar him,
 * because "HR, else CEO" would otherwise have nowhere to go.
 */
export function pickGrievanceOwner(input: RoutingInput): string {
  const { about, raisedByStaffId, staff, openCounts } = input;
  const blocked = about ? lineOf(staff, about.id) : new Set<string>();
  const pick = (role: string, barLine: boolean): string | null => {
    const candidates = staff
      .filter((s) => s.role === role && s.status === 'active' && s.id !== raisedByStaffId)
      .filter((s) => (barLine ? !blocked.has(s.id) : s.id !== about?.id))
      .sort((a, b) => (openCounts.get(a.id) ?? 0) - (openCounts.get(b.id) ?? 0) || a.id.localeCompare(b.id));
    return candidates[0]?.id ?? null;
  };
  const hr = about?.role === 'hr' ? null : pick('hr', true);
  const owner = hr ?? pick('ceo', false);
  if (!owner) throw new NoGrievanceOwner('Nobody can take this complaint');
  return owner;
}

/**
 * Who may open a grievance: never the person complained about nor anyone in their line (the CEO excepted
 * unless he is the person complained about), and a complaint about the HR person is the CEO's alone.
 */
export function canSeeGrievance(viewer: { id: string; role: string }, about: LineRow | null, staff: readonly LineRow[], ownerStaffId: string): boolean {
  if (viewer.id === ownerStaffId) return true;
  if (!about) return viewer.role === 'hr' || viewer.role === 'ceo';
  if (viewer.id === about.id) return false;
  if (viewer.role === 'ceo') return true;
  if (viewer.role !== 'hr') return false;
  if (about.role === 'hr') return false;
  return !lineOf(staff, about.id).has(viewer.id);
}
