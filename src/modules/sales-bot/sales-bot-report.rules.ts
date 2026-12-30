import { InyoraPerson, STOPPED_KEYS, StoppedKey, filterInyora } from './sales-bot-tile.rules';

/**
 * The CEO's "Inyora" tab (owner, 29 Dec 2026: "how many it is registering, how many messages, every single thing"). Pure rules on
 * top of the tile's: every number about people is the length of a list, and the messages are the sum of the chart's own points.
 */
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** Messages of her chats in one hour or day of the chosen days; `slot` counts from the first one (0). */
export interface MessageSlot {
  slot: number;
  in: number;
  out: number;
}

export interface FlowPoint {
  at: string;
  newPeople: number;
  messagesOut: number;
}

/** One day: 24 hours. More days: one point a day. India has no summer time, so equal steps from midnight in India are its hours and days. */
export function flowSteps(range: { from: Date; to: Date }): { by: 'hour' | 'day'; stepMs: number; count: number } {
  const days = Math.round((range.to.getTime() - range.from.getTime()) / DAY_MS);
  return days <= 1 ? { by: 'hour', stepMs: HOUR_MS, count: 24 } : { by: 'day', stepMs: DAY_MS, count: days };
}

export function flowOf(range: { from: Date; to: Date }, people: Pick<InyoraPerson, 'startedAt'>[], slots: MessageSlot[]): { by: 'hour' | 'day'; points: FlowPoint[] } {
  const { by, stepMs, count } = flowSteps(range);
  const points = Array.from({ length: count }, (_, i): FlowPoint => ({ at: new Date(range.from.getTime() + i * stepMs).toISOString(), newPeople: 0, messagesOut: 0 }));
  for (const p of people) points[Math.floor((p.startedAt.getTime() - range.from.getTime()) / stepMs)].newPeople += 1;
  for (const s of slots) points[s.slot].messagesOut += s.out;
  return { by, points };
}

export const countMessages = (slots: MessageSlot[]) => ({ in: slots.reduce((sum, s) => sum + s.in, 0), out: slots.reduce((sum, s) => sum + s.out, 0) });

/** The people who went quiet, by what she was waiting for: every key, also the ones with nobody, so the counts add up to lines.quiet. */
export function countStopped(people: InyoraPerson[]): { key: StoppedKey; count: number }[] {
  const quiet = filterInyora(people, 'quiet');
  return STOPPED_KEYS.map((key) => ({ key, count: quiet.filter((p) => p.stoppedAt === key).length }));
}
