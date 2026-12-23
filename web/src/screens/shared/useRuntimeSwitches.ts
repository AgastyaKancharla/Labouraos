import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';

/** What the runtime switches mean for the person signed in (owner, 21 Dec 2026). GET /runtime-switches/mine. */
export interface MyRuntimeSwitches {
  /** The full-screen outcome step after a call. On unless the CEO turned it off. */
  outcomeGate: boolean;
  /** The new Inbox screen, for this person. */
  inboxScreen: boolean;
  /** Flood mode (many more leads than usual). */
  floodMode: boolean;
  /** The CEO's regrouped menu (17 items in 7 groups). Off unless the CEO turned it on. */
  ceoNewMenu: boolean;
}

/** Until the server answers (or if it cannot be reached) the switches read as today's behaviour: gate on, the rest off. */
export const DEFAULT_RUNTIME_SWITCHES: MyRuntimeSwitches = { outcomeGate: true, inboxScreen: false, floodMode: false, ceoNewMenu: false };

export function useRuntimeSwitches(enabled = true): MyRuntimeSwitches {
  const query = useQuery({
    enabled,
    queryKey: ['runtime-switches', 'mine'],
    queryFn: () => api.get<MyRuntimeSwitches>('/runtime-switches/mine'),
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  return query.data ?? DEFAULT_RUNTIME_SWITCHES;
}

/** True only for the CEO, and only while the switch ceo_new_menu is on (asked once, shared with every other reader). */
export function useCeoNewMenu(portalKey: string): boolean {
  const isCeo = portalKey === 'ceo';
  const switches = useRuntimeSwitches(isCeo);
  return isCeo && switches.ceoNewMenu === true;
}
