import { Suspense, useEffect, useRef, useState } from 'react';
import { Redirect } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import { apiMode } from '@/api/config';
import { hrefOf, useParams, type ScreenName } from './nav';
import { SCREEN_TITLES } from './names';
import { drawScreen, isPublic } from './registry';
import type { DevSide } from './state/dev';
import { useLanguage, useMe, useRole, useSession, HOME } from './state/session';
import { Body, Btn, Empty, ErrorBox, Foot, Screen, Top, Txt, Waiting } from './ui';

/** Draws the screen of this name: waits for the sign-in where one is needed, and says plainly when a page is not built. */
export function BlueScreen({ name }: { name: ScreenName }) {
  const { status, signIn } = useSession();
  // Every open page is drawn again when the person picks another language.
  useLanguage();
  const api = useCustomerApi();
  const params = useParams();
  const { me, error, retry } = useMe();
  const side = __DEV__ && apiMode() === 'mock' && /^(js|biz|ref)(-\w+)?$/.test(params.as ?? '') ? (params.as as DevSide) : null;
  const entering = useRef(false);
  const [failed, setFailed] = useState<unknown>(null);
  useEffect(() => {
    if (!side || status !== 'signed_out' || entering.current) return;
    entering.current = true;
    if (__DEV__) import('./state/dev').then(({ devSignIn }) => devSignIn(api, side, signIn)).catch(setFailed);
  }, [side, status, api, signIn]);

  if (!isPublic(name) || side) {
    if (status === 'loading' || (side && status === 'signed_out' && !failed)) return <Waiting />;
    if (status === 'signed_out') return <Redirect href={hrefOf('S04-Mobile')} />;
    if (!me) {
      if (!error) return <Waiting />;
      return (
        <Screen top={<Top title="Laboura" back={null} />}>
          <Body>
            <ErrorBox error={error} onRetry={retry} />
          </Body>
        </Screen>
      );
    }
  }
  const drawn = drawScreen(name);
  return drawn ? <Suspense fallback={<Waiting />}>{drawn}</Suspense> : <NotBuilt name={name} />;
}

/** A page nobody has built yet: in development its name and what it is, for a customer the plain truth and a way on. */
function NotBuilt({ name }: { name: ScreenName }) {
  const { role } = useRole();
  return (
    <Screen
      top={<Top title={__DEV__ ? name : 'Laboura'} raw />}
      foot={
        role ? (
          <Foot plain>
            <Btn label="Go to Home" to={HOME[role]} />
          </Foot>
        ) : null
      }
    >
      <Body center>
        <Empty shape="tools" title="This page is not ready yet" />
        {__DEV__ ? (
          <Txt raw v="small" center testID="not-built">
            {SCREEN_TITLES[name]}
          </Txt>
        ) : null}
      </Body>
    </Screen>
  );
}
