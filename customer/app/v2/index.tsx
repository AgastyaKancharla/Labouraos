import { Redirect } from 'expo-router';
import { v2Href } from '@/v2/nav';

/** The remade app starts on its first screen: choose your language. */
export default function V2Start() {
  return <Redirect href={v2Href('S1Welcome')} />;
}
