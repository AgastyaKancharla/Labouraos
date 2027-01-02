import { Redirect, type Href } from 'expo-router';
import { hrefOf } from '@/blue/nav';
import { isSampleBuild } from '@/v2/sampleBuild';

/**
 * The app opens with its short film (`Main`), which then goes on by itself (src/blue/state/session.ts `startOf`): no language
 * picked → S02; signed out → S04; signed in → that person's Home, or "What do you want to do?" when they have no profile.
 */
export default function Start() {
  // The old sample build (made-up data, no server) keeps its own pages until it is removed.
  if (isSampleBuild()) return <Redirect href={'/v2' as Href} />;
  return <Redirect href={hrefOf('Main')} />;
}
