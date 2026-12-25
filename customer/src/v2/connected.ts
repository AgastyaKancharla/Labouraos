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
