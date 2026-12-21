import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { kiran, renderWithApp } from '@/test/render';
import { FirstHireCard } from './FirstHire';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** A business's first hire on Laboura Field's business page (owner, 1 Dec 2026). */
const status = (over: Record<string, unknown> = {}) => ({
  required: true, agreementSigned: true, plan: 'starter', planLocked: false, firstHireFeePaise: 49900, laterHireFeePercent: 15, gstPercent: 0,
  paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 15, turnDowns: 2, after: null }, firstPlacement: null, ...over,
});

function api(first: Record<string, unknown>, health: Record<string, unknown> = { status: 'ok' }) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const route = (url: string, init: RequestInit) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (u.pathname === '/businesses/bz-1/first-hire') return { status: 200, body: first };
    if (u.pathname === '/businesses/bz-1/first-hire/plan') return { status: 201, body: status({ plan: 'guarantee' }) };
    if (u.pathname === '/health') return { status: 200, body: health };
    if (u.pathname === '/businesses/bz-1/first-hire/payment-request') return { status: 201, body: { sentBy: 'whatsapp', amountPaise: 49900, qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' } };
    if (u.pathname === '/placements/PL-00042/guarantee-upgrade') return { status: 201, body: status() };
    return undefined;
  };
  return { calls, route };
}

describe('First hire card (Laboura Field)', () => {
  it('the agent picks 15% for the owner, sends the ₹499 link and the QR shows', async () => {
    const { calls, route } = api(status());
    await renderWithApp(<FirstHireCard businessId="bz-1" canAct />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-first-hire'));
    expect(screen.getByTestId('fa08-first-hire-unpaid')).toHaveTextContent(/no candidate is shown/);
    await fireEvent.press(screen.getByTestId('fa08-first-hire-guarantee'));
    await waitFor(() => expect(calls.find((c) => c.path === '/businesses/bz-1/first-hire/plan')?.body).toEqual({ plan: 'guarantee' }));
    await fireEvent.press(screen.getByTestId('fa08-first-hire-send-whatsapp'));
    await waitFor(() => expect(calls.find((c) => c.path === '/businesses/bz-1/first-hire/payment-request')?.body).toEqual({ channel: 'whatsapp' }));
    await waitFor(() => screen.getByTestId('fa08-first-hire-qr'));
  });

  it('a ₹499 first hire still in the job can add the guarantee; nothing to send once paid', async () => {
    const { calls, route } = api(status({
      paid: true, paidAt: '2026-12-01T06:00:00Z', planLocked: true,
      firstPlacement: { code: 'PL-00042', status: 'active', plan: 'starter', upgradedAt: null, canUpgrade: true, cannotUpgradeReason: null, upgradeDuePaise: 250100, upgradePayment: null },
    }));
    await renderWithApp(<FirstHireCard businessId="bz-1" canAct />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-first-hire-upgrade-whatsapp'));
    expect(screen.queryByTestId('fa08-first-hire-send-whatsapp')).toBeNull();
    expect(screen.queryByTestId('fa08-first-hire-starter')).toBeNull();
    expect(screen.getByTestId('fa08-first-hire')).toHaveTextContent(/Add the guarantee · ₹2,501/);
    await fireEvent.press(screen.getByTestId('fa08-first-hire-upgrade-whatsapp'));
    await waitFor(() => expect(calls.some((c) => c.path === '/placements/PL-00042/guarantee-upgrade')).toBe(true));
  });

  it('18 Dec 2026: with no plan picked, both plans are explained, ₹499 can be picked on purpose and no QR shows until then', async () => {
    const { calls, route } = api(status({ planChosen: false, payment: { code: 'PAY-1', status: 'pending', amountPaise: 49900, qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' } }));
    await renderWithApp(<FirstHireCard businessId="bz-1" canAct />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-first-hire'));
    expect(screen.getByTestId('fa08-first-hire-plan')).toHaveTextContent(/Plan not chosen yet/);
    expect(screen.getByTestId('fa08-first-hire-starter-what')).toHaveTextContent(/No replacement, no guarantee/);
    expect(screen.getByTestId('fa08-first-hire-guarantee-what')).toHaveTextContent(/up to 2 free replacements/);
    expect(screen.queryByTestId('fa08-first-hire-qr')).toBeNull();
    expect(screen.getByTestId('fa08-first-hire-pick-first')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fa08-first-hire-starter'));
    await waitFor(() => expect(calls.find((c) => c.path === '/businesses/bz-1/first-hire/plan')?.body).toEqual({ plan: 'starter' }));
  });

  it('a business on the earlier agreement shows nothing', async () => {
    const { route } = api(status({ required: false }));
    await renderWithApp(<FirstHireCard businessId="bz-1" canAct />, { signedInAs: kiran, route });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('fa08-first-hire')).toBeNull();
  });

  it('20 Dec 2026: three plan buttons; picking "15% at selection (nothing now)" sends it', async () => {
    const { calls, route } = api(status());
    await renderWithApp(<FirstHireCard businessId="bz-1" canAct />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-first-hire'));
    expect(screen.getByTestId('fa08-first-hire-full')).toBeTruthy();
    expect(screen.getByTestId('fa08-first-hire-full-what')).toHaveTextContent(/nothing is paid now/);
    await fireEvent.press(screen.getByTestId('fa08-first-hire-full'));
    await waitFor(() => expect(calls.find((c) => c.path === '/businesses/bz-1/first-hire/plan')?.body).toEqual({ plan: 'full_at_selection' }));
  });

  it('on the third plan nothing is asked now: no send buttons, no QR, "Pays at selection"', async () => {
    const { route } = api(status({ plan: 'full_at_selection', upfrontDue: false, planChosen: true, payment: { code: 'PAY-1', status: 'pending', amountPaise: 49900, qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' } }));
    await renderWithApp(<FirstHireCard businessId="bz-1" canAct />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-first-hire'));
    expect(screen.getByTestId('fa08-first-hire-plan')).toHaveTextContent(/15% at selection \(nothing now\)/);
    expect(screen.getByTestId('fa08-first-hire')).toHaveTextContent(/Pays at selection/);
    expect(screen.getByTestId('fa08-first-hire-unpaid')).toHaveTextContent(/Nothing to pay now · 15% of the selected person/);
    expect(screen.queryByTestId('fa08-first-hire-send-whatsapp')).toBeNull();
    expect(screen.queryByTestId('fa08-first-hire-qr')).toBeNull();
    expect(screen.queryByTestId('fa08-first-hire-on-link')).toBeNull();
  });

  it('21 Dec 2026: with the server switch off (/health feePlanAtSelection:false) the third button is hidden', async () => {
    const { route } = api(status(), { status: 'ok', feePlanAtSelection: false });
    await renderWithApp(<FirstHireCard businessId="bz-1" canAct />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-first-hire'));
    await waitFor(() => expect(screen.queryByTestId('fa08-first-hire-full')).toBeNull());
    expect(screen.getByTestId('fa08-first-hire-guarantee')).toBeTruthy();
  });
});
