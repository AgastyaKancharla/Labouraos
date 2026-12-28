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
  /** Every call with this person in the log, newest first. */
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
 * Owner, 28 Dec 2026: one line per person (their record, else their number), like a phone book; the line's dropdown is the
 * whole history with them. Lines come in the order of each person's newest call.
 */
export function groupCalls<T extends GroupableCall>(rows: T[]): CallGroup<T>[] {
  const groups = new Map<string, CallGroup<T>>();
  for (const r of [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const key = callerKey(r);
    const found = groups.get(key);
    if (found) found.calls.push(r);
    else groups.set(key, { key, calls: [r] });
  }
  return [...groups.values()];
}
