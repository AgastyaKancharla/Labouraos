/** A page that breaks while it is drawn, and links from outside, with the real expo-router. */
import { Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { ErrorBoundary } from '../../../app/_layout';
import * as V2Route from '../../../app/v2/[screen]';

function Boom(): never { throw new Error('bad row'); }
function Params() { return <Text testID="page">{JSON.stringify(useLocalSearchParams())}</Text>; }
const quiet = console.error;
beforeAll(() => { console.error = () => undefined; });
afterAll(() => { console.error = quiet; });
const wait = () => act(async () => { if ((setTimeout as { clock?: unknown }).clock || jest.isMockFunction(setTimeout)) await jest.advanceTimersByTimeAsync(50); else await new Promise<void>((r) => setTimeout(r, 20)); });

it('a page that always breaks: the person can leave it', async () => {
  const own = (V2Route as { ErrorBoundary?: unknown }).ErrorBoundary;
  await renderRouter({
    _layout: { default: () => <Stack />, ErrorBoundary },
    index: () => <Text testID="start">start</Text>,
    'v2/[screen]': own ? { default: Boom, ErrorBoundary: own } : Boom,
  } as never, { initialUrl: '/v2/J2Home' });
  await wait();
  expect(screen.getByTestId('app-error')).toBeTruthy();
  for (let i = 0; i < 3; i += 1) { await fireEvent.press(screen.getByTestId('app-error-retry')); await wait(); }
  const home = screen.queryByTestId('app-error-home');
  if (home) { await fireEvent.press(home); await wait(); }
  expect(screen.queryByTestId('start')).toBeTruthy();
});

it.each(['laboura://v2/J4Job?jobId=%E0%A4%A', '/v2/J4Job?jobId=%', '/v2/%E0%A4%A', '/v2/constructor', '/v2/__proto__', '/v2/J2Home?screen=a&screen=b', '/v2/J2Home?a[]=1&a[]=2', '/////', '/v2/J2Home/extra/more', '/v2/', '/%00', '/v2/J2Home#x?y=%%%', '/' + 'x'.repeat(5000)])('opened by the link %s: no crash', async (url) => {
  let threw: unknown = null;
  try {
    await renderRouter({ _layout: { default: () => <Stack />, ErrorBoundary }, index: () => <Text testID="start">start</Text>, 'v2/index': () => <Text>v2</Text>, 'v2/[screen]': Params, '+not-found': () => <Text testID="nf">nf</Text> } as never, { initialUrl: url });
    await wait();
  } catch (e) { threw = e; }
  expect(threw).toBeNull();
  expect(screen.queryByTestId('app-error')).toBeNull();
});
