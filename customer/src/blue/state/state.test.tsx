import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { CustomerAccount } from '@/api/types';
import { createMemoryStore } from '@/lib/storage';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { hrefOf } from '../nav';
import { isScreenName, SCREEN_TITLES, type ScreenName } from '../names';
import { isPublic } from '../registry';
import { ACCOUNT_SCREENS } from '../registry/account';
import { BUSINESS_SCREENS } from '../registry/business';
import { SEEKER_SCREENS } from '../registry/seeker';
import { START_SCREENS } from '../registry/start';
import { alertTarget } from './alerts';
import { forgetDrafts, useSignUpDraft } from './drafts';
import { afterSignIn, startOf } from './session';

const none: CustomerAccount = account({ profiles: [], phoneVerified: true });
const js = account({ profiles: [jsProfile], phoneVerified: true });
const both = account({ profiles: [jsProfile, bizProfile], phoneVerified: true });
const base = { status: 'signed_in' as const, chosen: true, account: null as CustomerAccount | null, accountError: null as unknown, active: null };

describe('where the app goes', () => {
  it('after the film', () => {
    expect(startOf({ ...base, status: 'loading' })).toEqual({ wait: true });
    expect(startOf({ ...base, status: 'signed_out', chosen: null })).toEqual({ wait: true });
    expect(startOf({ ...base, status: 'signed_out', chosen: false })).toEqual({ to: 'S02-Language' });
    expect(startOf({ ...base, status: 'signed_out' })).toEqual({ to: 'S04-Mobile' });
    expect(startOf(base)).toEqual({ wait: true });
    expect(startOf({ ...base, accountError: 'no internet' })).toEqual({ error: 'no internet' });
    expect(startOf({ ...base, account: none })).toEqual({ to: 'S08-WhoAreYou' });
    expect(startOf({ ...base, account: js })).toEqual({ to: 'J10-Home' });
    expect(startOf({ ...base, account: both, active: bizProfile })).toEqual({ to: 'B10-Home' });
    expect(startOf({ ...base, account: account({ profiles: [jsProfile], phoneVerified: false, pinSet: false }) })).toEqual({ to: 'S04-Mobile' });
  });

  it('after the right code', () => {
    expect(afterSignIn(none)).toBe('S08-WhoAreYou');
    expect(afterSignIn(js)).toBe('J10-Home');
    expect(afterSignIn(js, [{ kind: 'job_seeker' }])).toBe('S07-WelcomeBack');
    expect(afterSignIn(account({ profiles: [bizProfile] }), [{ kind: 'business' }])).toBe('S07b-WelcomeBusiness');
    expect(afterSignIn(both, [{ kind: 'business' }])).toBe('S07c-PickProfile');
  });
});

describe('screens and their addresses', () => {
  it('no screen is in two registry files, and every name is known', () => {
    const names = [START_SCREENS, SEEKER_SCREENS, BUSINESS_SCREENS, ACCOUNT_SCREENS].flatMap((r) => Object.keys(r));
    expect(new Set(names).size).toBe(names.length);
    expect(names.every(isScreenName)).toBe(true);
    expect(Object.keys(SCREEN_TITLES)).toHaveLength(189);
  });

  it('leaves empty values out of an address', () => {
    expect(hrefOf('J17-JobDetails', { job: 'a b', from: null, n: 0 })).toBe('/b/J17-JobDetails?job=a%20b&n=0');
  });

  it('only the start, legal pages and help before sign-in are open to everyone', () => {
    const open: ScreenName[] = ['Main', 'S02-Language', 'S04-Mobile', 'S05-Code', 'S05p-MakePin', 'L01-DataNotice', 'H03-Contact', 'H07-Terms', 'X01-NoInternet'];
    const shut: ScreenName[] = ['S07-WelcomeBack', 'S08-WhoAreYou', 'J01-AboutYou', 'J10-Home', 'B20-ChoosePlan', 'H11-DeleteAccount', 'X05-OnHold'];
    expect(open.filter((n) => !isPublic(n))).toEqual([]);
    expect(shut.filter(isPublic)).toEqual([]);
  });
});

describe('the page a message opens', () => {
  it('goes by the kind and the side, with known ids only', () => {
    expect(alertTarget('interview_booked', 'job_seeker', { interviewId: 'i-1', deepLink: '/evil', name: 'x' })).toEqual({ name: 'J44-BusinessWantsYou', params: { interviewId: 'i-1' } });
    expect(alertTarget('interest_from_job_seeker', 'business')).toEqual({ name: 'B17-Applicants' });
    expect(alertTarget('interview_result_due', 'business')).toEqual({ name: 'B26-Result' });
    expect(alertTarget('payout_paid', 'referral_partner')).toEqual({ name: 'R15-Earnings' });
    expect(alertTarget('chat_reply', null)).toEqual({ name: 'H04-Chat' });
    expect(alertTarget('something_new', 'business')).toEqual({ name: 'B10-Home' });
  });
});

describe('a sign-up draft', () => {
  afterEach(() => act(() => forgetDrafts()));

  it('is one for all pages, and is there again after the app was closed', async () => {
    const storage = createMemoryStore();
    const one = await renderHook(() => useSignUpDraft('job_seeker', storage));
    const two = await renderHook(() => useSignUpDraft('job_seeker', storage));
    await waitFor(() => expect(one.result.current.ready).toBe(true));
    await act(async () => one.result.current.patch({ name: 'Asha' }));
    expect(two.result.current.draft.name).toBe('Asha');
    await act(async () => {
      await new Promise((done) => setTimeout(done, 400));
    });
    await act(async () => forgetDrafts());
    await waitFor(() => expect(two.result.current.draft.name).toBe('Asha'));
    await act(async () => two.result.current.clear());
    expect(one.result.current.draft.name).toBe('');
    expect(await storage.getItem('laboura_draft_blue_job_seeker')).toBeNull();
  });
});
