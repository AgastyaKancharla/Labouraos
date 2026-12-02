import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { searchParams } from '@/test/expo-router-mock';
import { renderWithApp } from '@/test/render';
import LanguageScreen from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Language screen (first screen, 1 Dec)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    searchParams.current = {};
  });

  it('shows all six languages by their own names and starts the app after a pick', async () => {
    await renderWithApp(<LanguageScreen />);
    for (const name of ['English', 'हिन्दी', 'ಕನ್ನಡ', 'తెలుగు', 'தமிழ்', 'മലയാളം']) expect(screen.getByText(name)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('language-hi')));
    expect(router.replace).toHaveBeenCalledWith('/');
  });
});

describe('changing the language from inside the app (2 Dec)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('the Home header has a language button that opens the picker', async () => {
    const { AppHeader } = require('@/components');
    await renderWithApp(<AppHeader title="Asha" showAccountActions />);
    await act(async () => fireEvent.press(screen.getByTestId('header-language')));
    expect(router.push).toHaveBeenCalledWith('/language?change=1');
  });

  it('the header menu offers Language', async () => {
    const { AppHeader } = require('@/components');
    await renderWithApp(<AppHeader title="Asha" showAccountActions />);
    await act(async () => fireEvent.press(screen.getByTestId('header-menu')));
    await act(async () => fireEvent.press(screen.getByTestId('menu-language')));
    expect(router.push).toHaveBeenCalledWith('/language?change=1');
  });

  it('picking a language while changing goes back to where the person was', async () => {
    searchParams.current = { change: '1' };
    (router.canGoBack as jest.Mock).mockReturnValue(true);
    await renderWithApp(<LanguageScreen />);
    await act(async () => fireEvent.press(screen.getByTestId('language-te')));
    expect(router.back).toHaveBeenCalled();
  });
});
