import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { FirstHireCard } from './FirstHireCard';
import { businessLinks, off } from './PayLinks/testData';

/** A business's first hire (owner, 1 Dec 2026): ₹499 by default, or 15% with the guarantee. */
const status = (over: Record<string, unknown> = {}) => ({
  required: true, agreementSigned: true, agreementVersion: '1.3', plan: 'starter', planLocked: false,
  firstHireFeePaise: 49900, laterHireFeePercent: 15, gstPercent: 0, paid: false, paidAt: null, paidOutside: false,
  payment: null, refund: { days: 15, turnDowns: 2, after: null }, firstPlacement: null, ...over,
});

describe('First hire card', () => {
  it('agent: choose 15%, send the ₹499 link and see its QR', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /businesses/bz-1/first-hire': status(),
      'POST /businesses/bz-1/first-hire/plan': status({ plan: 'guarantee' }),
      'POST /businesses/bz-1/first-hire/payment-request': { sentBy: 'whatsapp', qrSvg: '<svg data-x="qr"></svg>' },
      'GET /businesses/bz-1/pay-links': businessLinks({ agreement: off, atSelection: [], guaranteeUpgrade: null }),
    });
    signInAs('call_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    expect(await screen.findByTestId('first-hire-card')).toHaveTextContent('no candidate is shown');
    await user.click(screen.getByRole('button', { name: '15% — ₹499 now, rest at selection' }));
    await waitFor(() => expect(api.calls('POST /businesses/bz-1/first-hire/plan')[0]!.body).toEqual({ plan: 'guarantee' }));
    const row = await screen.findByTestId('pay-link-firstHire');
    expect(row).toHaveTextContent('Send ₹499 first-hire payment');
    expect(within(row).getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Send on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /businesses/bz-1/first-hire/payment-request')[0]!.body).toEqual({ channel: 'whatsapp' }));
    expect(await screen.findByTestId('first-hire-qr')).toBeInTheDocument();
  });

  it('one link (16 Dec 2026): while the owner is on his one link there is no separate ₹499 send button', async () => {
    mockApi({
      'GET /businesses/bz-1/first-hire': status(),
      'GET /businesses/bz-1/journey': {
        businessId: 'bz-1', active: true, done: false, current: 'pay', index: 3, total: 3, ownerIsOn: 'Owner is on: Pay ₹499', stepLabel: 'Pay ₹499',
        canResend: true, linkState: 'live', linkSentAt: '2026-12-16T05:00:00Z', coveredVacancyIds: [], hidesFirstHireLink: true, steps: ['sign', 'vacancies', 'pay'],
      },
    });
    signInAs('call_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    await screen.findByTestId('first-hire-card');
    expect(await screen.findByTestId('first-hire-on-link')).toHaveTextContent(/one link/);
    expect(screen.queryByTestId('pay-link-firstHire')).toBeNull();
  });

  it('agent: a ₹499 first hire still in the job can add the guarantee (15% less the ₹499)', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /businesses/bz-1/first-hire': status({
        paid: true, paidAt: '2026-12-01T06:00:00Z', planLocked: true,
        firstPlacement: { code: 'PL-00042', status: 'active', plan: 'starter', upgradedAt: null, canUpgrade: true, cannotUpgradeReason: null, upgradeDuePaise: 250100, upgradePayment: null },
      }),
      'POST /placements/pl-42/guarantee-upgrade': status(),
      'GET /businesses/bz-1/pay-links': businessLinks({ agreement: off, firstHire: off, atSelection: [], guaranteeUpgrade: { show: true, canSend: true, reason: null, amountPaise: 250100, toNumbers: [{ key: 'main', label: 'Main number', last4: '1234' }], placementId: 'pl-42', code: 'PL-00042' } }),
    });
    signInAs('field_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    const row = await screen.findByTestId('pay-link-guaranteeUpgrade');
    expect(row).toHaveTextContent('Send add-guarantee payment (₹2,501)');
    await user.click(within(row).getByRole('button', { name: 'Send on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /placements/pl-42/guarantee-upgrade')).toHaveLength(1));
    expect(screen.queryByTestId('pay-link-firstHire')).toBeNull();
  });

  it('CEO records a ₹499 paid outside for a business on the earlier agreement; agents see nothing there', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /businesses/bz-2/first-hire': status({ required: false, agreementVersion: '1.2' }),
      'POST /businesses/bz-2/first-hire/paid-outside': status({ paid: true, paidOutside: true }),
    });
    signInAs('ceo');
    renderScreen(<FirstHireCard businessId="bz-2" viewer="ceo" />, { portal: 'ceo', path: '/ceo/businesses/bz-2' });
    expect(await screen.findByTestId('first-hire-card')).toHaveTextContent('Earlier agreement (1.2)');
    // CEO check 5 Dec 2026: never "Not paid yet" for a business that is not asked for the ₹499.
    expect(screen.getByText('Not asked · earlier agreement')).toBeInTheDocument();
    expect(screen.queryByText('Not paid yet')).toBeNull();
    expect(screen.queryByTestId('pay-link-firstHire')).toBeNull();
    await user.type(screen.getByLabelText('How the ₹499 was paid'), 'Cash to Sanket, 26 Nov');
    // Owner, 4 Dec 2026: it is recorded as a payment, so how it was paid is asked first.
    expect(screen.getByRole('button', { name: 'Record ₹499 paid outside' })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Paid by'), 'cash');
    await user.click(screen.getByRole('button', { name: 'Record ₹499 paid outside' }));
    await waitFor(() => expect(api.calls('POST /businesses/bz-2/first-hire/paid-outside')[0]!.body).toEqual({ note: 'Cash to Sanket, 26 Nov', method: 'cash' }));
  });

  it('a Manager sees the plan without rupee amounts and with no buttons', async () => {
    mockApi({ 'GET /businesses/bz-1/first-hire': status({ firstHireFeePaise: undefined }) });
    signInAs('manager');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="view" showMoney={false} />, { portal: 'manager', path: '/manager/businesses/bz-1' });
    const card = await screen.findByTestId('first-hire-card');
    expect(card).toHaveTextContent('Starter · no replacement');
    expect(card).not.toHaveTextContent('₹');
    for (const name of [/Send/, /no replacement/, /with guarantee/, /Record/]) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('a Manager sees no fee percentage either (4 Dec: no pricing for a Manager; the server leaves them out)', async () => {
    mockApi({ 'GET /businesses/bz-1/first-hire': status({ firstHireFeePaise: undefined, laterHireFeePercent: undefined, gstPercent: undefined, plan: 'guarantee' }) });
    signInAs('manager');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="view" showMoney={false} />, { portal: 'manager', path: '/manager/businesses/bz-1' });
    const card = await screen.findByTestId('first-hire-card');
    expect(card).toHaveTextContent('With the guarantee');
    expect(card).toHaveTextContent('The usual fee, with the guarantee');
    expect(card).not.toHaveTextContent('%');
    expect(card).not.toHaveTextContent('₹');
  });
});

