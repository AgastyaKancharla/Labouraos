/**
 * The shop check of a business (contract §27): one live photo at the shop, with the phone's location, and the shop's place on
 * Google Maps. The server decides; the app only shows what it says. Off on an older server (404 FEATURE_OFF).
 */
import { File } from 'expo-file-system';
import type { PhotoFile, PhotoPlace } from '@/verify/types';
import type { ApiClient } from './client';

/** done: may pay for interviews; photo: the owner's step is next; call: Laboura calls him; failed or blocked: talk to Laboura. */
export type ShopCheckState = 'done' | 'photo' | 'call' | 'failed' | 'blocked';
export type ShopCheckReason = 'too_far' | 'no_location' | 'no_place' | 'same_shop';

export interface ShopCheck {
  state: ShopCheckState;
  /** There is a job, so the step is due. */
  asked: boolean;
  /** Only the owner does it. */
  canDo: boolean;
  reason: ShopCheckReason | null;
  placeName: string | null;
  /** The owner can type his shop's name; else he pastes the link Google Maps shares. */
  placeSearch: boolean;
  calls: { from: string; to: string };
}

export interface ShopPlaceChoice { placeId: string; name: string; area: string }
/** The shop on Google Maps: the one the server already knows from the sign-up, picked in the search, or the link "Share" gives. */
export type ShopPlace = { placeId: string; placeName: string; sessionToken: string } | { mapsLink: string } | { samePlace: true };

export interface ShopCheckApi {
  shopCheck(profileId: string): Promise<ShopCheck>;
  /** Null: the search is not working now, so the link is asked for. */
  shopPlaces(profileId: string, text: string, sessionToken: string): Promise<ShopPlaceChoice[] | null>;
  sendShopCheck(profileId: string, photo: PhotoFile, where: PhotoPlace, place: ShopPlace): Promise<ShopCheck>;
  askShopCall(profileId: string): Promise<ShopCheck>;
}

export const shopCheckKey = (profileId: string) => ['shop-check', profileId] as const;

const UPLOAD_TIMEOUT_MS = 60_000;
const STATES: readonly ShopCheckState[] = ['done', 'photo', 'call', 'failed', 'blocked'];
const REASONS: readonly ShopCheckReason[] = ['too_far', 'no_location', 'no_place', 'same_shop'];
type Wire = Record<string, unknown>;
const rec = (v: unknown): Wire => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Wire) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function toShopCheck(raw: unknown): ShopCheck {
  const w = rec(raw);
  const calls = rec(w.calls);
  return {
    // Something new from a later server: nothing is asked of the owner that this app does not know.
    state: STATES.find((x) => x === w.state) ?? 'call',
    asked: w.asked === true,
    canDo: w.canDo === true,
    reason: REASONS.find((x) => x === w.reason) ?? null,
    placeName: str(w.placeName),
    placeSearch: w.placeSearch === true,
    calls: { from: str(calls.from) ?? '09:00', to: str(calls.to) ?? '19:00' },
  };
}

export function liveShopCheckApi({ api, profilePath }: { api: ApiClient; profilePath: (profileId: string) => string }): ShopCheckApi {
  const path = (p: string) => `${profilePath(p)}/shop-check`;
  return {
    shopCheck: async (p) => toShopCheck(await api.get<unknown>(path(p))),
    shopPlaces: async (p, text, sessionToken) => {
      const w = rec(await api.post<unknown>(`${path(p)}/places`, { text, sessionToken }));
      if (w.enabled !== true || w.unavailable === true) return null;
      return (Array.isArray(w.suggestions) ? w.suggestions : []).flatMap((row): ShopPlaceChoice[] => {
        const r = rec(row);
        const placeId = str(r.placeId);
        const name = str(r.name);
        return placeId && name ? [{ placeId, name, area: str(r.secondary) ?? '' }] : [];
      });
    },
    sendShopCheck: async (p, photo, where, place) => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ ...where, ...place })) form.append(key, String(value));
      form.append('captureSource', 'live_camera');
      // The same way every photo goes from this app (src/verify/stepsApi.ts): expo/fetch reads bytes(), not a file address.
      form.append('photo', { name: photo.name, type: photo.type, bytes: () => new File(photo.uri).bytes() } as unknown as Blob);
      return toShopCheck(await api.request<unknown>(path(p), { method: 'POST', form, timeoutMs: UPLOAD_TIMEOUT_MS }));
    },
    askShopCall: async (p) => toShopCheck(await api.post<unknown>(`${path(p)}/call`)),
  };
}

/** The pretend server (local development and tests) has no shop check. */
export function mockShopCheckApi(off: () => never): ShopCheckApi {
  const refuse = async () => off();
  return { shopCheck: refuse, shopPlaces: refuse, sendShopCheck: refuse, askShopCall: refuse };
}
