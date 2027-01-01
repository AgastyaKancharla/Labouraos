import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, Keyboard, Text } from 'react-native';
import { scrollFor } from './keyboard';
import { Btn, Header, Screen } from './ui';

describe('typing with the phone\'s own keyboard (26 Dec 2026)', () => {
  it('scrolls so that the box and what is under it are in sight, but never pushes the box\'s label off', () => {
    const page = { top: 100, bottom: 400 };
    expect(scrollFor({ top: 150, bottom: 200 }, page)).toBe(0);
    expect(scrollFor({ top: 330, bottom: 380 }, page)).toBe(70);
    expect(scrollFor({ top: 160, bottom: 380 }, page)).toBe(20);
    expect(scrollFor({ top: 100, bottom: 420 }, page)).toBe(0);
  });

  const listeners: Record<string, ((e?: unknown) => void)[]> = {};
  const say = async (name: string, height?: number) => act(async () => listeners[name]?.forEach((f) => f(height === undefined ? undefined : { endCoordinates: { height } })));

  beforeEach(() => {
    for (const name of Object.keys(listeners)) delete listeners[name];
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, f: (e?: unknown) => void) => {
      (listeners[name] ??= []).push(f);
      return { remove: () => undefined };
    }) as never);
  });
  afterEach(() => jest.restoreAllMocks());

  const page = () => render(<Screen header={<Header back kicker="2 of 10" title="Your work" progress={20} />} footer={<Btn label="Continue" testID="next" />}><Text>box</Text></Screen>);

  it('on a small phone the blue top gets short and the bottom button makes way; both come back after', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2, fontScale: 1 });
    await page();
    await say('keyboardDidShow', 290);
    expect(screen.queryByTestId('next')).toBeNull();
    expect(screen.queryByText('2 of 10')).toBeNull();
    expect(screen.getByText('Your work')).toBeTruthy();
    await say('keyboardDidHide');
    expect(screen.getByTestId('next')).toBeTruthy();
    expect(screen.getByText('2 of 10')).toBeTruthy();
  });

  it('on a tall phone everything stays, above the keyboard', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 412, height: 915, scale: 2, fontScale: 1 });
    await page();
    await say('keyboardDidShow', 320);
    expect(screen.getByTestId('next')).toBeTruthy();
    expect(screen.getByText('2 of 10')).toBeTruthy();
  });
});
