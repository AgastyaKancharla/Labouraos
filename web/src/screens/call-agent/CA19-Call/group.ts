import { istDateKey } from '../../../lib/format/date';

/** The fields the grouping needs from a row of the call log. */
export interface GroupableCall {
  id: string;
  at: string;
  subjectType: string | null;
  subjectId: string | null;
  phone?: string | null;
  last4?: string | null;
}

export interface CallGroup<T extends GroupableCall> {
  key: string;
  /** The calls of this line, newest first. */
  calls: T[];
}

/**
 * Who a call was with: the record, else the whole number, else the last 4 digits. Two calls with only the same last 4
 * digits are kept apart (they may be different numbers), so a call with neither record nor number is its own group.
 */
export function callerKey(r: GroupableCall): string {
  if (r.subjectType && r.subjectId) return `rec:${r.subjectType}:${r.subjectId}`;
  const digits = (r.phone ?? '').replace(/\D/g, '').slice(-10);
  if (digits.length === 10) return `num:${digits}`;
  return `row:${r.id}`;
}

/**
 * The Assigned calls tab: one line per person, newest ring first. `people` has one row a person (his newest open ring);
 * `toReturn` is every missed ring nobody has called back. A person called back, picked up or not, is off the list.
 */
export function assignedLines<T extends GroupableCall>(people: T[], toReturn: T[]): CallGroup<T>[] {
  const rings = new Map<string, T[]>();
  for (const r of toReturn) rings.set(callerKey(r), [...(rings.get(callerKey(r)) ?? []), r]);
  return people
    .filter((p) => rings.has(callerKey(p)))
    .map((p) => ({ key: `assigned:${callerKey(p)}`, calls: rings.get(callerKey(p))!.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) }))
    .sort((a, b) => Date.parse(b.calls[0]!.at) - Date.parse(a.calls[0]!.at));
}

/**
 * The lines of a phone's call list, newest first: calls of the same kind with the same person that come right after each
 * other on one day are one line. The key is the oldest call's, so a line stays open when a new call joins it.
 */
export function phoneLines<T extends GroupableCall & { kind?: string; direction: string }>(rows: T[]): CallGroup<T>[] {
  const lines: CallGroup<T>[] = [];
  let prev = '';
  for (const r of [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const same = `${callerKey(r)}|${r.kind ?? r.direction}|${istDateKey(r.at)}`;
    if (same === prev) lines.at(-1)!.calls.push(r);
    else lines.push({ key: '', calls: [r] });
    prev = same;
  }
  return lines.map((l) => ({ ...l, key: `${l.calls.at(-1)!.kind ?? ''}:${l.calls.at(-1)!.id}` }));
}
