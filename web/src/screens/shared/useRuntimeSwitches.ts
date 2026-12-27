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
  /** The automatic hit rule (owner, 26 Dec 2026: paused, so false unless the CEO turns it on). Warnings that say "this is a hit" read it. */
  automaticHits: boolean;
  /** Owner, 27 Dec 2026: the selfie and ID check step (switch registration_selfie_id). False while call-centre links ask only for consent; the CEO's "Waiting on ID check" tiles are hidden then. */
  idCheck: boolean;
  /** The CEO's regrouped menu (17 items in 7 groups). Off unless the CEO turned it on. */
}

/** Until the server answers (or if it cannot be reached) the switches read as today's behaviour: gate on, the rest off. */
export const DEFAULT_RUNTIME_SWITCHES: MyRuntimeSwitches = { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: false, idCheck: false };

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
