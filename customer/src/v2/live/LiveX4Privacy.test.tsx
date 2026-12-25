import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { PRIVACY_URL } from '@/screens/Privacy';
import LiveX4Privacy from './LiveX4Privacy';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('connected build: privacy', () => {
  it('opens without a sign-in, says how a payment is made and opens the real policy', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<LiveX4Privacy />);
    expect(screen.getByText('If you pay Laboura, you pay by UPI from your own UPI app. This app never asks for your UPI PIN, card number or bank password.')).toBeTruthy();
    expect(screen.getByText(/a selfie and your government ID/)).toBeTruthy();
    // Nothing from the sample page's summary of terms that are not in force.
    expect(screen.queryByText(/3 jobs/)).toBeNull();
    expect(screen.queryByText(/Nobody sees your number/)).toBeNull();
    await fireEvent.press(screen.getByTestId('x4-privacy-open'));
    expect(open).toHaveBeenCalledWith(PRIVACY_URL);
    open.mockRestore();
  });
});
