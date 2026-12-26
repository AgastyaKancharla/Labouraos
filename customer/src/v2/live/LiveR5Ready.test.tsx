import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, refHome, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import R5Ready from '../screens/R5Ready';
import { V2Provider } from '../store';
import LiveR5Ready from './LiveR5Ready';
import { checksDone, dayOf, partnerChecks, rewardOf, rewardWords } from './partnerParts';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const refAccount = () => account({ pinSet: true, phoneVerified: false, profiles: [refProfile] });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveR5Ready /></V2Provider>, { api, account: refAccount() });

/** The kind of every element the screen draws (to prove that no field to type in exists). */
function elementTypes(): string[] {
  const types: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      const element = node as { type?: unknown; children?: unknown };
      if (typeof element.type === 'string') types.push(element.type);
      walk(element.children);
    }
  };
  walk(screen.toJSON());
  return types;
}

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected "before you can be paid" (LiveR5Ready)', () => {
  it('mirrors the server\'s four checks: which are done, which are waiting, and where to ask for the payout details', async () => {
    const api = fakeApi({ home: async () => refHome({ steps: { terms: 'done', selfie: 'done', idCheck: 'not_started', upi: 'in_progress' } }) });
    await show(api);
    expect(await screen.findByText('2 of 4 done')).toBeTruthy();
    expect(api.home).toHaveBeenCalledWith('p-ref');
    expect(screen.getByTestId('r5-status')).toHaveTextContent(/2 still waiting.*₹200 is waiting for you.*Laboura needs all four before it can pay you/);
    expect(screen.getByTestId('r5-check-terms')).toHaveTextContent(/Partner terms.*Done$/);
    expect(screen.getByTestId('r5-check-selfie')).toHaveTextContent(/Your photo.*Done$/);
    expect(screen.getByTestId('r5-check-idCheck')).toHaveTextContent(/ID check.*Waiting$/);
    expect(screen.getByTestId('r5-check-upi')).toHaveTextContent(/Payout details.*Not done yet$/);
    expect(screen.getByTestId('r5-payout-help')).toHaveTextContent("To add or change your payout details, ask Laboura's team for a call. Tap here to open Help.");

    // The terms, the photo and the ID check are done in the app.
    await fireEvent.press(screen.getByTestId('r5-do'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify?for=referral_partner');
    // Help is the real Help screen, where a call back is asked for.
    await fireEvent.press(screen.getByTestId('r5-payout-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
    expect(screen.queryByText(/call me/i)).toBeNull();

    // No camera, no ID scan, no UPI field, no badge, and nothing of the sample screen.
    expect(elementTypes()).not.toContain('TextInput');
    expect(screen.queryByTestId('r5-cta')).toBeNull();
    expect(screen.queryByTestId('r5-upi')).toBeNull();
    expect(screen.queryByTestId('r5-other-id')).toBeNull();
    expect(screen.queryByText(/₹150/)).toBeNull();
    expect(screen.queryByText(/Kiran|Ramesh|ramesh@ybl|RF-00482/)).toBeNull();
    expect(screen.queryByText(/PARTNER ID|VERIFIED|You can now be paid/)).toBeNull();
  });

  it('with nothing done every check is waiting, and with no reward waiting no amount is named', async () => {
    const money = { ...refHome().money, duePaise: 0, approvedPaise: 0 };
    await show(fakeApi({ home: async () => refHome({ money, steps: { terms: 'not_started', selfie: 'not_started', idCheck: 'not_started', upi: 'not_started' } }) }));
    expect(await screen.findByText('0 of 4 done')).toBeTruthy();
    expect(screen.getByTestId('r5-status')).toHaveTextContent(/4 still waiting.*Some checks are still waiting/);
    for (const key of ['terms', 'selfie', 'idCheck', 'upi']) expect(screen.getByTestId(`r5-check-${key}`)).toHaveTextContent(/Waiting$/);
  });

  it('with all four done on the server it says so on the Partner ID card, with no step left to ask about', async () => {
    const api = fakeApi({ home: async () => refHome() });
    await show(api);
    expect(await screen.findByText('4 of 4 done')).toBeTruthy();
    expect(screen.getByTestId('r5-status')).toHaveTextContent('Your four checks are done₹200 is waiting. It reaches you after Laboura approves it.');
    // VERIFIED because the server says this partner's own ID check is done.
    expect(screen.getByTestId('r5-card')).toHaveTextContent(/PARTNER ID.*VERIFIED.*Test Partner.*RF-0042.*₹200 per joining.*2 referred.*₹200 waiting.*₹200 paid/);
    for (const key of ['terms', 'selfie', 'idCheck', 'upi']) expect(screen.getByTestId(`r5-check-${key}`)).toHaveTextContent(/Done$/);
    expect(screen.queryByTestId('r5-payout-help')).toBeNull();
    expect(screen.queryByTestId('r5-do')).toBeNull();
    await fireEvent.press(screen.getByTestId('r5-payouts'));
    expect(router.push).toHaveBeenCalledWith('/v2/R4Payouts');
  });

  it('a paused partner is told so', async () => {
    await show(fakeApi({ home: async () => refHome({ paused: true }) }));
    expect(await screen.findByTestId('r5-paused')).toHaveTextContent(/Your partner account is paused\. New referrals are not taken for now\. Money you already earned is still paid\./);
  });

  it('a failed load can be tried again, and the server\'s own wording is not shown', async () => {
    const home = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(refHome());
    await show(fakeApi({ home }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByText('4 of 4 done')).toBeTruthy();
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('with no partner profile it goes back to the start', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveR5Ready /></V2Provider>, { api, account: account({ profiles: [] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.home).not.toHaveBeenCalled();
  });
});

describe('the partner screens\' shared parts', () => {
  it('reads the checks, the reward and the reward\'s state from the server\'s answer only', () => {
    const home = refHome({ steps: { terms: 'done', selfie: 'not_started', idCheck: 'in_progress', upi: 'done' } });
    expect(partnerChecks(home).map((check) => `${check.key}:${check.state}`)).toEqual(['terms:done', 'selfie:not_started', 'idCheck:in_progress', 'upi:done']);
    expect(checksDone(home)).toBe(2);
    expect(rewardOf(home)).toBe(20_000);
    expect(rewardOf(refHome({ money: { ...refHome().money, rewardPaise: 0 } }))).toBeNull();
    expect(rewardOf(null)).toBeNull();
    expect(rewardWords('due', null, null)).toBe('Waiting for Laboura to approve');
    expect(rewardWords('approved', null, null)).toBe('Approved, payment on its way');
    expect(rewardWords('paid', '2026-12-02T05:00:00Z', '4821')).toBe('Paid Wed 2 Dec · ref …4821');
    expect(rewardWords('paid', null, null)).toBe('Paid');
    expect(dayOf('2026-12-02T05:00:00Z')).toBe('Wed 2 Dec');
    expect(dayOf('not a date')).toBeNull();
    expect(dayOf(null)).toBeNull();
  });
});

describe('R5Ready: the switch between the sample and the connected screen', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample, with no providers', async () => {
    await render(<V2Provider><R5Ready /></V2Provider>);
    expect(screen.getByTestId('r5-cta')).toBeTruthy();
    expect(screen.getByText('₹150 is waiting for you')).toBeTruthy();
  });

  it('the connected build draws the real screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><R5Ready /></V2Provider>, { api: fakeApi({ home: async () => refHome() }), account: refAccount() });
    expect(await screen.findByText('4 of 4 done')).toBeTruthy();
    expect(screen.queryByTestId('r5-cta')).toBeNull();
    expect(screen.queryByText('₹150 is waiting for you')).toBeNull();
  });
});
