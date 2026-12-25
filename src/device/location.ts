import * as Location from 'expo-location';
import type { Pin } from '@/api/types';

/**
 * "Use my location" for the map pin (shop, home area). Read once, only when
 * the person taps the button — never in the background. Asks permission at
 * that moment, with the reason in app.config.js.
 */
export type PinResult = { status: 'ok'; pin: Pin; postalCode: string | null } | { status: 'denied' } | { status: 'error' };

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
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const latitude = Number(position.coords.latitude.toFixed(6));
    const longitude = Number(position.coords.longitude.toFixed(6));
    return {
      status: 'ok',
      pin: { latitude, longitude, accuracyM: position.coords.accuracy === null ? null : Math.round(position.coords.accuracy) },
      postalCode: await postalCodeAt(latitude, longitude),
    };
  } catch {
    return { status: 'error' };
  }
}
