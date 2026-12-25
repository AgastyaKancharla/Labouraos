import { isSampleBuild } from './sampleBuild';

/**
 * The "connected" build (eas.json profiles `production` and `production-apk`, the real app, and `v2-apk`, the test
 * app; owner, 25 Dec 2026: "Not test app I want production app"): the remade screens talk to Laboura's real server, so a sign-up made in it is a real sign-up. It is decided when the app is built.
 * Every remade screen has two bodies: the sample one (made-up data, no providers) and the connected one
 * (under `live/`). A screen that is not connected yet shows `NotYet`, never made-up data.
 */
export function isV2Connected(): boolean {
  return process.env.EXPO_PUBLIC_V2 === '1' && !isSampleBuild();
}

/** The connected TEST app ("Laboura Test", eas.json profile `v2-apk`): a line on top of every screen says so. */
export function isV2TestBuild(): boolean {
  return process.env.EXPO_PUBLIC_V2_TEST === '1' && isV2Connected();
}

/**
 * Paying inside the connected build. The server decides (`serverSays` = GET /config `appPayments`, the CEO's switch
 * `app_upi_payment`, off by default), so it goes on and off without a new app, and the server refuses a payment
 * request by itself while it is off. Missing (an older server) or not read yet = off. A build can only say no:
 * EXPO_PUBLIC_V2_PAY=0 keeps paying off in that build whatever the server says.
 * Off: no screen makes a payment request or shows a UPI link or QR code. Screens ask `usePaySwitch` (live/payParts).
 */
export function isPayOn(serverSays: boolean | undefined): boolean {
  return serverSays === true && process.env.EXPO_PUBLIC_V2_PAY !== '0' && isV2Connected();
}
