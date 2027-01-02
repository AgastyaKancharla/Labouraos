import type { RuntimeSwitchService } from './runtime-switch.service';

/**
 * Owner, 26 Dec 2026: the AUTOMATIC hit rule is paused "till we fix some other things" (turn it back on after the
 * matching and vacancy-screen work). Paused means three things stop together:
 *   1. the daily no-pickup sweep records no hits,
 *   2. the interview and offer hits the system records itself (no-show, declined, no reply) are not recorded,
 *   3. a hit never switches a profile off at the third hit (staff-recorded hits are still stored).
 * The CEO turns it back on in System health > Switches (key `automatic_hits`, no deploy). No row means PAUSED.
 */
export const AUTOMATIC_HITS_SWITCH = 'automatic_hits';

/**
 * Is the automatic hit rule on? Everything reads it here. Without a switch service (a hand-built spec) the answer is "paused",
 * the same as the switch's default.
 */
export async function automaticHitsOn(switches?: Pick<RuntimeSwitchService, 'isOn'> | null): Promise<boolean> {
  if (!switches) return false;
  return switches.isOn(AUTOMATIC_HITS_SWITCH);
}
