import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import { PIN_PROOF, type DeletionInfo } from '@/api/types';
import { router } from '@/test/expo-router-mock';
import { account, bizProfile, jsProfile, refHome, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import X3Delete from '../screens/X3Delete';
import { V2Provider } from '../store';
import LiveDeletionWaiting from './LiveDeletionWaiting';
import LiveX3Delete, { keptLine } from './LiveX3Delete';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** The server's sign-in today: the number and a 4-digit PIN, no codes. */
const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const });

const info = (over: Partial<DeletionInfo> = {}): DeletionInfo => ({ guaranteeRunning: false, kept: ['payments', 'invoices'], openRequest: false, ...over });

const done = { status: 'requested' as const };

const pinAccount = (profiles = [jsProfile]) => account({ phoneVerified: false, pinSet: true, profiles });

const draw = (api: ReturnType<typeof fakeApi>, me = pinAccount()) =>
  renderWithApp(
    <V2Provider>
      <LiveX3Delete />
    </V2Provider>,
    { api, account: me },
  );

/** From the first page to the page that asks for the PIN. */
const toConfirm = async () => {
  await fireEvent.press(await screen.findByTestId('x3-continue'));
  await screen.findByTestId('x3-pin');
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the connected "Delete my account" (LiveX3Delete)', () => {
  it('says first what the server says, and no sample promise', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info() });
    await draw(api);
    expect(await screen.findByTestId('x3-kept')).toHaveTextContent(/Kept, because the law asks.*Payments, invoices/);
    expect(screen.getByTestId('x3-how-long')).toHaveTextContent(/Our team deletes it within 30 days/);
    expect(screen.queryByTestId('x3-guarantee')).toBeNull();
    // Nothing of the sample page: its days, its plan, its pause button, its reasons or its money.
    for (const sample of [/8 years/, /24 days left/, /Pause my profile/, /Why are you leaving/, /WhatsApp/, /₹/, /Placement service/]) expect(screen.queryByText(sample)).toBeNull();
    expect(api.requestDeletion).not.toHaveBeenCalled();
  });

  it('nothing is sent without a 4-digit PIN; then the exact request, "Request received", and Close signs out', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info(), requestDeletion: async () => done });
    const { store } = await draw(api);
    await toConfirm();
    // No tick is asked when the server does not need one.
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByTestId('x3-delete')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('x3-pin'), '482');
    expect(screen.getByTestId('x3-delete')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('x3-delete'));
    expect(api.requestDeletion).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('x3-pin'), '4821');
    expect(screen.getByTestId('x3-delete')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('x3-delete'));
    await waitFor(() => expect(api.requestDeletion).toHaveBeenCalledTimes(1));
    expect(api.requestDeletion).toHaveBeenCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: false });
    // The PIN is the proof: no code is asked for.
    expect(api.sendStepUp).not.toHaveBeenCalled();

    expect(await screen.findByTestId('x3-done')).toHaveTextContent('Request received');
    expect(screen.getByTestId('x3-done-kept')).toHaveTextContent('What we must keep: Payments, invoices.');
    // It is a request that the team works by hand: no "deleted" and no number of days.
    expect(screen.queryByText(/Your account is deleted/)).toBeNull();
    expect(screen.queryByText(/days/)).toBeNull();
    expect(store.token()).not.toBeNull();

    await fireEvent.press(screen.getByTestId('x3-close'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(store.token()).toBeNull();
  });

  it('while the guarantee is running: the warning, and nothing is sent without the tick', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info({ guaranteeRunning: true }), requestDeletion: async () => done });
    await draw(api);
    expect(await screen.findByTestId('x3-guarantee')).toHaveTextContent(/ends your refund/);
    await toConfirm();
    await fireEvent.changeText(screen.getByTestId('x3-pin'), '4821');
    expect(screen.getByTestId('x3-delete')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('x3-delete'));
    expect(api.requestDeletion).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('checkbox'));
    expect(screen.getByText('I understand I lose my refund')).toBeTruthy();
    expect(screen.getByTestId('x3-delete')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('x3-delete'));
    await waitFor(() => expect(api.requestDeletion).toHaveBeenCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: true }));
    expect(await screen.findByTestId('x3-done')).toBeTruthy();
  });

  it('a wrong PIN shows the plain error, empties the box and deletes nothing', async () => {
    const wrong = new ApiError({ status: 400, messages: ['PIN does not match'], body: { code: 'PIN_INVALID', attemptsLeft: 3 } });
    const wrongNoCount = new ApiError({ status: 400, messages: ['PIN does not match'], body: { code: 'PIN_INVALID' } });
    const locked = new ApiError({ status: 429, messages: ['Too many attempts'], body: { code: 'PIN_LOCKED', lockedUntil: '2026-12-25T08:35:00.000Z' } });
    const requestDeletion = jest.fn().mockRejectedValueOnce(wrong).mockRejectedValueOnce(wrongNoCount).mockRejectedValueOnce(locked).mockResolvedValue(done);
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info(), requestDeletion });
    await draw(api);
    await toConfirm();

    await fireEvent.changeText(screen.getByTestId('x3-pin'), '1111');
    await fireEvent.press(screen.getByTestId('x3-delete'));
    expect(await screen.findByTestId('x3-problem')).toHaveTextContent('Wrong PIN. 3 tries left.');
    expect(screen.getByTestId('x3-pin').props.value).toBe('');
    expect(screen.getByTestId('x3-delete')).toBeDisabled();
    expect(screen.queryByTestId('x3-done')).toBeNull();
    expect(screen.queryByText(/PIN does not match/)).toBeNull();

    await fireEvent.changeText(screen.getByTestId('x3-pin'), '2222');
    await fireEvent.press(screen.getByTestId('x3-delete'));
    await waitFor(() => expect(screen.getByTestId('x3-problem')).toHaveTextContent('Wrong PIN. Please try again.'));

    await fireEvent.changeText(screen.getByTestId('x3-pin'), '3333');
    await fireEvent.press(screen.getByTestId('x3-delete'));
    await waitFor(() => expect(screen.getByTestId('x3-problem')).toHaveTextContent('Too many wrong PINs. Try again after 2:05 PM.'));
    expect(screen.queryByTestId('x3-done')).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();

    // The right PIN afterwards goes through.
    await fireEvent.changeText(screen.getByTestId('x3-pin'), '4821');
    await fireEvent.press(screen.getByTestId('x3-delete'));
    expect(await screen.findByTestId('x3-done')).toBeTruthy();
    expect(requestDeletion).toHaveBeenLastCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: false });
  });

  it('when the server asks for the tick (a refund still owed), it is asked in plain words and sent again', async () => {
    const needsTick = new ApiError({
      status: 409,
      messages: ['Your refund is still owed: it will be paid first, and your account is deleted after it is paid'],
      body: { code: 'GUARANTEE_WARNING_REQUIRED', guaranteeRunning: false, refundOwed: true },
    });
    const requestDeletion = jest.fn().mockRejectedValueOnce(needsTick).mockResolvedValue(done);
    const deletionInfo = jest.fn(async () => info());
    const api = fakeApi({ config: pinConfig, deletionInfo, requestDeletion });
    await draw(api);
    await toConfirm();
    await fireEvent.changeText(screen.getByTestId('x3-pin'), '4821');
    await fireEvent.press(screen.getByTestId('x3-delete'));

    expect(await screen.findByTestId('x3-problem')).toHaveTextContent('Your refund is still owed. It will be paid first, and your account is deleted after it is paid. Tick the box, then type your PIN again.');
    expect(screen.queryByText(/still owed:/)).toBeNull();
    expect(requestDeletion).toHaveBeenLastCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: false });
    // What the server says is read again.
    await waitFor(() => expect(deletionInfo).toHaveBeenCalledTimes(2));

    await fireEvent.changeText(screen.getByTestId('x3-pin'), '4821');
    expect(screen.getByTestId('x3-delete')).toBeDisabled();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByTestId('x3-delete'));
    await waitFor(() => expect(requestDeletion).toHaveBeenLastCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: true }));
    expect(await screen.findByTestId('x3-done')).toBeTruthy();
  });

  it('a request that is already open: says so and offers no second one', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info({ openRequest: true }) });
    await draw(api);
    expect(await screen.findByTestId('x3-open-request')).toHaveTextContent('Your request to delete your account is already being handled. If you changed your mind, talk to Laboura from Help.');
    expect(screen.queryByTestId('x3-take-back')).toBeNull();
    expect(screen.queryByTestId('x3-continue')).toBeNull();
    expect(screen.getByTestId('x3-keep')).toBeTruthy();
    expect(api.requestDeletion).not.toHaveBeenCalled();
  });

  it('an open request can be taken back while the team has not started', async () => {
    const deletionInfo = jest.fn().mockResolvedValueOnce(info({ openRequest: true, canTakeBack: true })).mockResolvedValue(info());
    const api = fakeApi({ config: pinConfig, deletionInfo, cancelDeletion: async () => undefined });
    await draw(api);
    expect(await screen.findByTestId('x3-open-request')).toHaveTextContent(/You can still take it back: tap Keep my account/);
    await fireEvent.press(screen.getByTestId('x3-take-back'));
    expect(await screen.findByTestId('x3-kept-account')).toHaveTextContent('Your account stays. Nothing was deleted.');
    expect(api.cancelDeletion).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('x3-open-request')).toBeNull());
    expect(api.requestDeletion).not.toHaveBeenCalled();
  });

  it('too late to take it back: says so plainly, never that the account stays', async () => {
    const started = new ApiError({ status: 409, messages: ['There is no deletion request that can still be cancelled'], body: { code: 'NOT_ALLOWED' } });
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info({ openRequest: true, canTakeBack: true }), cancelDeletion: jest.fn().mockRejectedValue(started) });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('x3-take-back'));
    expect(await screen.findByTestId('x3-take-back-problem')).toHaveTextContent('Our team has already started on it, so it cannot be taken back here. Talk to Laboura from Help.');
    expect(screen.queryByTestId('x3-kept-account')).toBeNull();
  });

  it('"Keep my account" goes back and sends nothing', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info() });
    await draw(api);
    await screen.findByTestId('x3-continue');
    (router.canGoBack as jest.Mock).mockReturnValueOnce(true);
    await fireEvent.press(screen.getByTestId('x3-keep'));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(api.requestDeletion).not.toHaveBeenCalled();
  });

  it('with codes instead of a PIN it says plainly that it cannot be done here, and sends nothing', async () => {
    // The default test config has no sign-in mode, which reads as codes.
    const api = fakeApi({ deletionInfo: async () => info() });
    await draw(api, account({ profiles: [bizProfile] }));
    await fireEvent.press(await screen.findByTestId('x3-continue'));
    expect(await screen.findByTestId('x3-no-code')).toHaveTextContent(/needs a code that we cannot send right now/);
    expect(screen.queryByTestId('x3-pin')).toBeNull();
    expect(screen.queryByTestId('x3-delete')).toBeNull();
    await fireEvent.press(screen.getByTestId('x3-open-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
    expect(api.sendStepUp).not.toHaveBeenCalled();
    expect(api.requestDeletion).not.toHaveBeenCalled();
  });

  it('what the server says cannot be loaded: no way on until it can', async () => {
    const deletionInfo = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(info());
    await draw(fakeApi({ config: pinConfig, deletionInfo }));
    expect(await screen.findByText('Could not reach Laboura. Check your internet and try again.')).toBeTruthy();
    expect(screen.queryByTestId('x3-continue')).toBeNull();
    await fireEvent.press(screen.getByTestId('live-retry'));
    expect(await screen.findByTestId('x3-continue')).toBeTruthy();
  });

  it('a partner with rewards on their way is told the server\'s own amount first', async () => {
    const shown = await draw(fakeApi({ config: pinConfig, deletionInfo: async () => info(), home: async () => refHome() }), pinAccount([refProfile]));
    expect(await screen.findByTestId('x3-rewards')).toHaveTextContent(/₹200 is waiting for you\. Talk to Laboura about it first\./);
    expect(screen.getByText('Referral partner')).toBeTruthy();
    await shown.unmount();

    // With nothing waiting, or a home that cannot be read, no amount is named and the way on stays.
    const failed = fakeApi({ config: pinConfig, deletionInfo: async () => info(), home: jest.fn().mockRejectedValue(networkError()) });
    await draw(failed, pinAccount([refProfile]));
    expect(await screen.findByTestId('x3-continue')).toBeTruthy();
    await waitFor(() => expect(failed.home).toHaveBeenCalledWith('p-ref'));
    expect(screen.queryByTestId('x3-rewards')).toBeNull();
  });

  it('"Need help?" opens the remade Help', async () => {
    await draw(fakeApi({ config: pinConfig, deletionInfo: async () => info() }));
    await fireEvent.press(await screen.findByTestId('x3-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
  });

  it('names what is kept in plain words', () => {
    expect(keptLine(['payments', 'invoices', 'refunds', 'payouts'])).toBe('Payments, invoices, refunds, payouts');
    expect(keptLine([])).toBe('');
  });
});

describe('deleting at once (a server that says canDeleteNow)', () => {
  const clean = (over: Partial<DeletionInfo> = {}) => info({ canDeleteNow: true, blockers: [], ...over });
  const erased = async () => ({ status: 'done' as const, kept: ['payments' as const] });
  const confirm = async (pin = '4821') => {
    await fireEvent.changeText(screen.getByTestId('x3-pin'), pin);
    await fireEvent.press(screen.getByTestId('x3-delete'));
  };

  it('nothing in the way: three facts, the last question, deleteNow, and Close signs out', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => clean(), deleteNow: erased });
    const { store } = await draw(api);
    expect(await screen.findByText('Cannot be undone')).toBeTruthy();
    expect(screen.queryByTestId('x3-how-long')).toBeNull();
    await toConfirm();
    expect(screen.getByText('Delete your account now?')).toBeTruthy();
    expect(screen.getByTestId('x3-delete')).toHaveTextContent('Delete now');
    await confirm();
    expect(await screen.findByTestId('x3-done')).toHaveTextContent('Your account is deleted.');
    expect(screen.getByTestId('x3-done-kept')).toHaveTextContent('What we must keep: Payments.');
    expect(api.deleteNow).toHaveBeenCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: false });
    expect(api.requestDeletion).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('x3-close'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(store.token()).toBeNull();
  });

  it('left for the team to finish (202): "Almost done", never "deleted"', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => clean(), deleteNow: async () => ({ status: 'in_progress' as const, kept: [] }) });
    await draw(api);
    await toConfirm();
    await confirm();
    expect(await screen.findByTestId('x3-done')).toHaveTextContent('Almost done. Our team finishes it within 30 days.');
    expect(screen.queryByText('Your account is deleted.')).toBeNull();
  });

  it('a wrong PIN deletes nothing', async () => {
    const wrong = new ApiError({ status: 400, messages: ['x'], body: { code: 'PIN_INVALID', attemptsLeft: 2 } });
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => clean(), deleteNow: jest.fn().mockRejectedValue(wrong) });
    await draw(api);
    await toConfirm();
    await confirm('1111');
    expect(await screen.findByTestId('x3-problem')).toHaveTextContent('Wrong PIN. 2 tries left.');
    expect(screen.queryByTestId('x3-done')).toBeNull();
  });

  it('a running guarantee needs the tick', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => clean({ guaranteeRunning: true }), deleteNow: erased });
    await draw(api);
    await toConfirm();
    await confirm();
    expect(api.deleteNow).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByTestId('x3-delete'));
    await waitFor(() => expect(api.deleteNow).toHaveBeenCalledWith({ otp: { requestId: PIN_PROOF, code: '4821' }, acceptGuaranteeLoss: true }));
  });

  it.each([
    ['refund_owed', 'Your refund is still to be paid. We pay it first.', '/v2/Q1Payment'],
    ['refund_pending', 'Your refund is still to be paid. We pay it first.', '/v2/Q1Payment'],
    ['money_pending', 'A payment is still open.', '/v2/Q1Payment'],
    ['open_interview', 'You have an interview fixed. Cancel it or finish it first.', '/v2/J6Interview'],
    ['live_placement', 'A job through Laboura is still running.', '/v2/J7MyJobs'],
    ['open_vacancy', 'You have an open vacancy. Close it first.', '/v2/B2Home'],
    ['open_claim', 'Our team is checking something on your account.', '/v2/X2Help'],
    ['bypass_flag', 'Our team is checking something on your account.', '/v2/X2Help'],
    ['refund_check_failed', 'Our team is checking something on your account.', '/v2/X2Help'],
    ['staff_member', 'Other people use this business in the app.', '/v2/X2Help'],
    ['shared_business', 'Other people use this business in the app.', '/v2/X2Help'],
  ])('%s: says it in plain words and links to the page', async (code, words, to) => {
    await draw(fakeApi({ config: pinConfig, deletionInfo: async () => info({ canDeleteNow: false, blockers: [{ code, profileKind: 'job_seeker' }] }) }));
    expect(await screen.findByTestId('x3-blocked')).toHaveTextContent('We cannot delete it right now.');
    expect(screen.getByTestId('delete-blocker-0')).toHaveTextContent(new RegExp(words.replace(/\./g, '\\.')));
    expect(screen.queryByTestId('x3-continue')).toBeNull();
    await fireEvent.press(screen.getByTestId('delete-blocker-0'));
    expect(router.push).toHaveBeenCalledWith(to);
  });

  it('something in the way: "Ask our team to delete it" sends the request, not deleteNow', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info({ canDeleteNow: false, blockers: [{ code: 'money_pending', profileKind: null }] }), requestDeletion: async () => done });
    await draw(api);
    await fireEvent.press(await screen.findByTestId('x3-ask'));
    await screen.findByTestId('x3-pin');
    await confirm();
    expect(await screen.findByTestId('x3-done')).toHaveTextContent('Request received');
    expect(screen.getByText('We delete it when this is finished, within 30 days.')).toBeTruthy();
    expect(api.deleteNow).not.toHaveBeenCalled();
  });
});

