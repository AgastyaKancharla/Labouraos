import * as Location from 'expo-location';
import type { Pin } from '@/api/types';
import { roughPin } from '@/lib/areaFromLocation';

/**
 * "Use my location" for the map pin (shop, home area). Read once, only when
 * the person taps the button — never in the background. Asks permission at
 * that moment, with the reason in app.config.js.
 */
export type PinResult = { status: 'ok'; pin: Pin; postalCode: string | null; /** The neighbourhood or town in the phone's own address book. */ areaName: string | null } | { status: 'denied' } | { status: 'error' };

/** Indoors, or with no satellites in sight, a phone can search without end: after this long the person is told instead. */
const FIND_MS = 15_000;
/** The pin code is only a help: it never holds the person back. */
const POSTAL_CODE_MS = 4_000;
/** Where the phone was a moment ago is still where it is. */
const RECENT = { maxAge: 60_000, requiredAccuracy: 100 };

/** What the phone answers in time, or null. */
async function inTime<T>(answer: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The phone's own address lookup (Android/iPhone, no Google key): only the area's name and the pin code are used. */
async function addressAt(latitude: number, longitude: number): Promise<{ postalCode: string | null; areaName: string | null }> {
  try {
    const places = await Location.reverseGeocodeAsync({ latitude, longitude });
    const code = places.find((p) => p.postalCode)?.postalCode ?? null;
    const first = (key: 'district' | 'city' | 'subregion') => places.map((p) => p[key]?.trim()).find(Boolean) ?? null;
    return { postalCode: code ? code.replace(/\s/g, '') : null, areaName: first('district') ?? first('city') ?? first('subregion') };
  } catch {
    return { postalCode: null, areaName: null };
  }
}

export async function readPin(): Promise<PinResult> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return { status: 'denied' };
    const position =
      (await inTime(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), FIND_MS)) ??
      (await inTime(Location.getLastKnownPositionAsync(RECENT), POSTAL_CODE_MS));
    if (position === null) return { status: 'error' };
    const latitude = Number(position.coords.latitude.toFixed(6));
    const longitude = Number(position.coords.longitude.toFixed(6));
    const address = await inTime(addressAt(latitude, longitude), POSTAL_CODE_MS);
    return {
      status: 'ok',
      pin: { latitude, longitude, accuracyM: position.coords.accuracy === null ? null : Math.round(position.coords.accuracy) },
      postalCode: address?.postalCode ?? null,
      areaName: address?.areaName ?? null,
    };
  } catch {
    return { status: 'error' };
  }
}

/** The PIN code at a place on the map, only when the person already allowed the location (nothing is asked here); else null. */
export async function postalCodeAt(latitude: number, longitude: number): Promise<string | null> {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const code = (await inTime(addressAt(latitude, longitude), POSTAL_CODE_MS))?.postalCode ?? null;
    return code && /^\d{6}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** About where a typed area is (the phone's own lookup), to about a kilometre; null when the phone does not know it. */
export async function placeOfArea(area: string, pincode: string): Promise<Pin | null> {
  try {
    // Android looks places up only for an app that may use the location.
    if (!(await Location.requestForegroundPermissionsAsync()).granted) return null;
    const found = await inTime(Location.geocodeAsync(`${area}, ${pincode}, India`), POSTAL_CODE_MS);
    const spot = found?.[0];
    return spot ? roughPin(spot) : null;
  } catch {
    return null;
  }
}
