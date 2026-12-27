import { useRouter } from 'expo-router';
import { routes } from '@/navigation/routes';
import { useNav } from '../nav';
import { Btn, Header, Note, Screen, Txt } from '../ui';

/**
 * Shown in the connected build for a remade screen that does not work with Laboura's server (an old link: nothing in
 * the app leads here). It says so plainly and offers what is real: going back, and talking to Laboura (the remade Help).
 */
export default function NotYet() {
  const router = useRouter();
  const nav = useNav();
  const back = () => (router.canGoBack() ? router.back() : router.replace(routes.start));
  return (
    <Screen
      testID="v2-not-yet"
      header={<Header back onBack={back} title="Not in the app" />}
      footer={
        <>
          <Btn label="Go back" onPress={back} testID="v2-not-yet-back" />
          <Btn label="Talk to Laboura" variant="line" onPress={() => nav.go('X2Help')} testID="v2-not-yet-help" />
        </>
      }
    >
      <Txt v="big">This page is not in the app</Txt>
      <Txt v="note" size={16}>Do not worry, nothing was sent and nothing was paid.</Txt>
      <Note tone="info">Need something now? Our team can help you on a call.</Note>
    </Screen>
  );
}
