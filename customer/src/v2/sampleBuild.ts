/**
 * The "sample" build (eas.json profile `sample-apk`, 25 Dec 2026): the remade app's screens, drawn with
 * made-up people and jobs kept on the phone. It never calls a server, takes no payment and sends no
 * message. It exists so the new screens can be tried on a phone before the server can serve them.
 * The store and test builds are never sample builds.
 */
export function isSampleBuild(): boolean {
  return process.env.EXPO_PUBLIC_SAMPLE_BUILD === '1';
}
