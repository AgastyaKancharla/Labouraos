import { istDateKey } from '../../../lib/format/date';

/** The fields the grouping needs from a row of GET /call-tab/recent. */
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
  /** IST day of the calls in the group (one group never spans two days). */
  day: string;
  /** Newest first; calls[0] is the one the row shows. */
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
 * Owner, 20 Dec 2026: like a phone's call log, every call with the same person on the same day is ONE row with a count
 * ("Ravi (4)"); pressing it lists each call (missed, received, dialled), its time, length and recording. The row sits
 * where the person's newest call is. `rows` must be newest first (as the server sends them).
 */
export function groupCalls<T extends GroupableCall>(rows: T[]): CallGroup<T>[] {
  const groups: CallGroup<T>[] = [];
  const byKey = new Map<string, CallGroup<T>>();
  for (const r of rows) {
    const day = istDateKey(r.at);
    const key = `${day}|${callerKey(r)}`;
    const found = byKey.get(key);
    if (found) {
      found.calls.push(r);
      continue;
    }
    const group: CallGroup<T> = { key, day, calls: [r] };
    byKey.set(key, group);
    groups.push(group);
  }
  return groups;
}
