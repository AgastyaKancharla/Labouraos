import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import J0Details from './J0Details';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('v2 "We have your details" (registered on a call)', () => {
  beforeEach(() => {
    searchParams.current = {};
    router.push.mockClear();
    router.replace.mockClear();
  });

  it('shows what the person told on the call and asks only what is missing', async () => {
    await render(<J0Details />);
    expect(screen.getByText('We have your details')).toBeTruthy();
    expect(screen.getByText('Cook · 4 years')).toBeTruthy();
    expect(screen.getByText('Answer 2 more to continue')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j0-next'));
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Day'));
    expect(screen.getByText('Answer 1 more to continue')).toBeTruthy();
    await fireEvent.press(screen.getByText('Now'));
    // The permissions are still asked: a call can't give them.
    await fireEvent.press(screen.getByTestId('j0-next'));
    expect(router.push).toHaveBeenCalledWith(expect.stringContaining('/v2/J1Register'));
    expect(router.push).toHaveBeenCalledWith(expect.stringContaining('step=9'));
  });

  it('a detail can be corrected, and an empty one is not saved', async () => {
    await render(<J0Details />);
    await fireEvent.press(screen.getByTestId('j0-change-0'));
    await fireEvent.changeText(screen.getByTestId('j0-edit'), 'Ravi Kumar S');
    await fireEvent.press(screen.getByTestId('j0-save'));
    expect(screen.getByText('Ravi Kumar S')).toBeTruthy();
    expect(screen.getByText('Changed')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j0-change-0'));
    await fireEvent.changeText(screen.getByTestId('j0-edit'), '  ');
    await fireEvent.press(screen.getByTestId('j0-save'));
    expect(screen.getByText('Ravi Kumar S')).toBeTruthy();
  });

  it('someone else on this number sees none of the details and can join as a new person', async () => {
    await render(<J0Details />);
    await fireEvent.press(screen.getByTestId('j0-not-mine'));
    expect(screen.queryByText('Cook · 4 years')).toBeNull();
    await fireEvent.press(screen.getByTestId('j0-fresh'));
    expect(router.replace).toHaveBeenCalledWith('/v2/J1Register');
  });

  it('a business sees its own details and goes on to its permissions', async () => {
    searchParams.current = { who: 'Business' };
    await render(<J0Details />);
    expect(screen.getByText('Sri Sai Tiffins')).toBeTruthy();
    await fireEvent.press(screen.getByText('Any shift'));
    await fireEvent.press(screen.getByText('In 1 week'));
    await fireEvent.press(screen.getByTestId('j0-next'));
    expect(router.push).toHaveBeenCalledWith(expect.stringContaining('/v2/B1Register'));
  });
});
