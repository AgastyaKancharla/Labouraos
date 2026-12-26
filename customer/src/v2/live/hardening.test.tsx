import { Linking, Pressable, Text } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import appConfig from '../../../app.config';
import { errorText } from '@/api/errorText';
import { ApiError } from '@/api/errors';
import { toMatches, type Match } from '@/api/meetings';
import type { PaymentsView } from '@/api/types';
import { ACTIVE_PROFILE_KEY, AuthProvider, DATA_OWNER_KEY, useAuth } from '@/auth/AuthProvider';
import { SessionStore } from '@/auth/session';
import { AppError } from '@/components/AppError';
import { draftKey } from '@/lib/drafts';
import { createMemoryStore } from '@/lib/storage';
import { isUpiUri, openReceiptPage } from '@/sheet/links';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile } from '@/test/fixtures';
import { configWith } from '@/test/interestFixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import type { StepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { ApiProvider } from '@/api/ApiProvider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { V2Provider } from '../store';
import LiveP1Pay from './LiveP1Pay';
import { Matches } from './matchParts';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => jest.clearAllMocks());

describe('addresses from the server', () => {
  it('a receipt opens only when it is https; another scheme is never handed to the phone', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    for (const bad of ['intent://x#Intent;end', 'tel:123', 'http://example.com/r', 'laboura://v2/X3Delete', 'not an address']) await openReceiptPage(bad);
    expect(open).not.toHaveBeenCalled();
    await openReceiptPage('https://files.example.com/receipt/1');
    expect(open).toHaveBeenCalledWith('https://files.example.com/receipt/1');
    open.mockRestore();
  });

  it('only a UPI link counts as one', () => {
    expect(isUpiUri('upi://pay?pa=a@bank')).toBe(true);
    for (const bad of ['https://pay.example.com', 'intent://pay', 'tel:1']) expect(isUpiUri(bad)).toBe(false);
  });
});

it('too many requests (429) is said plainly', () => {
  expect(errorText((key) => key, new ApiError({ status: 429, messages: ['Too Many Requests'] }))).toBe('error.limitReached');
});

it('Android does not back up the app data', () => {
  expect((appConfig as unknown as () => { android: { allowBackup?: boolean } })().android.allowBackup).toBe(false);
});

it('a crash shows a message and a way to try again', async () => {
  const retry = jest.fn();
  await render(<AppError retry={retry} />);
  expect(screen.getByRole('alert')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('app-error-retry'));
  expect(retry).toHaveBeenCalled();
});

describe('what is left on the phone', () => {
  function SignIn({ id }: { id: string }) {
    const { status, completeSignIn } = useAuth();
    return (
      <Pressable testID="in" onPress={() => void completeSignIn({ accessToken: 't', refreshToken: null, account: account({ id }) } as never)}>
        <Text>{status}</Text>
      </Pressable>
    );
  }
  async function signInAs(id: string) {
    const storage = createMemoryStore({ [DATA_OWNER_KEY]: 'first', [draftKey('job_seeker')]: '{"name":"x"}', [ACTIVE_PROFILE_KEY]: 'p1' });
    await render(
      <ApiProvider api={fakeApi()}>
        <QueryClientProvider client={new QueryClient()}>
          <AuthProvider store={new SessionStore(storage)} storage={storage}>
            <SignIn id={id} />
          </AuthProvider>
        </QueryClientProvider>
      </ApiProvider>,
    );
    await screen.findByText('signed_out');
    await fireEvent.press(screen.getByTestId('in'));
    await screen.findByText('signed_in');
    return storage;
  }

  it('the same person signing in again keeps the half-typed form', async () => {
    const storage = await signInAs('first');
    expect(await storage.getItem(draftKey('job_seeker'))).not.toBeNull();
  });

  it('another account never gets it', async () => {
    const storage = await signInAs('second');
    expect(await storage.getItem(draftKey('job_seeker'))).toBeNull();
    expect(await storage.getItem(ACTIVE_PROFILE_KEY)).toBeNull();
    expect(await storage.getItem(DATA_OWNER_KEY)).toBe('second');
  });
});

describe('before paying for a position, the page says what the fixed fee buys', () => {
  const TOTAL = 58_882;
  const waiting = (plan: 'single' | 'full'): Match =>
    toMatches({ matches: [{ vacancyId: 'v-1', job: { trade: 'Cook' }, person: { ref: 'ref-1', name: 'Deepa' }, meeting: { id: 'm-1', state: 'waiting_payment', plan, totalPaise: TOTAL, paid: false } }] })[0]!;
  const config = async () => ({ ...(await configWith(true)()), appInterviews: true, appPayments: true });
  const summary = async () => ({ type: 'placement_fee', state: 'pending', amountPaise: TOTAL, upiReference: 'R', confirmedAt: null, pay: null });
  const steps = { paymentSummary: summary } as unknown as StepsApi;
  const due: PaymentsView = { due: [{ id: 'd-1', kind: 'position_fee', amountPaise: TOTAL, label: 'PAY-1', payPageToken: 'tok' }], paid: [], refunds: [], payoutDetails: null };
  const signedIn = account({ profiles: [bizProfile] });

  it('under Hiring', async () => {
    const api = fakeApi({ config, matches: async () => [waiting('single')], startMeeting: async () => ({ meetingId: 'm-1', state: 'waiting_payment', amountPaise: TOTAL, payPageToken: 'tok' }) });
    await renderWithApp(<StepsApiProvider api={steps}><V2Provider><Matches side="business" profile={bizProfile} now={0} /></V2Provider></StepsApiProvider>, { api, account: signedIn });
    await fireEvent.press(await screen.findByTestId('match-ref-1-open'));
    expect(await screen.findByTestId('position-terms')).toHaveTextContent('One interview');
    expect(screen.getByText('One person, one interview')).toBeTruthy();
    expect(screen.getByText('No replacement')).toBeTruthy();
  });

  it('from "To pay" in My payments', async () => {
    searchParams.current = { for: 'business', pay: 'd-1' };
    const api = fakeApi({ config, matches: async () => [waiting('single')], payments: async () => due });
    await renderWithApp(<StepsApiProvider api={steps}><V2Provider><LiveP1Pay /></V2Provider></StepsApiProvider>, { api, account: signedIn, activeProfileId: bizProfile.id });
    expect(await screen.findByText('No replacement')).toBeTruthy();
    expect(screen.getByText('One person, one interview')).toBeTruthy();
    expect(screen.queryByTestId('p1-hiring')).toBeNull();
  });

  it('when the plan cannot be told, My payments sends the owner to Hiring instead', async () => {
    searchParams.current = { for: 'business', pay: 'd-1' };
    const api = fakeApi({ config, matches: async () => [], payments: async () => due });
    await renderWithApp(<StepsApiProvider api={steps}><V2Provider><LiveP1Pay /></V2Provider></StepsApiProvider>, { api, account: signedIn, activeProfileId: bizProfile.id });
    await waitFor(() => expect(screen.getByTestId('p1-hiring')).toBeTruthy());
  });
});
