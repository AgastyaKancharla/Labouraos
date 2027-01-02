import { act, waitFor } from '@testing-library/react-native';
import type { CustomerApi } from '@/api/customerApi';
import { mockCustomerApi } from '@/api/mock';
import { SCENARIOS, scenarioOf, withScenario, type ScenarioName } from '@/api/mockScenarios';
import type { CustomerAccount } from '@/api/types';
import { renderWithApp } from '@/test/render';
import { mockStepsApi } from '@/verify/mockSteps';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { devSignIn, type DevSide } from '../state/dev';
import { useAct } from './core';
import { useApplications } from './useApplications';
import { useAgreement, useBusiness } from './useBusiness';
import { useFlags } from './useFlags';
import { useMeetings, useMeetingPlans } from './useMeetings';
import { useOpenJobs, useJobsSummary } from './useOpenJobs';
import { useMoneyBack } from './usePayments';
import { usePeople } from './usePeople';
import { usePermissions } from './usePermissions';
import { useCall, useComplaints } from './useRequests';
import { useSeeker } from './useSeeker';
import { useSeekerPay } from './useSeekerPay';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** A hook in the whole app, over the pretend server of one scenario (or the plain one, where the new switches are off). */
async function play<R>(side: DevSide, name: ScenarioName | null, hook: (profileId: string) => R) {
  const plain = mockCustomerApi();
  const made = name ? withScenario(plain, name) : plain;
  const api = Object.fromEntries(Object.entries(made).map(([key, call]) => [key, jest.fn(call as (...args: unknown[]) => unknown)])) as unknown as jest.Mocked<CustomerApi>;
  let account: CustomerAccount | null = null;
  await devSignIn(made, side, async (result) => {
    account = result.account;
  });
  const now: { current: R } = { current: null as never };
  const profileId = account!.profiles[0]!.id;
  const Probe = () => {
    now.current = hook(profileId);
    return null;
  };
  await renderWithApp(
    <StepsApiProvider api={mockStepsApi(0, undefined, { withoutCode: true })}>
      <Probe />
    </StepsApiProvider>,
    { api, account: account! },
  );
  return { now, api, profileId };
}
const until = (check: () => void) => waitFor(check, { timeout: 8000 });
jest.setTimeout(30_000);

const useSeekerAll = (id: string) => {
  const seeker = useSeeker(id);
  return { seeker, apps: useApplications(id, { home: seeker.home.data }), pay: useSeekerPay(id) };
};

describe('actions', () => {
  it('a second tap while the first is on its way sends nothing', async () => {
    let finish: () => void = () => undefined;
    const work = jest.fn(() => new Promise<void>((done) => (finish = done)));
    const { now } = await play('js', null, () => useAct(work));
    let first: Promise<unknown>, second: unknown;
    await act(async () => {
      first = now.current.run();
      second = await now.current.run();
    });
    expect(second).toEqual({ ok: false, problem: null });
    expect(now.current.pending).toBe(true);
    await act(async () => {
      finish();
      await first;
    });
    expect(work).toHaveBeenCalledTimes(1);
    expect(now.current).toMatchObject({ pending: false, done: true });
  });
});

