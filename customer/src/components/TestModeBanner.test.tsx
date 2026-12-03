import { act, render, screen } from '@testing-library/react-native';
import { announceTestMode } from '@/api/testMode';
import { TestModeBanner, TEST_BANNER_SECONDS } from './TestModeBanner';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

describe('test-mode code strip (2 Dec)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows the code, then closes itself so it stops covering the header', async () => {
    await render(<TestModeBanner />);
    await act(async () => announceTestMode({ testModeBanner: 'Test mode code: 123456' }));
    expect(screen.getByTestId('test-mode-banner')).toHaveTextContent(/123456/);
    // 3 Dec: messages go on WhatsApp first, so the note must not say "SMS".
    expect(screen.getByText('Test mode: nothing is sent, so the code is shown here.')).toBeTruthy();
    expect(screen.queryByText(/SMS/)).toBeNull();
    await act(async () => jest.advanceTimersByTime((TEST_BANNER_SECONDS - 1) * 1000));
    expect(screen.queryByTestId('test-mode-banner')).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(2000));
    expect(screen.queryByTestId('test-mode-banner')).toBeNull();
  });
});
