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
