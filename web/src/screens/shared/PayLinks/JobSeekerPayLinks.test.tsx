import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetSentLinks } from '../../../components/SendLinkButtons';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { JobSeekerPayLinks } from './JobSeekerPayLinks';
import { BusinessPayLinks } from './BusinessPayLinks';
import { jobSeekerLinks, businessLinks, off } from './testData';

beforeEach(() => forgetSentLinks());

const seeker = (links: unknown, role: 'call_agent' | 'manager' = 'call_agent', extra: Record<string, unknown> = {}) => {
  const api = mockApi({
    'GET /job-seekers/js1/pay-links': links,
    'POST /consent/links': { sentBy: 'whatsapp' },
    'POST /two-part-fee/balance-link': { success: true, sentBy: 'whatsapp' },
    ...extra,
  });
  signInAs(role);
  renderScreen(<JobSeekerPayLinks jobSeekerId="js1" />, { portal: 'call-agent', path: '/call-agent' });
  return api;
};
const press = async (testId: string) => userEvent.setup().click(within(await screen.findByTestId(testId)).getByRole('button', { name: 'Send on WhatsApp' }));

describe('a job seeker’s link buttons (owner, 28 Dec 2026)', () => {
  it('unpaid: consent, ₹99 first and ₹499 full, each with Send, Copy and where it goes', async () => {
    seeker(jobSeekerLinks());
    expect(await screen.findByText('Send consent link (free)')).toBeInTheDocument();
    expect(screen.getByText('Send ₹99 first payment')).toBeInTheDocument();
    expect(screen.getByText('Send ₹499 full payment')).toBeInTheDocument();
    expect(screen.queryByText(/balance/i)).not.toBeInTheDocument();
    expect(screen.getAllByTestId('pay-link-to')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Copy link' })).toHaveLength(3);
  });

  it.each([
    ['consent', 'registration'],
    ['first', 'first_payment'],
    ['full', 'full_payment'],
  ])('the %s button asks for exactly the %s link, to the main number', async (row, kind) => {
    const api = seeker(jobSeekerLinks());
    await press(`pay-link-${row}`);
    await waitFor(() => expect(api.calls('POST /consent/links')).toHaveLength(1));
    expect(api.calls('POST /consent/links')[0]!.body).toEqual({ jobSeekerId: 'js1', channel: 'whatsapp', kind, to: 'main' });
  });

  it('goes to the picked saved number', async () => {
    const api = seeker(jobSeekerLinks({}, [{ key: 'main', label: 'Main number', last4: '1234' }, { key: 'x1', label: 'Ravi', last4: '9876' }]));
    const row = await screen.findByTestId('pay-link-full');
    await userEvent.setup().selectOptions(within(row).getByRole('combobox'), 'x1');
    await press('pay-link-full');
    await waitFor(() => expect(api.calls('POST /consent/links')[0]!.body).toMatchObject({ kind: 'full_payment', to: 'x1' }));
  });

  it('after ₹99: only the ₹400 balance', async () => {
    const api = seeker(jobSeekerLinks({ consent: off, first: off, full: off, balance: { show: true, canSend: true, reason: null, amountPaise: 40000, toNumbers: [{ key: 'main', label: 'Main number', last4: '1234' }] } }));
    expect(await screen.findByText('Send ₹400 balance')).toBeInTheDocument();
    expect(screen.queryByText('Send ₹99 first payment')).not.toBeInTheDocument();
    await press('pay-link-balance');
    await waitFor(() => expect(api.calls('POST /two-part-fee/balance-link')[0]!.body).toEqual({ jobSeekerId: 'js1', channel: 'whatsapp', to: 'main' }));
  });

  it('after ₹499: nothing to send', async () => {
    seeker(jobSeekerLinks({ consent: off, first: off, full: off }));
    expect(await screen.findByText('Paid. No link to send.')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-links')).not.toBeInTheDocument();
  });

  it('a link that cannot go says why and its button is off', async () => {
    seeker(jobSeekerLinks({ consent: off, first: { show: true, canSend: false, reason: 'do_not_call', toNumbers: [] }, full: off }));
    const row = await screen.findByTestId('pay-link-first');
    expect(within(row).getByText('Marked "do not call": nothing is sent.')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Send on WhatsApp' })).toBeDisabled();
  });

  it('nothing went: says so, never "sent"', async () => {
    seeker(jobSeekerLinks(), 'call_agent', { 'POST /consent/links': { sentBy: null, notSentReason: 'window_closed' } });
    await press('pay-link-first');
    const result = await screen.findByTestId('send-result');
    expect(result).toHaveTextContent(/not sent/i);
  });

  it('a Manager sees no rupee figure on the buttons', async () => {
    seeker(jobSeekerLinks(), 'manager');
    expect(await screen.findByText('Send first payment link')).toBeInTheDocument();
    expect(screen.getByText('Send full fee link')).toBeInTheDocument();
    expect(screen.getByTestId('pay-links')).not.toHaveTextContent('₹');
  });
});

describe('a business’s link buttons', () => {
  const business = (links: unknown) => {
    const api = mockApi({
      'GET /businesses/b1/pay-links': links,
      'POST /businesses/b1/journey/resend': { sentBy: 'whatsapp' },
      'POST /businesses/b1/first-hire/payment-request': { sentBy: 'whatsapp' },
      'POST /businesses/b1/send-to-other-number': { sentBy: 'whatsapp' },
      'POST /placements/p1/resend-payment': { sentBy: 'whatsapp' },
      'POST /placements/p2/guarantee-upgrade': { sentBy: 'whatsapp' },
    });
    signInAs('call_agent');
    renderScreen(<BusinessPayLinks businessId="b1" />, { portal: 'call-agent', path: '/call-agent' });
    return api;
  };

  it('one button per link, each asking its own route, each with a Copy', async () => {
    const api = business(businessLinks());
    expect(await screen.findByText('Send agreement link')).toBeInTheDocument();
    expect(screen.getByText('Send ₹499 first-hire payment')).toBeInTheDocument();
    expect(screen.getByText('Send placement fee balance (₹4,000) for PL-1')).toBeInTheDocument();
    expect(screen.getByText('Send add-guarantee payment (₹2,000)')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Copy link' })).toHaveLength(4);
    for (const id of ['agreement', 'firstHire', 'atSelection-PL-1', 'guaranteeUpgrade']) await press(`pay-link-${id}`);
    await waitFor(() => expect(api.calls('POST /placements/p2/guarantee-upgrade')).toHaveLength(1));
    expect(api.calls('POST /businesses/b1/journey/resend')).toHaveLength(1);
    expect(api.calls('POST /businesses/b1/first-hire/payment-request')).toHaveLength(1);
    expect(api.calls('POST /placements/p1/resend-payment')).toHaveLength(1);
  });

  it('a saved extra number gets it through "send to another number"', async () => {
    const api = business(businessLinks());
    const row = await screen.findByTestId('pay-link-firstHire');
    await userEvent.setup().selectOptions(within(row).getByRole('combobox'), 'x1');
    await press('pay-link-firstHire');
    await waitFor(() => expect(api.calls('POST /businesses/b1/send-to-other-number')[0]!.body).toEqual({ purpose: 'payment', extraNumberId: 'x1', channel: 'whatsapp' }));
    expect(api.calls('POST /businesses/b1/first-hire/payment-request')).toHaveLength(0);
  });
});

// Owner, 28 Dec 2026: every send keeps a Copy, for when WhatsApp stops a send. Copy sends nothing.
describe('Copy beside every Send', () => {
  const copied = { link: 'https://x/l', text: 'Laboura link https://x/l' };

  it.each([
    ['consent', 'POST /consent/links/copy', { jobSeekerId: 'js1', kind: 'registration' }],
    ['first', 'POST /consent/links/copy', { jobSeekerId: 'js1', kind: 'first_payment' }],
    ['full', 'POST /consent/links/copy', { jobSeekerId: 'js1', kind: 'payment' }],
    ['balance', 'POST /two-part-fee/balance-link/copy', { jobSeekerId: 'js1' }],
  ])('%s: makes that link for this person only and sends nothing', async (row, route, body) => {
    const api = seeker(jobSeekerLinks({ balance: { show: true, canSend: true, reason: null, amountPaise: 40000, toNumbers: [] } }), 'call_agent', { [route]: copied });
    await userEvent.setup().click(await screen.findByTestId(`copy-pay-link-${row}`));
    await waitFor(() => expect(api.calls(route)[0]?.body).toEqual(body));
    expect(api.calls('POST /consent/links')).toHaveLength(0);
    expect(api.calls('POST /two-part-fee/balance-link')).toHaveLength(0);
  });

  it.each([
    ['agreement', 'POST /businesses/b1/journey/copy'],
    ['firstHire', 'POST /businesses/b1/first-hire/payment-request/copy'],
    ['atSelection-PL-1', 'POST /placements/p1/resend-payment/copy'],
    ['guaranteeUpgrade', 'POST /placements/p2/guarantee-upgrade/copy'],
  ])('business %s: asks its own copy route', async (row, route) => {
    const api = mockApi({ 'GET /businesses/b1/pay-links': businessLinks(), [route]: copied });
    signInAs('call_agent');
    renderScreen(<BusinessPayLinks businessId="b1" />, { portal: 'call-agent', path: '/call-agent' });
    await userEvent.setup().click(await screen.findByTestId(`copy-pay-link-${row}`));
    await waitFor(() => expect(api.calls(route)).toHaveLength(1));
  });

  it('a link that cannot be sent cannot be copied either', async () => {
    seeker(jobSeekerLinks({ consent: off, first: { show: true, canSend: false, reason: 'do_not_call', toNumbers: [] }, full: off }));
    expect(await screen.findByTestId('copy-pay-link-first')).toBeDisabled();
  });
});
