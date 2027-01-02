import { Redirect, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { BlueScreen } from '@/blue/BlueScreen';
import { isScreenName } from '@/blue/names';
import { isTabScreen } from '@/blue/nav';

/** One address for every screen of the app: `/b/J17-JobDetails?job=…`. An unknown name goes to the start. */
export default function BlueRoute() {
  const { page, ...rest } = useLocalSearchParams();
  const name = Array.isArray(page) ? page[0] : page;
  if (!isScreenName(name)) return <Redirect href={'/' as Href} />;
  return (
    <>
      <Stack.Screen options={{ animation: name === 'Main' || isTabScreen(name) ? 'fade' : 'slide_from_right', gestureEnabled: name !== 'Main' }} />
      {/* Opened with other values it is a new page: its own state starts again. */}
      <BlueScreen key={`${name}${JSON.stringify(rest)}`} name={name} />
    </>
  );
}
