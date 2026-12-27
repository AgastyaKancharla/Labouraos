import { BackHandler } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { usePathname } from 'expo-router';
import { router } from '@/test/expo-router-mock';
import { Tabs } from './ui';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('./connected', () => ({ ...jest.requireActual('./connected'), isV2Connected: jest.fn(() => true) }));

/** The phone's back button on the tabs: it once opened the log-in page again (phone test, 27 Dec 2026). */
it('Back goes from a tab to Home, on Home it is left to the phone, and on a page opened from a tab nothing is changed', async () => {
  const handlers: ((event: never) => boolean | null | undefined)[] = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
    handlers.push(handler as (typeof handlers)[number]);
    return { remove: () => void handlers.splice(handlers.indexOf(handler as (typeof handlers)[number]), 1) };
  });
  const on = (path: string) => (usePathname as jest.Mock).mockReturnValue(path);
  const press = () => act(() => void handlers.at(-1)?.(undefined as never));

  on('/v2/B3People');
  const view = await render(<Tabs kind="biz" active="people" />);
  await press();
  expect(router.replace).toHaveBeenLastCalledWith('/v2/B2Home');
  expect(router.replace).toHaveBeenCalledTimes(1);

  on('/v2/B2Home');
  await view.rerender(<Tabs kind="biz" active="home" />);
  expect(handlers).toHaveLength(1);
  await press();
  expect(router.replace).toHaveBeenCalledTimes(1);

  on('/v2/B6Staff');
  await view.rerender(<Tabs kind="biz" active="hiring" />);
  expect(handlers).toHaveLength(0);
});
