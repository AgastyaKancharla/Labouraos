import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { signupIntent } from '@/auth/signupIntent';
import { renderWithApp } from '@/test/render';
import Welcome from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** Welcome, version 3 (Agastya, 2 Dec 2026): the cards are the start; no "Get started" button. */
describe('Welcome', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    signupIntent.clear();
  });

  it('shows the LABOURA wordmark with the tagline and no Get started button', async () => {
    await renderWithApp(<Welcome />);
    expect(screen.getByTestId('welcome-wordmark')).toBeTruthy();
    expect(screen.getByTestId('welcome-tagline')).toHaveTextContent('THE RIGHT PEOPLE. RIGHT WHEN YOU NEED.');
    expect(screen.queryByTestId('welcome-start')).toBeNull();
    expect(screen.queryByText('Get started')).toBeNull();
  });

  it.each([
    ['job_seeker', 'Find a job'],
    ['business', 'Hire staff'],
    ['referral_partner', 'Refer and earn'],
  ] as const)('tapping the %s card goes to sign-in and remembers the choice', async (kind, title) => {
    await renderWithApp(<Welcome />);
    expect(screen.getByText(title)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId(`welcome-card-${kind}`)));
    expect(router.push).toHaveBeenCalledWith('/sign-in');
    expect(signupIntent.get()).toBe(kind);
  });

  it('"Already registered? Sign in" signs in without a choice', async () => {
    signupIntent.set('business');
    await renderWithApp(<Welcome />);
    await act(async () => fireEvent.press(screen.getByTestId('welcome-sign-in')));
    expect(router.push).toHaveBeenCalledWith('/sign-in');
    expect(signupIntent.get()).toBeNull();
  });
});
