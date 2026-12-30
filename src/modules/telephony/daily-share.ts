import { istDayStart } from '../whatsapp-inbox/whatsapp-inbox-view';

const DAY_MS = 24 * 60 * 60_000;

/** When this shift last ended: today's end once it has passed, else the end of the same shift the day before. */
export function lastShiftEnd(now: Date, shift: { end: string }): Date {
  const [hour, minute] = shift.end.split(':').map(Number);
  const today = istDayStart(now).getTime() + (hour * 60 + minute) * 60_000;
  return new Date(today <= now.getTime() ? today : today - DAY_MS);
}

export interface GivenRow {
  /** One person, however often they rang. */
  key: string;
  staffId: string;
  /** When they rang. */
  createdAt: Date;
  /** When it was given to the agent (today). */
  assignedAt: Date;
}

/**
 * How many people each agent was given from the pile today: people who rang before today's shift started. Someone given only
 * because they rang again during the shift is not counted; someone from the pile who rings again later still is.
 */
export function countGivenFromPile(rows: GivenRow[], shiftStartedAt: Date): Map<string, number> {
  const people = new Map<string, { staffId: string; pileGivenAt: number; rangToday: number }>();
  for (const row of rows) {
    const id = `${row.staffId}|${row.key}`;
    const person = people.get(id) ?? { staffId: row.staffId, pileGivenAt: Infinity, rangToday: Infinity };
    if (row.createdAt < shiftStartedAt) person.pileGivenAt = Math.min(person.pileGivenAt, row.assignedAt.getTime());
    else person.rangToday = Math.min(person.rangToday, row.createdAt.getTime());
    people.set(id, person);
  }
  const counts = new Map<string, number>();
  for (const p of people.values()) {
    if (p.pileGivenAt === Infinity || p.rangToday <= p.pileGivenAt) continue;
    counts.set(p.staffId, (counts.get(p.staffId) ?? 0) + 1);
  }
  return counts;
}
