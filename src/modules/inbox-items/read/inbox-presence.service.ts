import { Injectable } from '@nestjs/common';
import { ContactOutcomeClock } from '../../contact-outcome/contact-outcome.clock';

/** How long a "looking at it" marker lasts without a new one (owner plan: 90 seconds). */
export const PRESENCE_TTL_MS = 90_000;
const MAX_ITEMS = 5000;

export interface PresenceViewer {
  staffId: string;
  name: string;
}

/**
 * Who else has an Inbox item open, right now. A soft marker only: in memory, one server, gone after 90 seconds
 * without a new touch. It never gives ownership and nothing is written to the database.
 */
@Injectable()
export class InboxPresenceService {
  private readonly seen = new Map<string, Map<string, { name: string; at: number }>>();

  constructor(private readonly clock: ContactOutcomeClock) {}

  /** Mark this person as looking at the item; returns the OTHER people still looking. */
  touch(itemId: string, me: PresenceViewer): PresenceViewer[] {
    const now = this.clock.now().getTime();
    this.prune(now);
    const viewers = this.seen.get(itemId) ?? new Map<string, { name: string; at: number }>();
    viewers.set(me.staffId, { name: me.name, at: now });
    this.seen.set(itemId, viewers);
    return this.others(itemId, me.staffId, now);
  }

  /** The other people looking now, without marking anyone. */
  others(itemId: string, myStaffId: string, now: number = this.clock.now().getTime()): PresenceViewer[] {
    const viewers = this.seen.get(itemId);
    if (!viewers) return [];
    const out: PresenceViewer[] = [];
    for (const [staffId, v] of viewers) {
      if (staffId !== myStaffId && now - v.at < PRESENCE_TTL_MS) out.push({ staffId, name: v.name });
    }
    return out;
  }

  private prune(now: number): void {
    for (const [itemId, viewers] of this.seen) {
      for (const [staffId, v] of viewers) if (now - v.at >= PRESENCE_TTL_MS) viewers.delete(staffId);
      if (viewers.size === 0) this.seen.delete(itemId);
    }
    // Never grow without limit: drop the oldest items first.
    while (this.seen.size > MAX_ITEMS) {
      const first = this.seen.keys().next();
      if (first.done) break;
      this.seen.delete(first.value);
    }
  }
}
