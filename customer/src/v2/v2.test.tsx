import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import { ARTBOARDS, V2_SCREENS } from './artboards';
import { artboardTarget, v2Href } from './nav';
import { isV2Route, V2_REGISTRY } from './registry';
import { isSampleBuild } from './sampleBuild';
import AllScreens from './screens/AllScreens';
import { V2Provider } from './store';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('the remade app (v2): every artboard of the design has a screen', () => {
  beforeEach(() => {
    searchParams.current = {};
    jest.clearAllMocks();
  });

  it('the 89 artboards of the design and the 2 added after it each name a screen that exists', () => {
    expect(ARTBOARDS).toHaveLength(91);
    for (const board of ARTBOARDS) expect(isV2Route(board.screen)).toBe(true);
    expect(Object.keys(V2_REGISTRY).sort()).toEqual([...V2_SCREENS].sort());
  });

  it.each(ARTBOARDS.map((b) => [b.name, b] as const))('%s draws without an error', async (_name, board) => {
    searchParams.current = { ...board.params };
    const Component = V2_REGISTRY[board.screen];
    await render(
      <V2Provider>
        <Component />
      </V2Provider>,
    );
    expect(screen.toJSON()).toBeTruthy();
  });

  it('an address carries the screen and its starting state', () => {
    expect(v2Href('J2Home')).toBe('/v2/J2Home');
    expect(v2Href('J2Home', { state: 'Search active' })).toBe('/v2/J2Home?state=Search%20active');
    expect(artboardTarget('J9g_TeamLead')).toEqual({ screen: 'J9Verify', params: { step: '3', result: 'Team lead check' } });
    expect(artboardTarget('nothing')).toBeNull();
  });

  it('the list of every screen opens the one that is tapped, with its starting state', async () => {
    await render(<AllScreens />);
    await fireEvent.press(screen.getByTestId('v2-all-J2c_HomeSearch'));
    expect(router.push).toHaveBeenCalledWith('/v2/J2Home?state=Search%20active');
  });

  it('only a build made with EXPO_PUBLIC_SAMPLE_BUILD=1 is a sample build', () => {
    const before = process.env.EXPO_PUBLIC_SAMPLE_BUILD;
    delete process.env.EXPO_PUBLIC_SAMPLE_BUILD;
    expect(isSampleBuild()).toBe(false);
    process.env.EXPO_PUBLIC_SAMPLE_BUILD = '1';
    expect(isSampleBuild()).toBe(true);
    if (before === undefined) delete process.env.EXPO_PUBLIC_SAMPLE_BUILD;
    else process.env.EXPO_PUBLIC_SAMPLE_BUILD = before;
  });
});