describe('the page of an account waiting to be deleted', () => {
  const show = (api: ReturnType<typeof fakeApi>) =>
    renderWithApp(
      <V2Provider>
        <LiveDeletionWaiting />
      </V2Provider>,
      { api, account: account({ phoneVerified: false, pinSet: true, profiles: [jsProfile], status: 'deletion_requested' }) },
    );

  it('shows what is in the way, Help and Sign out; "Delete now" only when it can be done', async () => {
    await show(fakeApi({ config: pinConfig, deletionInfo: async () => info({ openRequest: true, canTakeBack: true, canDeleteNow: false, blockers: [{ code: 'open_interview', profileKind: 'job_seeker' }] }) }));
    expect(await screen.findByTestId('delete-blocker-0')).toBeTruthy();
    expect(screen.queryByTestId('waiting-delete-now')).toBeNull();
    expect(screen.getByTestId('waiting-help')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('waiting-sign-out'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  });

  it('nothing in the way: "Delete now" goes to the last question, and "Keep my account" opens home', async () => {
    const api = fakeApi({ config: pinConfig, deletionInfo: async () => info({ openRequest: true, canTakeBack: true, canDeleteNow: true, blockers: [] }), cancelDeletion: async () => undefined });
    await show(api);
    await fireEvent.press(await screen.findByTestId('waiting-delete-now'));
    expect(router.push).toHaveBeenCalledWith('/v2/X3Delete?now=1');
    await fireEvent.press(screen.getByTestId('waiting-keep'));
    await waitFor(() => expect(api.cancelDeletion).toHaveBeenCalled());
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/J2Home'));
  });
});

describe('the switch in X3Delete', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample page, with no providers', async () => {
    await render(
      <V2Provider>
        <X3Delete />
      </V2Provider>,
    );
    expect(screen.getByTestId('x3-delete-screen')).toBeTruthy();
    expect(screen.getByTestId('x3-pause')).toBeTruthy();
  });

  it('the connected build draws the real page', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(
      <V2Provider>
        <X3Delete />
      </V2Provider>,
      { api: fakeApi({ config: pinConfig, deletionInfo: async () => info() }), account: pinAccount() },
    );
    expect(await screen.findByTestId('x3-delete-live')).toBeTruthy();
    expect(await screen.findByTestId('x3-kept')).toBeTruthy();
    expect(screen.queryByTestId('x3-delete-screen')).toBeNull();
    expect(screen.queryByTestId('x3-pause')).toBeNull();
  });
});
