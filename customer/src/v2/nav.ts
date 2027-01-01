import { useMemo } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { ARTBOARDS, type V2Route } from './artboards';
import { isV2Connected } from './connected';

export type { V2Route } from './artboards';

export type V2Params = Record<string, string>;

/** The address of a remade screen, with its starting state: `/v2/J2Home?state=Verified`. */
export function v2Href(screen: V2Route, params?: V2Params): Href {
  const query = params
    ? Object.entries(params)
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
        .join('&')
    : '';
  return (query ? `/v2/${screen}?${query}` : `/v2/${screen}`) as Href;
}

/** The address of the list of every screen (sample build). */
export const V2_ALL = '/v2/all' as Href;

/** Where an artboard of the design lives in the app: its screen and starting state. */
export function artboardTarget(name: string): { screen: V2Route; params: V2Params } | null {
  const board = ARTBOARDS.find((b) => b.name === name);
  return board ? { screen: board.screen, params: board.params } : null;
}

export interface V2Nav {
  /** Open a screen, with its starting state. */
  go: (screen: V2Route, params?: V2Params) => void;
  /** Open a screen in place of this one (no way back to this one). */
  replace: (screen: V2Route, params?: V2Params) => void;
  /** Open the screen that draws this artboard of the design, e.g. `open('J9g_TeamLead')`. */
  open: (artboard: string) => void;
  /** Go back; from the first screen, to the list of every screen (the connected build: to the start). */
  back: () => void;
}

export function useNav(): V2Nav {
  const router = useRouter();
  return useMemo<V2Nav>(
    () => ({
      go: (screen, params) => router.push(v2Href(screen, params)),
      replace: (screen, params) => router.replace(v2Href(screen, params)),
      open: (artboard) => {
        const target = artboardTarget(artboard);
        if (target) router.push(v2Href(target.screen, target.params));
      },
      back: () => {
        if (router.canGoBack()) router.back();
        else router.replace(isV2Connected() ? ('/' as Href) : V2_ALL);
      },
    }),
    [router],
  );
}

/** The screen's starting state from its address (every value is text, or missing). */
export function useParams(): Record<string, string | undefined> {
  const raw = useLocalSearchParams();
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = Array.isArray(value) ? value[0] : typeof value === 'string' ? value : undefined;
  }
  return out;
}
