import { fireEvent, screen } from '@testing-library/react-native';
import { router } from '@/test/expo-router-mock';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import LiveQ4Appeal from './LiveQ4Appeal';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const journeyWith = (hits: unknown[]) => async () => ({ entries: [], hits, guarantee: null }) as never;
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveQ4Appeal /></V2Provider>, { api, account: account({ profiles: [jsProfile] }) });

describe('question a warning, connected (LiveQ4Appeal)', () => {
  it('sends which warning and why, with no number in it, and promises no date', async () => {
    const api = fakeApi({ journey: journeyWith([{ id: 'h-1', reason: 'interview_no_show', at: '2026-12-01T06:00:00.000Z', reversed: false }]), requestCallback: async () => ({}) as never });
    await show(api);
    expect(await screen.findByTestId('q4-send')).toBeDisabled();
    await fireEvent.press(screen.getByText('I was there'));
    await fireEvent.changeText(screen.getByTestId('q4-more'), 'ask 9876543210');
    await fireEvent.press(screen.getByTestId('q4-send'));
    expect(await screen.findByTestId('q4-sent')).toHaveTextContent(/If you are right, the warning is removed/);
    const { note } = api.requestCallback.mock.calls[0]![0];
    expect(note).toMatch(/warning is wrong.*was there.*ask/);
    expect(note).not.toMatch(/\d/);
    await fireEvent.press(screen.getByTestId('q4-back'));
    expect(router.replace).toHaveBeenCalledWith('/v2/J7MyJobs');
  });

  it('with more than one warning the person picks which one', async () => {
    const hits = [{ id: 'h-1', reason: 'interview_no_show', at: '2026-12-01T06:00:00.000Z', reversed: false }, { id: 'h-2', reason: 'no_pickup', at: '2026-12-03T06:00:00.000Z', reversed: false }];
    const api = fakeApi({ journey: journeyWith(hits), requestCallback: async () => ({}) as never });
    await show(api);
    await fireEvent.press(await screen.findByText('I was there'));
    expect(screen.getByTestId('q4-send')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('q4-hit-h-2'));
    await fireEvent.press(screen.getByTestId('q4-send'));
    await screen.findByTestId('q4-sent');
    expect(api.requestCallback.mock.calls[0]![0].note).toMatch(/\(no pickup\): was there/);
  });

  it('with no warning there is nothing to send', async () => {
    await show(fakeApi({ journey: journeyWith([]) }));
    expect(await screen.findByTestId('q4-none')).toHaveTextContent('You have no warnings');
    expect(screen.queryByTestId('q4-send')).toBeNull();
  });
});