describe('the job seeker with the new server', () => {
  it('applies, is asked for what is missing, one page after another, and the kept one goes', async () => {
    const { now } = await play('js', 'new', useSeekerAll);
    await until(() => expect(now.current.pay.stage).toBe('permission'));
    expect(now.current.pay.toTick.map((t) => t.purpose)).toEqual(['profile', 'id_check']);
    // One tick is not enough, and nothing is saved.
    await act(async () => void (await now.current.pay.agree.run(['profile'])));
    expect(now.current.pay.stage).toBe('permission');
    await act(async () => void (await now.current.pay.agree.run(['profile', 'id_check'])));
    await until(() => expect(now.current.pay.page).toBe('J25-Selfie'));
    await act(async () => void (await now.current.pay.selfie.run({ uri: 'x', name: 'x.jpg', type: 'image/jpeg' })));
    await until(() => expect(now.current.pay.stage).toBe('pay'));
    await until(() => expect(now.current.pay.rules.data).toMatchObject({ days: 30, feePaise: 49900 }));
    await act(async () => void (await now.current.pay.askToPay.run()));
    await until(() => expect(now.current.pay.pay.data?.pay?.amountPaise).toBe(49900));
    await act(async () => void (await now.current.pay.pay.sendUtr.run('123456789012')));
    await until(() => expect(now.current.pay.stage).toBe('id_check'));
    await act(async () => void (await now.current.pay.scan.run('qr')));
    await until(() => expect(now.current.pay.stage).toBe('checking'));
  });

  it('keeps an application on the server until the fee is there', async () => {
    const { now, api } = await play('js', 'applied', useSeekerAll);
    await until(() => expect(now.current.apps.all.map((a) => a.state)).toEqual(expect.arrayContaining(['held', 'invited'])));
    expect(now.current.pay.waitingApplications).toBe(1);
    await until(() => expect(now.current.seeker.home.data).not.toBeNull());
    let sent: unknown;
    await act(async () => void (sent = await now.current.apps.applyTo.run('j2')));
    expect(sent).toMatchObject({ ok: true, value: { sent: false, to: 'J20-Pay499' } });
    await until(() => expect(now.current.apps.all.filter((a) => a.state === 'held')).toHaveLength(2));
    await act(async () => void (await now.current.apps.takeBack.run('j2')));
    await until(() => expect(now.current.apps.all.filter((a) => a.state === 'held')).toHaveLength(1));
    expect(api.takeBackApplication).toHaveBeenCalledWith(expect.any(String), 'j2');
  });

  it('picks a time, and the interview is fixed', async () => {
    const { now } = await play('js', 'paid', (id) => ({ ...useSeekerAll(id), meetings: useMeetings(id) }));
    await until(() => expect(now.current.apps.all[0]?.state).toBe('pick_time'));
    expect(now.current.apps.all[0]?.business).toBeNull();
    const m = now.current.meetings.matches[0]!.meeting!;
    await act(async () => void (await now.current.meetings.accept.run(m.id, m.timesOffered[0]!)));
    await until(() => expect(now.current.apps.all[0]).toMatchObject({ state: 'booked', business: 'Green Leaf Stores' }));
  });

  it('each scenario stands where its name says', async () => {
    for (const [name, check] of [
      ['interview', (x: ReturnType<typeof useSeekerAll>) => x.apps.all[0]?.state === 'booked'],
      ['job', (x: ReturnType<typeof useSeekerAll>) => x.seeker.job !== null && x.apps.all.filter((a) => a.state === 'selected').length === 1],
      ['moneyback', (x: ReturnType<typeof useSeekerAll>) => x.seeker.home.data?.refund?.status === 'due'],
    ] as const) {
      const { now } = await play('js', name, useSeekerAll);
      await until(() => expect([name, check(now.current)]).toEqual([name, true]));
    }
  });

  it('asks for the money back, writes a complaint, and calls through our team', async () => {
    const { now } = await play('js', 'moneyback', (id) => ({ money: useMoneyBack(id, null), complaints: useComplaints(id), call: useCall(id, 'm2') }));
    await until(() => expect(now.current.money).toMatchObject({ canAsk: true, data: { state: 'due', amountPaise: 49900 } }));
    await act(async () => void (await now.current.money.ask.run()));
    await until(() => expect(now.current.money.data?.state).toBe('asked'));
    await until(() => expect(now.current.complaints.data?.topics[0]?.urgent).toBe(true));
    let refused: unknown;
    await act(async () => void (refused = await now.current.complaints.send.run('job', 'Call me on 9876543210 please')));
    expect(refused).toMatchObject({ ok: false });
    await act(async () => void (await now.current.complaints.send.run('job', 'The job was not as it was written.')));
    await until(() => expect(now.current.complaints.data?.complaints).toHaveLength(2));
    // Over: no call button.
    expect(now.current.call.available).toBe(false);
  });

  it('searches on the server and counts only what there is', async () => {
    const { now, api } = await play('js', 'applied', (id) => ({ jobs: useOpenJobs(id, { work: ['Cook'] }), counts: useJobsSummary({ latitude: 12.927891, longitude: 77.583219 }) }));
    await until(() => expect(now.current.jobs.jobs.map((j) => [j.id, j.mine])).toEqual([['j5', false]]));
    await until(() => expect(now.current.counts.near(5)).toBe(6));
    expect(now.current.counts.near(3, ['Delivery'])).toBe(1);
    expect(now.current.counts.near(1)).toBeNull();
    expect(api.jobsSummary).toHaveBeenCalledWith({ latitude: 12.928, longitude: 77.583 });
  });

  it('gives and takes back one permission without a PIN', async () => {
    const { now } = await play('js', 'applied', (id) => usePermissions(id, 'job_seeker'));
    await until(() => expect(now.current.ask('first_call').map((p) => p.id)).toEqual(['calls']));
    expect(now.current.needsProof).toBe(false);
    await act(async () => void (await now.current.set.run('calls', false)));
    await until(() => expect(now.current.ask('first_call')).toEqual([]));
    expect(now.current.data?.find((p) => p.id === 'calls')?.given).toBe(false);
  });
});

