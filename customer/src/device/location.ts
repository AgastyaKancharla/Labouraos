import * as Location from 'expo-location';
import type { Pin } from '@/api/types';

/**
 * "Use my location" for the map pin (shop, home area). Read once, only when
 * the person taps the button — never in the background. Asks permission at
 * that moment, with the reason in app.config.js.
 */
export type PinResult = { status: 'ok'; pin: Pin; postalCode: string | null } | { status: 'denied' } | { status: 'error' };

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

/** The phone's own address lookup (Android/iPhone, no Google key): only the pin code is used. */
async function postalCodeAt(latitude: number, longitude: number): Promise<string | null> {
  try {
    const places = await Location.reverseGeocodeAsync({ latitude, longitude });
    const code = places.find((p) => p.postalCode)?.postalCode ?? null;
    return code ? code.replace(/\s/g, '') : null;
  } catch {
    return null;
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
    return {
      status: 'ok',
      pin: { latitude, longitude, accuracyM: position.coords.accuracy === null ? null : Math.round(position.coords.accuracy) },
      postalCode: await inTime(postalCodeAt(latitude, longitude), POSTAL_CODE_MS),
    };
  } catch {
    return { status: 'error' };
  }
}
