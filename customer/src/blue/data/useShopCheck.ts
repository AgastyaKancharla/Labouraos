import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { shopCheckKey, type ShopCheck, type ShopPlace, type ShopPlaceChoice, type ShopProof } from '@/api/shopCheck';
import { readPin } from '@/device/location';
import type { PhotoFile } from '@/verify/types';
import { clock } from '../i18n/format';
import { asLoad, line, useAct, type Act, type Line, type Load, type Words } from './core';
import { switchOf, useFlags } from './useFlags';

const PROOFS: Readonly<Record<string, string>> = { gst: 'GST certificate', fssai: 'FSSAI licence', shop_licence: 'Shop licence', trade_licence: 'Trade licence', udyam: 'Udyam certificate' };
/** A paper that counts as a proof. One this app does not know keeps the server's word, made readable. */
export const proofName = (kind: string): string => PROOFS[kind] ?? kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Why the last photo did not pass, and what to do. */
export function shopWhy(c: ShopCheck): Line | null {
  if (c.reason === 'too_far') {
    return c.photoKm ? line('The photo was taken {n} km from the place you picked. Stand at your shop and take it again, or pick the right place.', { n: c.photoKm }) : line('The photo was not taken near the place you picked. Stand at your shop and take it again.');
  }
  if (c.reason === 'no_location') return line('Your phone did not give its location. Switch location on, stand at your shop and take the photo again.');
  return null;
}

const WORDS: Words = { VALIDATION_FAILED: 'This was not accepted. Check it and try again.', NOT_ALLOWED: ['This cannot be done now. Message us and we will help.', true] };

export interface ShopCheckNow extends Load<ShopCheck> {
  /** What the owner does next: a photo (B04), a proof, or nothing. Only the owner (`canDo`). */
  next: 'photo' | 'proof' | 'call' | 'stopped' | null;
  why: Line | null;
  /** "We call Monday to Saturday, 9:00 AM to 7:00 PM." No promise of a day. */
  callHours: Line | null;
  /** No picked place yet: "Put your shop on the map" (B10b). Null: not known. */
  onMap: boolean | null;
  /** Shops on Google by name; null: the search is not working, ask for the link Google Maps shares. */
  search: (text: string, session: string) => Promise<ShopPlaceChoice[] | null>;
  /** A live photo and where the phone is, read once now. Never from the gallery. */
  sendPhoto: Act<[photo: PhotoFile, place: ShopPlace], ShopCheck>;
  /** A number, or a live photo of the paper. */
  giveProof: Act<[proof: ShopProof], ShopCheck>;
  /** "Call me instead", "I have no paper". */
  askCall: Act<[], ShopCheck>;
}

/** The shop photo and the one proof of a business. Off on the server: `available` is false and the step is left out. */
export function useShopCheck(profileId: string): ShopCheckNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const on = switchOf(useFlags(), 'meetings');
  const query = useQuery({ queryKey: shopCheckKey(profileId), queryFn: () => api.shopCheck(profileId), enabled: on === true && profileId !== '', refetchOnMount: 'always', retry: false });
  const load = asLoad<ShopCheck>(query, { on, ready: profileId !== '', words: WORDS });
  const keep = (next: ShopCheck): ShopCheck => {
    client.setQueryData(shopCheckKey(profileId), next);
    void client.invalidateQueries({ queryKey: ['meeting-plans', profileId] });
    return next;
  };
  const c = load.data;
  return {
    ...load,
    next: !c || c.state === 'done' ? null : c.state === 'failed' || c.state === 'blocked' ? 'stopped' : c.state,
    why: c ? shopWhy(c) : null,
    callHours: c ? line('We call Monday to Saturday, {from} to {to}.', { from: clock(c.calls.from), to: clock(c.calls.to) }) : null,
    onMap: c ? c.placeName !== null : null,
    search: (text, session) => api.shopPlaces(profileId, text, session),
    sendPhoto: useAct(
      async (photo: PhotoFile, place: ShopPlace) => {
        const at = await readPin();
        const where = at.status === 'ok' ? { latitude: at.pin.latitude, longitude: at.pin.longitude, ...(typeof at.pin.accuracyM === 'number' ? { accuracyMeters: at.pin.accuracyM } : {}) } : { locationStatus: at.status === 'denied' ? ('refused' as const) : ('unavailable' as const) };
        return keep(await api.sendShopCheck(profileId, photo, where, place));
      },
      { words: WORDS },
    ),
    giveProof: useAct(async (proof: ShopProof) => keep(await api.giveShopProof(profileId, proof)), { words: { ...WORDS, VALIDATION_FAILED: 'This number is not right. Check it and type it again.' } }),
    askCall: useAct(async () => keep(await api.askShopCall(profileId)), { words: WORDS }),
  };
}