describe('an older server', () => {
  it('hides what is switched off and keeps the one job on the phone', async () => {
    const { now } = await play('js', null, (id) => ({ ...useSeekerAll(id), flags: useFlags(), call: useCall(id, 'm1'), complaints: useComplaints(id), permissions: usePermissions(id, 'job_seeker') }));
    await until(() => expect(now.current.pay.stage).toBe('selfie'));
    expect(now.current.pay.feePaise).toBe(49900);
    expect(now.current).toMatchObject({ call: { available: false }, complaints: { available: false }, pay: { waitingApplications: null, payOn: false } });
    await until(() => expect(now.current.permissions.available).toBe(false));
    await until(() => expect(now.current.seeker.home.data).not.toBeNull());
    await act(async () => void (await now.current.apps.applyTo.run('any-job')));
    await until(() => expect(now.current.apps.held?.jobId).toBe('any-job'));
  });
});

describe('the business', () => {
  it('goes from an empty start to its staff', async () => {
    for (const [name, next] of [['new', 'add'], ['vacancies', null], ['applicants', null], ['interview', 'result'], ['staff', null]] as const) {
      const { now } = await play('biz', name, useBusiness);
      await until(() => expect(now.current.next).not.toBeNull());
      if (next) await until(() => expect([name, now.current.next?.key]).toEqual([name, next]));
      if (name === 'applicants') await until(() => expect(now.current.next?.to).toEqual({ name: 'B17-Applicants', params: { vacancy: 'v1' } }));
    }
  });

  it('sees who applied, and the fee only as the server says it', async () => {
    const { now } = await play('biz', 'applicants', (id) => ({ people: usePeople(id, 'v1'), plans: useMeetingPlans(id, 'v1', 'p1'), agreement: useAgreement(id) }));
    await until(() => expect(now.current.people.applied.map((p) => p.firstName)).toEqual(['Ramesh', 'Lakshmi', 'Imran']));
    await until(() => expect(now.current.plans.data?.plans.map((p) => [p.plan, p.totalPaise, p.gstPaise])).toEqual([['full', 270_000, 0], ['single', 49_900, 0]]));
    expect(now.current.plans.first).toBe('shop_photo');
  });
});

describe('the choice of a scenario', () => {
  it('comes from the address or the environment, and only by a known name', () => {
    expect(scenarioOf('?as=js&scenario=paid', undefined)).toBe('paid');
    expect(scenarioOf('', 'staff')).toBe('staff');
    expect(scenarioOf('?scenario=toString', undefined)).toBeNull();
    expect(Object.keys(SCENARIOS)).toHaveLength(9);
  });
});
