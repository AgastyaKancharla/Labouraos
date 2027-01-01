import { Redirect } from 'expo-router';
import { isV2Connected } from '@/v2/connected';
import AllScreens from '@/v2/screens/AllScreens';

/** The list of every remade screen, for the sample build. The connected build has no such list: it goes to the start. */
export default function V2All() {
  if (isV2Connected()) return <Redirect href="/" />;
  return <AllScreens />;
}
