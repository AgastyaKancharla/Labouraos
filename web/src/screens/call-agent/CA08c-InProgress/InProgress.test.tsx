import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegistrationProgress from './index';
import type { JobSeekerStatus } from '../_registration/api';

const NOW = new Date('2026-11-11T05:30:00Z');
const step = (state: string, time: string | null = null, reason: string | null = null) => ({ state, time, reason });
const base: JobSeekerStatus = {
  id: 'js-uuid',
  code: 'JS-01042',
  name: 'Kavya Reddy',
  age: 28,
  gender: 'female',
  phone: '******2345',
  phoneVerifiedAt: '2026-11-11T05:01:00Z',
  messageLanguage: 'kn',
  locality: 'BTM Layout 2nd Stage',
  travelDistanceKm: 8,
  shiftPreference: 'day',
  salaryPeriod: 'monthly',
  minSalary: 1300000,
  maxSalary: 1600000,
  trades: [
    { trade: 'Housekeeping', yearsExperience: 3, isPrimary: true, listed: true },
    { trade: 'Laundry / ironing', yearsExperience: 2, isPrimary: false, listed: false },
  ],
  status: 'lead',
  stage: 'registered',
  nextStep: 'consent',
  steps: { phone: step('done', '2026-11-11T05:01:00Z'), consent: step('not_started'), selfie: step('not_started'), idCheck: step('not_started'), payment: step('not_started') },
  consent: { requiredGiven: 0, requiredTotal: 5, promotions: false },
  registrationLinkExpiresAt: null,
  paymentOnlyLink: null,
  paymentConfirmedAt: null,
  paymentReceivedAt: null,
  guaranteeEndsAt: null,
} as JobSeekerStatus;

const render = () =>
  renderScreen(<RegistrationProgress />, {
    portal: 'call-agent',
    path: '/call-agent/register/job-seeker/js-uuid',
    route: '/call-agent/register/job-seeker/:id',
    now: NOW,
  });

