import { BackHandler } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { usePathname } from 'expo-router';
import { router } from '@/test/expo-router-mock';
import * as connected from './connected';
import { Tabs } from './ui';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** The phone's back button on the tabs: it once opened the log-in page again (phone test, 27 Dec 2026). */
describe('the back button of the phone on a tab', () => {
  let press: ((event: never) => boolean | null | undefined) | null = null;
  beforeEach(() => {
    press = null;
    jest.clearAllMocks();
    jest.spyOn(connected, 'isV2Connected').mockReturnValue(true);
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      press = handler as typeof press;
      return { remove: () => { if (press === (handler as typeof press)) press = null; } };
    });
  });
  const on = (path: string) => (usePathname as jest.Mock).mockReturnValue(path);

  it('from People it goes to Home', async () => {
    on('/v2/B3People');
    await render(<Tabs kind="biz" active="people" />);
    act(() => void press?.(undefined as never));
    expect(router.replace).toHaveBeenCalledWith('/v2/B2Home');
  });

  it('from Home it opens nothing: the phone takes over (seen on the test phones)', async () => {
    on('/v2/J2Home');
    await render(<Tabs kind="js" active="home" />);
    expect(press).not.toBeNull();
    act(() => void press?.(undefined as never));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('a page that was opened from a tab goes back as always', async () => {
    on('/v2/B6Staff');
    await render(<Tabs kind="biz" active="hiring" />);
    expect(press).toBeNull();
  });
});
