import { isSampleBuild } from './sampleBuild';

/**
 * The "connected" build (eas.json profile `v2-apk`, owner's yes of 25 Dec 2026): the remade screens talk to
 * Laboura's real server, so a sign-up made in it is a real sign-up. It is decided when the app is built.
 * Every remade screen has two bodies: the sample one (made-up data, no providers) and the connected one
 * (under `live/`). A screen that is not connected yet shows `NotYet`, never made-up data.
 */
export function isV2Connected(): boolean {
  return process.env.EXPO_PUBLIC_V2 === '1' && !isSampleBuild();
}

/**
 * Paying inside the connected build (the job seeker's fee, the business's first hire). Built but switched
 * off: no build profile in eas.json sets EXPO_PUBLIC_V2_PAY, and it counts only in the connected build.
 * Off: no screen makes a payment request or shows a UPI link or QR code.
 */
export function isPayOn(): boolean {
  return process.env.EXPO_PUBLIC_V2_PAY === '1' && isV2Connected();
}