describe('Registration step panel (CA08b / CA08c / CA08f)', () => {
  it.each([['ceo', 'ceo'], ['team_lead', 'team-lead'], ['manager', 'manager']] as const)('22 Dec 2026: opens in the %s portal after a senior registers someone (it crashed on links only agents have)', async (role, portal) => {
    mockApi({ 'GET /screens/call-registration/job-seekers/js-uuid': base });
    signInAs(role);
    const first = renderScreen(<RegistrationProgress />, { portal, path: `/${portal}/register/job-seeker/js-uuid`, route: `/${portal}/register/job-seeker/:id`, now: NOW });
    expect(await screen.findByTestId('send-first-payment-link')).toBeInTheDocument();
    expect(document.querySelector(`a[href="/${portal}/job-seekers/js-uuid"]`)).not.toBeNull();
    first.unmount();
    mockApi({ 'GET /screens/call-registration/job-seekers/js-uuid': { ...base, stage: 'active' } });
    renderScreen(<RegistrationProgress />, { portal, path: `/${portal}/register/job-seeker/js-uuid`, route: `/${portal}/register/job-seeker/:id`, now: NOW });
    await waitFor(() => expect(document.querySelector(`a[href="/${portal}"]`)).not.toBeNull());
  });

  it('shows a just-saved job seeker with nothing sent and sends the registration link', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': base,
      'POST /consent/links': { success: true, expiresAt: '2026-11-13T05:35:00Z' },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/Job seeker details saved · Kavya Reddy · JS-01042/)).toBeInTheDocument();
    expect(screen.getByText('Kavya Reddy · 28 · Female')).toBeInTheDocument();
    expect(screen.getByText(/Laundry \/ ironing 2 yrs \(new trade\)/)).toBeInTheDocument();
    // Owner, 20 Dec 2026: the link row, then consent, selfie and ID check (the payment link goes by hand).
    expect(screen.getAllByText('Not sent yet')).toHaveLength(3);
    expect(screen.getByText(/2345 · Not sent yet$/)).toBeInTheDocument();
    expect(screen.getByText('Payment link goes by hand when a job is found. If consent and the selfie are not done, it does them first, then the ₹499')).toBeInTheDocument();
    // Rev 211: "Send on WhatsApp" under the link's name (SMS as backup), with a small "Send by SMS".
    expect(screen.getByText('Send consent link')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('send-registration-link')).getByRole('button', { name: 'Send on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /consent/links')[0]?.body).toEqual({ jobSeekerId: 'js-uuid', channel: 'whatsapp', kind: 'registration' }));
    expect(await screen.findByText(/Registration link sent to \*\*\*\*\*\*2345/)).toBeInTheDocument();
  });

  it('28 Dec 2026: a send that did not go says why and shows no "sent" banner; a live link alone is only "latest link"', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': { ...base, registrationLinkExpiresAt: '2026-11-13T05:35:00Z' },
      'POST /consent/links': { success: true, expiresAt: '2026-11-13T05:35:00Z', sentBy: null, notSentReason: 'meta_refused', metaCode: '132001' },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByTestId('latest-link')).toHaveTextContent('Latest link valid until');
    const box = screen.getByTestId('send-registration-link');
    await user.click(within(box).getByRole('button', { name: 'Send on WhatsApp' }));
    expect(await within(box).findByTestId('send-result')).toHaveTextContent('Not sent: WhatsApp refused it (code 132001).');
    expect(screen.queryByText(/Registration link sent to/)).not.toBeInTheDocument();
    expect(screen.getByTestId('latest-link')).toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: both links side by side on a fresh job seeker — registration and payment, each with WhatsApp and SMS', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': base,
      'POST /consent/links': { success: true, expiresAt: '2026-11-13T05:35:00Z', sentBy: 'whatsapp' },
    });
    signInAs('call_agent');
    render();
    const links = await screen.findByTestId('reg-links');
    const registration = within(links).getByTestId('send-registration-link');
    const payment = within(links).getByTestId('send-first-payment-link');
    expect(within(links).queryByTestId('send-payment-link')).not.toBeInTheDocument();
    expect(registration).toHaveTextContent('Send consent link');
    expect(payment).toHaveTextContent('Send ₹99 payment link');
    for (const box of [registration, payment]) {
      expect(within(box).getByRole('button', { name: 'Send on WhatsApp' })).toBeEnabled();
      expect(await within(box).findByRole('button', { name: 'Send by SMS' })).toBeEnabled();
    }
    expect(within(links).getByRole('link', { name: 'Someone else pays (their own number)' })).toHaveAttribute('href', '/call-agent/register/job-seeker/js-uuid/other-payer');
    // The old "consent and the selfie come first" waiting line is gone; the note says what the payment link does.
    expect(screen.queryByTestId('payment-link-waiting')).not.toBeInTheDocument();
    expect(screen.queryByText(/come first: send the registration link/)).not.toBeInTheDocument();
    expect(screen.getByTestId('payment-link-note')).toHaveTextContent('If consent and the selfie are not done yet, it takes Kavya through them first, then the ₹99.');

    await user.click(within(payment).getByRole('button', { name: 'Send by SMS' }));
    await waitFor(() => expect(api.calls('POST /consent/links')[0]?.body).toEqual({ jobSeekerId: 'js-uuid', channel: 'sms', kind: 'first_payment' }));
    expect(await screen.findByText(/Payment link sent to \*\*\*\*\*\*2345/)).toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: "send to another number" beside each link, apart from "someone else pays"; it goes once, to that number', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': base,
      'GET /job-seekers/js-uuid/extra-numbers': { max: 3, relations: ['family', 'friend', 'other'], numbers: [{ id: 'x1', name: 'Husband', relation: 'family', phone: '90000 11111', phoneLast4: '1111' }] },
      'POST /job-seekers/js-uuid/send-to-other-number': { purpose: 'payment', sentBy: 'whatsapp', sentToPhone: '90000 11111', savedAsExtraNumber: false },
    });
    signInAs('call_agent');
    render();
    const links = await screen.findByTestId('reg-links');
    expect(within(links).getAllByRole('button', { name: 'Send to her other number' })).toHaveLength(2);
    expect(within(links).getByRole('link', { name: 'Someone else pays (their own number)' })).toBeInTheDocument();
    await user.click(within(links).getByTestId('send-other-payment'));
    const dialog = await screen.findByTestId('send-other-dialog');
    expect(await within(dialog).findByTestId('send-other-confirm')).toHaveTextContent('The payment link goes once to 90000 11111 by WhatsApp. The link she already has on the usual number keeps working.');
    await user.click(within(dialog).getByRole('button', { name: 'Send payment link' }));
    await waitFor(() => expect(api.calls('POST /job-seekers/js-uuid/send-to-other-number')[0]?.body).toEqual({ purpose: 'payment', extraNumberId: 'x1', channel: 'whatsapp' }));
    expect(await within(dialog).findByTestId('send-other-result')).toHaveTextContent('✓ Sent once to 90000 11111 by WhatsApp.');
    // The usual send routes were not used.
    expect(api.calls('POST /consent/links')).toHaveLength(0);
  });

  it('owner, 21 Dec 2026: once he has paid, the payment link goes (the registration link stays while the ID check is open)', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        status: 'paid_waiting_id',
        stage: 'paid_waiting_id',
        nextStep: 'id_check',
        registrationLinkExpiresAt: '2026-11-13T05:05:00Z',
        consent: { requiredGiven: 5, requiredTotal: 5, promotions: false },
        steps: { ...base.steps, consent: step('done'), selfie: step('done'), payment: step('done', '2026-11-11T05:20:00Z'), idCheck: step('in_progress') },
        paymentReceivedAt: '2026-11-11T05:20:00Z',
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByTestId('send-registration-link')).toBeInTheDocument();
    expect(screen.queryByTestId('send-first-payment-link')).not.toBeInTheDocument();
    expect(screen.queryByText('Send ₹99 payment link')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Someone else pays (their own number)' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('payment-link-note')).not.toBeInTheDocument();
  });

  it('owner, 21 Dec 2026: a payment link sent before consent shows him on consent first', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        stage: 'in_progress',
        registrationLinkExpiresAt: '2026-11-13T05:35:00Z',
        latestLink: { kind: 'payment', sentAt: '2026-11-11T05:30:00Z', openedAt: '2026-11-11T05:32:00Z', lastSeenAt: '2026-11-11T05:32:00Z', expiresAt: '2026-11-13T05:35:00Z', live: true },
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/payment link · link made .* · opened /)).toBeInTheDocument();
    // Half green on consent (the step his payment link is on), not on the payment.
    const opened = screen.getAllByText(/^(Opened, not finished|He is on this step now)$/);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.closest('li')).toHaveTextContent('1 · Consent');
  });

  it('20 Dec: shows the link opened and the step he is on as half done', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        stage: 'in_progress',
        registrationLinkExpiresAt: '2026-11-13T05:35:00Z',
        latestLink: { kind: 'registration', sentAt: '2026-11-11T05:30:00Z', openedAt: '2026-11-11T05:32:00Z', lastSeenAt: '2026-11-11T05:32:00Z', expiresAt: '2026-11-13T05:35:00Z', live: true },
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/registration link \(free\) · link made .* · opened /)).toBeInTheDocument();
    expect(screen.getByText(/^(Opened, not finished|He is on this step now)$/)).toBeInTheDocument();
  });

  it('3 Dec: says the link goes on WhatsApp with SMS as backup, and offers "Edit details" while he has not paid', async () => {
    mockApi({ 'GET /screens/call-registration/job-seekers/js-uuid': { ...base, editLocked: false } });
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/Free registration: consent, selfie and ID check, no payment\. On WhatsApp, with SMS as backup, valid 48 hours\./)).toBeInTheDocument();
    expect(screen.queryByText(/One SMS/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit details' })).toHaveAttribute('href', '/call-agent/people/js-uuid');
    expect(screen.queryByTestId('edit-locked')).not.toBeInTheDocument();
  });

  it('3 Dec: once he has paid, editing is locked: plain text instead of the "Edit details" link', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        status: 'paid_waiting_id',
        stage: 'paid_waiting_id',
        nextStep: 'id_check',
        paymentReceivedAt: '2026-11-11T05:20:00Z',
        editLocked: true,
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByTestId('edit-locked')).toHaveTextContent('Editing locked: ask your Team Lead');
    expect(screen.queryByRole('link', { name: 'Edit details' })).not.toBeInTheDocument();
  });

  it('owner, 20 Dec 2026: registered and not paid — no registration link any more, "Send payment link" by hand, and the someone-else-pays link', async () => {
    const api = mockApi({
      'POST /consent/links': { success: true, expiresAt: '2026-11-13T05:35:00Z', sentBy: 'sms' },
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        stage: 'in_progress',
        nextStep: 'payment',
        registrationLinkExpiresAt: '2026-11-13T05:05:00Z',
        consent: { requiredGiven: 5, requiredTotal: 5, promotions: false },
        steps: {
          ...base.steps,
          consent: step('done', '2026-11-11T05:12:00Z'),
          selfie: step('done', '2026-11-11T05:14:00Z'),
          idCheck: step('done', '2026-11-11T05:16:00Z'),
          payment: step('stuck', null, 'UPI failed twice (bank declined)'),
        },
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/All 5 required given · offers and news: no · 10:42/i)).toBeInTheDocument();
    expect(screen.getByText('Stuck: UPI failed twice (bank declined)')).toBeInTheDocument();
    expect(screen.getByTestId('registered-not-paid')).toHaveTextContent('Kavya Reddy is registered');
    expect(screen.queryByText(/Resend link/)).not.toBeInTheDocument();
    expect(screen.getByText('Send ₹99 payment link')).toBeInTheDocument();
    // Owner, 22 Dec 2026: one payment button, the ₹99 one.
    expect(screen.queryByTestId('send-payment-link')).not.toBeInTheDocument();
    expect(screen.getByTestId('copy-first-payment-link')).toBeInTheDocument();
    await userEvent.click(await within(screen.getByTestId('send-first-payment-link')).findByRole('button', { name: 'Send by SMS' }));
    await waitFor(() => expect(api.calls('POST /consent/links')[0]?.body).toEqual({ jobSeekerId: 'js-uuid', channel: 'sms', kind: 'first_payment' }));
    expect(screen.getByRole('link', { name: 'Someone else pays (their own number)' })).toHaveAttribute('href', '/call-agent/register/job-seeker/js-uuid/other-payer');
    expect(screen.getByRole('link', { name: 'View signed consent' })).toHaveAttribute('href', '/call-agent/register/job-seeker/js-uuid/consent');
  });

  it('says "Paid — confirming" until the bank matches the ₹499', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        stage: 'in_progress',
        nextStep: 'payment',
        steps: { ...base.steps, consent: step('done'), selfie: step('done'), idCheck: step('done'), payment: step('confirming') },
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/Paid — confirming with the bank/)).toBeInTheDocument();
  });

  it('shows the active state with the 30-day end date', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        stage: 'active',
        nextStep: 'complete',
        status: 'active',
        steps: { phone: step('done'), consent: step('done'), selfie: step('done'), idCheck: step('done'), payment: step('done', '2026-11-11T05:50:00Z') },
        paymentConfirmedAt: '2026-11-11T05:50:00Z',
        paymentOnlyLink: { payerPhone: '******1207', relation: 'brother', sentAt: '2026-11-11T05:40:00Z', expiresAt: '2026-11-11T05:55:00Z', live: false, used: true },
        guaranteeEndsAt: '2026-12-11T05:50:00Z',
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText(/Registration complete · Kavya Reddy is active/)).toBeInTheDocument();
    expect(screen.getByText(/Payment link sent to brother \(\*\*\*\*\*\*1207\) · confirmed by the bank 11:20/)).toBeInTheDocument();
    expect(screen.getByText(/30 days run to 11 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Home' })).toBeInTheDocument();
  });

  // 4 Dec 2026 (design §3): the call agent can explain a partly verified Aadhaar to the job seeker.
  it('a partly verified Aadhaar: the status, why (both names), the likely cause and what to tell him', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        status: 'paid_waiting_id',
        stage: 'paid_waiting_id',
        nextStep: 'id_check',
        paymentReceivedAt: '2026-11-11T05:20:00Z',
        steps: {
          ...base.steps,
          consent: step('done'),
          selfie: step('done'),
          payment: step('done', '2026-11-11T05:20:00Z'),
          idCheck: {
            ...step('in_progress', '2026-11-11T05:25:00Z', 'Aadhaar partly verified · waiting for Team Lead'),
            partlyVerified: {
              status: 'Aadhaar partly verified · waiting for Team Lead',
              reason: 'The Aadhaar is genuine (checked with UIDAI) and he is 18 or over. But the name on it, Kavya Reddy Gowda, is different from the name registered, Kavya Reddy. A Team Lead will compare the photo and details today.',
              hint: 'Words in a different order, or some missing',
              tellHim: "Your Aadhaar is fine. Our team is checking that the name is yours, because it is written differently. We'll call you once it's done. If your name is spelt differently, we'll use the name on your Aadhaar.",
            },
          },
        },
      },
    });
    signInAs('call_agent');
    render();
    const box = await screen.findByTestId('partly-verified');
    expect(box).toHaveTextContent('Aadhaar partly verified · waiting for Team Lead');
    expect(box).toHaveTextContent('the name on it, Kavya Reddy Gowda, is different from the name registered, Kavya Reddy');
    expect(box).toHaveTextContent('Likely cause: Words in a different order, or some missing');
    expect(screen.getByTestId('partly-verified-tell')).toHaveTextContent("What to tell him: “Your Aadhaar is fine. Our team is checking that the name is yours");
    // The step row says it too, never plain "verified".
    expect(screen.getAllByText('Aadhaar partly verified · waiting for Team Lead').length).toBeGreaterThan(1);
  });

  it('shows the error with a retry', async () => {
    mockApi({ 'GET /screens/call-registration/job-seekers/js-uuid': apiError(500, 'Internal server error', 'req-9') });
    signInAs('call_agent');
    render();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('owner, 20 Dec 2026: the ID check is step 3 and the payment step 4; paid with the ID open shows "Paid, waiting for ID"', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': {
        ...base,
        status: 'paid_waiting_id',
        stage: 'paid_waiting_id',
        nextStep: 'id_check',
        registrationLinkExpiresAt: '2026-11-13T05:05:00Z',
        consent: { requiredGiven: 5, requiredTotal: 5, promotions: false },
        steps: {
          ...base.steps,
          consent: step('done', '2026-11-11T05:12:00Z'),
          selfie: step('done', '2026-11-11T05:14:00Z'),
          payment: step('done', '2026-11-11T05:20:00Z'),
          idCheck: step('in_progress'),
        },
        paymentReceivedAt: '2026-11-11T05:20:00Z',
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByTestId('paid-waiting-id')).toHaveTextContent('Paid, waiting for ID · Kavya Reddy has paid. The 30 days start when the ID check passes');
    expect(screen.getByText('3 · ID check')).toBeInTheDocument();
    expect(screen.getByText('4 · ₹499 payment')).toBeInTheDocument();
  });

  it('20 Dec: "What to tell them" shows his ID and the fee and days from Settings, above the steps', async () => {
    mockApi({
      'GET /screens/call-registration/job-seekers/js-uuid': base,
      'GET /screens/call-registration/options': {
        city: 'Bengaluru', areas: [],
        scriptTerms: { activationFeePaise: 61100, placementFeePercent: 15, gstPercent: 0, jobSeekerGuaranteeDays: 41, replacementWindowDays: 60, maxFreeReplacements: 2, noBypassMonths: 12, noBypassPenaltyPercent: 50 },
      },
    });
    signInAs('call_agent');
    render();
    const box = await screen.findByTestId('agent-script-box');
    expect(await within(box).findByText('Your details are saved with Laboura. Your ID is JS-01042.')).toBeInTheDocument();
    expect(box).toHaveTextContent('You pay ₹611 only when we have found a suitable job for you.');
    expect(box).toHaveTextContent('within 41 days, or your ₹611 back.');
    expect(box.compareDocumentPosition(screen.getByTestId('job-seeker-steps')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  describe('consent-only link (owner, 21 Dec 2026): no selfie, no ID check', () => {
    const consentOnly = (over: Partial<JobSeekerStatus> = {}): JobSeekerStatus => ({
      ...base,
      status: 'consented',
      stage: 'in_progress',
      nextStep: 'payment',
      selfieIdRequired: false,
      latestLink: { kind: 'registration', sentAt: '2026-11-11T05:10:00Z', openedAt: '2026-11-11T05:11:00Z', lastSeenAt: '2026-11-11T05:12:00Z', expiresAt: '2026-11-13T05:10:00Z', live: true },
      steps: {
        phone: step('done', '2026-11-11T05:01:00Z'),
        consent: step('done', '2026-11-11T05:12:00Z'),
        selfie: { ...step('not_started'), required: false },
        idCheck: { ...step('not_started'), required: false },
        payment: step('not_started'),
      } as JobSeekerStatus['steps'],
      consent: { requiredGiven: 5, requiredTotal: 5, promotions: false },
      registrationLinkExpiresAt: '2026-11-13T05:10:00Z',
      ...over,
    });

    it('says "agreed to the terms. Send the payment link", hides the selfie and ID rows, and does not offer the registration link again', async () => {
      mockApi({ 'GET /screens/call-registration/job-seekers/js-uuid': consentOnly() });
      signInAs('call_agent');
      render();
      expect(await screen.findByTestId('registered-not-paid')).toHaveTextContent('Kavya Reddy agreed to the terms. Send the ₹99 payment link.');
      const steps = screen.getByTestId('job-seeker-steps');
      expect(within(steps).queryByText(/Selfie/)).not.toBeInTheDocument();
      expect(within(steps).queryByText(/ID check/)).not.toBeInTheDocument();
      expect(within(steps).getByText(/^2 · /)).toBeInTheDocument();
      expect(screen.queryByTestId('send-registration-link')).not.toBeInTheDocument();
      expect(screen.getByTestId('send-first-payment-link')).toBeInTheDocument();
      expect(screen.getByTestId('payment-link-note')).toHaveTextContent('it opens at the ₹99');
    });

    it('before consent, the registration link is still offered and the note says the terms only', async () => {
      mockApi({ 'GET /screens/call-registration/job-seekers/js-uuid': consentOnly({ steps: { ...consentOnly().steps, consent: step('not_started') } as JobSeekerStatus['steps'], stage: 'registered', status: 'lead', latestLink: null, registrationLinkExpiresAt: null }) });
      signInAs('call_agent');
      render();
      expect(await screen.findByTestId('send-registration-link')).toBeInTheDocument();
      expect(screen.getByText(/the terms only, no selfie and no ID check/)).toBeInTheDocument();
    });

    it('with the selfie and ID check done earlier, their rows still show (the history is never hidden)', async () => {
      mockApi({ 'GET /screens/call-registration/job-seekers/js-uuid': consentOnly({ steps: { ...consentOnly().steps, selfie: { ...step('done', '2026-11-11T05:13:00Z'), required: false } } as JobSeekerStatus['steps'] }) });
      signInAs('call_agent');
      render();
      const steps = await screen.findByTestId('job-seeker-steps');
      expect(within(steps).getByText(/Selfie/)).toBeInTheDocument();
    });
  });
});
