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
}

/** Until the server answers (or if it cannot be reached) the switches read as today's behaviour: gate on, the rest off. */
export const DEFAULT_RUNTIME_SWITCHES: MyRuntimeSwitches = { outcomeGate: true, inboxScreen: false, floodMode: false };

export function useRuntimeSwitches(): MyRuntimeSwitches {
  const query = useQuery({
    queryKey: ['runtime-switches', 'mine'],
    queryFn: () => api.get<MyRuntimeSwitches>('/runtime-switches/mine'),
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  return query.data ?? DEFAULT_RUNTIME_SWITCHES;
}
