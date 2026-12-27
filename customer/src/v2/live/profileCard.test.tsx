import { fireEvent, screen } from '@testing-library/react-native';
import { toJobSeekerHome } from '@/api/live';
import type { SeekerMoney } from '@/api/types';
import { router } from '@/test/expo-router-mock';
import { account, jsHome, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import { ProfileCard, moneyRow, profileTiles } from './profileCard';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const base = jsHome();
const allDone = { ...base.steps, consent: 'done' as const, selfie: 'done' as const, idCheck: 'done' as const };
const money = (over: Partial<SeekerMoney> = {}): SeekerMoney => ({ state: 'first', feePaise: 49_900, paidPaise: 9_900, leftPaise: 40_000, paidAt: null, balanceRequest: null, ...over });
const due = [{ id: 'pay-1', kind: 'job_seeker_fee', amountPaise: 40_000, label: '', payPageToken: null }];

const draw = (home = jsHome(), api = fakeApi({ payments: async () => ({ due: [], paid: [], refunds: [], payoutDetails: null }) })) =>
  renderWithApp(
    <V2Provider>
      <ProfileCard profileId="p-9" home={home} detailsMissing={false} checking={false} />
    </V2Provider>,
    { api, account: account({ profiles: [jsProfile] }) },
  );

describe('the profile card of the job seeker home', () => {
  beforeEach(() => jest.clearAllMocks());

  it('says what is done and what is left', () => {
    const states = (tiles: ReturnType<typeof profileTiles>) => tiles.map((t) => t.state);
    const none = { ...base.steps, consent: 'not_started' as const, selfie: 'not_started' as const, idCheck: 'not_started' as const };
    expect(states(profileTiles(jsHome({ steps: none }), true, false))).toEqual(['add', 'todo', 'todo', 'todo']);
    expect(states(profileTiles(jsHome({ steps: { ...none, consent: 'done' } }), false, true))).toEqual(['done', 'done', 'todo', 'checking']);
  });

  it('shows money only once received, and "left" and the request only as the server sends them', () => {
    expect(moneyRow(jsHome(), due)).toBeNull();
    expect(moneyRow(jsHome({ money: money({ state: 'unpaid', paidPaise: 0, leftPaise: 0 }) }), due)).toBeNull();
    expect(moneyRow(jsHome({ money: money() }), due)).toEqual({ paidPaise: 9_900, leftPaise: 40_000, pay: null });
    expect(moneyRow(jsHome({ money: money({ state: 'full', paidPaise: 49_900, leftPaise: 0 }) }), [])).toEqual({ paidPaise: 49_900, leftPaise: null, pay: null });
    const old = jsHome({ payment: { status: 'paid', amountPaise: 9_900 } });
    expect(moneyRow(old, [])).toEqual({ paidPaise: 9_900, leftPaise: null, pay: null });
    expect(moneyRow(old, due)).toEqual({ paidPaise: 9_900, leftPaise: null, pay: { paymentId: 'pay-1', amountPaise: 40_000 } });
  });

  it('a tile that is left opens its page; a request for the rest opens that payment', async () => {
    await draw(jsHome({ money: money({ balanceRequest: { paymentId: 'pay-1', amountPaise: 40_000 } }), steps: { ...base.steps, consent: 'not_started' } }));
    expect(screen.getByTestId('j2-money')).toHaveTextContent(/Paid ₹99.*₹400 left.*You pay the rest when you get the job\./);
    await fireEvent.press(screen.getByTestId('j2-profile-permission'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify');
    await fireEvent.press(screen.getByTestId('j2-money-pay'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/P1Pay?pay=pay-1');
  });

  it('is not drawn when all is done and the fee is paid in full', async () => {
    await draw(jsHome({ steps: allDone, money: money({ state: 'full', paidPaise: 49_900, leftPaise: 0 }) }));
    expect(screen.queryByTestId('j2-profile')).toBeNull();
  });

  it('reads the server\'s money strictly; none from an older server', () => {
    expect(toJobSeekerHome({ money: money() }).money).toEqual(money());
    expect(toJobSeekerHome({}).money).toBeNull();
    expect(toJobSeekerHome({ money: money({ leftPaise: -1 }) }).money).toBeNull();
    expect(toJobSeekerHome({ money: { ...money(), state: 'part' } }).money).toBeNull();
  });
});