describe('First hire card · business on the earlier agreement', () => {
  it('a person hired before the ₹499 plan shows the usual guarantee, not "no replacement"', async () => {
    mockApi({
      'GET /businesses/bz-3/first-hire': status({
        required: false, agreementVersion: '1.2', planLocked: true,
        firstPlacement: { code: 'PL-00001', status: 'active', plan: null, upgradedAt: null, canUpgrade: false, cannotUpgradeReason: null, upgradeDuePaise: null, upgradePayment: null },
      }),
    });
    signInAs('ceo');
    renderScreen(<FirstHireCard businessId="bz-3" viewer="ceo" />, { portal: 'ceo', path: '/ceo/businesses/bz-3' });
    const card = await screen.findByTestId('first-hire-card');
    expect(card).toHaveTextContent('Earlier agreement: the usual fee with the guarantee');
    expect(card).toHaveTextContent('PL-00001 · usual fee, with the guarantee');
    expect(card).not.toHaveTextContent('no replacement');
    expect(card).not.toHaveTextContent('fixed (first person selected)');
  });
});

/** Owner, 20 Dec 2026: the third plan, "15% at selection (nothing now)". */
describe('First hire card · 15% at selection (nothing now)', () => {
  it('agent: three plan buttons with exactly these words; picking the third sends it', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /businesses/bz-1/first-hire': status(),
      'POST /businesses/bz-1/first-hire/plan': status({ plan: 'full_at_selection', upfrontDue: false }),
    });
    signInAs('call_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    await screen.findByTestId('first-hire-card');
    expect(screen.getByRole('button', { name: '₹499 first hire (no guarantee)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '15% — ₹499 now, rest at selection' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '15% at selection (nothing now)' }));
    await waitFor(() => expect(api.calls('POST /businesses/bz-1/first-hire/plan')[0]!.body).toEqual({ plan: 'full_at_selection' }));
  });

  it('plan 3 wording: nothing to pay now, "Pays at selection", and no send button or QR', async () => {
    mockApi({
      'GET /businesses/bz-1/first-hire': status({ plan: 'full_at_selection', upfrontDue: false, payment: { code: 'PAY-1', status: 'pending', qrSvg: '<svg></svg>' } }),
    });
    signInAs('call_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    const card = await screen.findByTestId('first-hire-card');
    expect(card).toHaveTextContent('15% at selection · with the guarantee');
    expect(card).toHaveTextContent("Nothing to pay now · 15% of the selected person's first-month salary (+GST when on) is asked automatically at selection");
    expect(screen.getByText('Pays at selection')).toBeInTheDocument();
    expect(card).not.toHaveTextContent('no candidate is shown');
    expect(screen.queryByRole('button', { name: /Send/ })).toBeNull();
    expect(screen.queryByTestId('first-hire-qr')).toBeNull();
  });

  it('the plan buttons show before the agreement is signed, so the agent picks the plan before sending the link', async () => {
    mockApi({ 'GET /businesses/bz-1/first-hire': status({ required: false, agreementSigned: false, agreementVersion: null }) });
    signInAs('call_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    const card = await screen.findByTestId('first-hire-card');
    expect(card).toHaveTextContent('The owner signs the agreement first, then pays');
    expect(card).not.toHaveTextContent('Earlier agreement');
    expect(screen.getByRole('button', { name: '15% at selection (nothing now)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send/ })).toBeNull();
  });

  it('an earlier-agreement business that was signed before 1.3 still hides the card from agents', async () => {
    mockApi({ 'GET /businesses/bz-1/first-hire': status({ required: false, agreementSigned: true, agreementVersion: '1.2' }) });
    signInAs('call_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    await waitFor(() => expect(screen.queryByTestId('first-hire-card')).toBeNull());
  });

  it('a Manager sees the three plans worded without rupees', async () => {
    mockApi({ 'GET /businesses/bz-1/first-hire': status({ firstHireFeePaise: undefined, laterHireFeePercent: undefined, gstPercent: undefined }) });
    signInAs('manager');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="ceo" showMoney={false} />, { portal: 'ceo', path: '/ceo/businesses/bz-1' });
    await screen.findByTestId('first-hire-card');
    expect(screen.getByRole('button', { name: 'Starter first hire (no guarantee)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usual fee — part now, rest at selection' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usual fee at selection (nothing now)' })).toBeInTheDocument();
    expect(screen.getByTestId('first-hire-card')).not.toHaveTextContent('₹');
  });

  it('the server switch off (GET /health feePlanAtSelection:false) hides the third button; the others stay', async () => {
    mockApi({ 'GET /businesses/bz-1/first-hire': status(), 'GET /health': { status: 'ok', feePlanAtSelection: false } });
    signInAs('call_agent');
    renderScreen(<FirstHireCard businessId="bz-1" viewer="agent" />, { portal: 'call-agent', path: '/call-agent/people/bz-1' });
    await screen.findByTestId('first-hire-card');
    await waitFor(() => expect(screen.queryByRole('button', { name: '15% at selection (nothing now)' })).toBeNull());
    expect(screen.getByRole('button', { name: '15% — ₹499 now, rest at selection' })).toBeInTheDocument();
  });
});
