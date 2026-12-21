import { RuntimeSwitchService } from '../../../common/runtime-switch/runtime-switch.service';

/**
 * The one hand-out engine (owner, 21 Dec 2026) is in charge only when the CEO's switch `inbox_assign` is on AND the inbox
 * table is being filled (`inbox_items` is not off). With either off, the old engines hand out exactly as before.
 * No switch service (specs built by hand) = off.
 */
export async function inboxAssignActive(switches: Pick<RuntimeSwitchService, 'value'> | null | undefined): Promise<boolean> {
  if (!switches) return false;
  if ((await switches.value('inbox_assign')) === 'off') return false;
  return (await switches.value('inbox_items')) !== 'off';
}

/** The reason written on a chat or missed call this engine gave out. */
export const INBOX_ASSIGN_REASON = 'inbox_assign';
/** Owner decision 1: at most this many to-do items handed out by the software per agent. */
export const INBOX_CAP = 15;
