import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { PhoneApi } from '../../../phone/PhoneProvider';
import RegisterJobSeeker from '../CA08-Register/index';
import { EMPTY_FORM, type JobSeekerForm } from '../CA08-Register/payload';
import FollowUps from '../CA10-FollowUps/index';
import { callBackAtOf, eveningOffered, workLine } from './api';

const phoneNow: { value: Partial<PhoneApi> | null } = { value: null };
vi.mock('../../../phone/PhoneProvider', async (orig) => {
  const real = await orig<typeof import('../../../phone/PhoneProvider')>();
  return { ...real, usePhone: () => phoneNow.value as PhoneApi | null };
});

// 11:00 India time.
const NOW = new Date('2026-11-11T05:30:00Z');
const housekeeping = { id: 't1', name: 'Housekeeping', salaryMinPaise: 1600000, salaryMaxPaise: 2300000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2340000 };

const filled: JobSeekerForm = {
  ...EMPTY_FORM,
  name: 'Kavya Reddy',
  mobile: '9845012345',
  dateOfBirth: '1998-03-14',
  gender: 'female',
  heardFrom: 'toll_free_missed_call',
  place: { area: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
  travelKm: '8',
  preferredAreas: ['JP Nagar'],
  trades: [{ trade: 'Housekeeping', other: '', years: '3' }],
  minSalaryPaise: 1300000,
  maxSalaryPaise: 1600000,
  availableFrom: '2026-11-12',
  shift: 'day',
  jobType: 'full_time',
  spoken: ['Kannada', 'Hindi'],
};

function registerRoutes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /trades': [housekeeping],
    'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 }] },
    'POST /otp/send': { success: true, requestId: 'otp-1' },
    'POST /otp/verify': { verified: true, requestId: 'otp-1' },
    'GET /registration-drafts': { drafts: [] },
    'PUT /registration-drafts': {},
    'DELETE /registration-drafts': { deleted: 1 },
    ...overrides,
  };
}

function seedDraft(form: Partial<JobSeekerForm>) {
  sessionStorage.setItem('laboura.draft.job-seeker.staff-ca', JSON.stringify({ ...EMPTY_FORM, ...form }));
  sessionStorage.setItem('laboura.draft.open.job-seeker.staff-ca', 'draft');
}

const lead = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  kind: 'job_seeker',
  name: 'Kavya Reddy',
  phone: '+919845012345',
  data: filled,
  note: 'At work, call after 6',
  callBackAt: '2026-11-11T05:00:00.000Z',
  overdue: true,
  status: 'open',
  registered: null,
  createdAt: '2026-11-10T05:00:00.000Z',
  updatedAt: '2026-11-10T05:00:00.000Z',
  ...over,
});

describe('"Call back later" on the job seeker form (CA08)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    phoneNow.value = null;
  });

  it('needs only the mobile number; saves the form as a lead with the chosen time and note, then clears the form', async () => {
    const user = userEvent.setup();
    const api = mockApi(registerRoutes({ 'POST /callback-leads': lead({ id: 'l9' }) }));
    signInAs('call_agent');
    seedDraft({ name: 'Kavya Reddy', trades: [{ trade: 'Housekeeping', other: '', years: '' }] });
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await screen.findByRole('heading', { name: 'Register a job seeker' });

    // No number yet: nothing opens, the agent is told what is needed.
    await user.click(screen.getByRole('button', { name: 'Call back later' }));
    expect(await screen.findByText(/Type the 10-digit mobile number first/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    seedDraft({ name: 'Kavya Reddy', mobile: '9845012345', trades: [{ trade: 'Housekeeping', other: '', years: '' }] });
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await screen.findByRole('heading', { name: 'Register a job seeker' });
    await user.click(screen.getByRole('button', { name: 'Call back later' }));
    const dialog = await screen.findByRole('dialog', { name: 'Call back later' });
    expect(within(dialog).getByText('Kavya Reddy · +91 98450 12345')).toBeInTheDocument();
    // 11:00 India time: the evening choice is offered.
    for (const choice of ['In 1 hour', 'This evening 6 PM', 'Tomorrow 10 AM', 'Pick a date and time']) expect(within(dialog).getByLabelText(choice)).toBeInTheDocument();

    // A picked time in the past is refused on the screen.
    await user.click(within(dialog).getByLabelText('Pick a date and time'));
    await user.type(within(dialog).getByLabelText('Date and time (India time)'), '2026-11-10T09:00');
    await user.click(within(dialog).getByRole('button', { name: 'Save for call back' }));
    expect(within(dialog).getByText('Choose a time later than now.')).toBeInTheDocument();
    expect(api.calls('POST /callback-leads')).toHaveLength(0);

    await user.click(within(dialog).getByLabelText('Tomorrow 10 AM'));
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'At work, call after 6');
    await user.click(within(dialog).getByRole('button', { name: 'Save for call back' }));
    await waitFor(() => expect(api.calls('POST /callback-leads')).toHaveLength(1));
    const body = api.calls('POST /callback-leads')[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({ kind: 'job_seeker', name: 'Kavya Reddy', mobile: '9845012345', note: 'At work, call after 6', callBackAt: '2026-11-12T04:30:00.000Z' });
    expect(body.data).toMatchObject({ name: 'Kavya Reddy', mobile: '9845012345', trades: [{ trade: 'Housekeeping', other: '', years: '' }] });
    expect(await screen.findByText('Saved for call back')).toBeInTheDocument();
    // Not a registration: nothing goes to /job-seekers, and the form is empty for the next call.
    expect(api.calls('POST /job-seekers')).toHaveLength(0);
    await waitFor(() => expect(screen.queryByDisplayValue('Kavya Reddy')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is not offered outside the call agent console (the CEO opens the same form)', async () => {
    mockApi(registerRoutes());
    signInAs('ceo');
    renderScreen(<RegisterJobSeeker />, { portal: 'ceo', path: '/ceo/register/job-seeker', now: NOW });
    await screen.findByRole('heading', { name: 'Register a job seeker' });
    expect(screen.queryByRole('button', { name: 'Call back later' })).toBeNull();
  });
});

describe('"Call back later" list on My follow-up calls (CA10)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    phoneNow.value = { state: { kind: 'ready' }, seconds: 0, callRecordId: null, keysSent: '', actions: {} as PhoneApi['actions'] } as Partial<PhoneApi>;
  });

  const leads = [
    lead(),
    lead({ id: 'l2', name: null, phone: '+919900011122', data: { trades: [{ trade: '__other__', other: 'Tailor', years: '' }], place: { area: 'JP Nagar' } }, note: null, callBackAt: '2026-11-12T04:30:00.000Z', overdue: false }),
    lead({ id: 'l3', name: 'Asha', phone: '+919900011133', data: {}, note: null, callBackAt: '2026-11-13T04:30:00.000Z', overdue: false, registered: { id: 'js7', code: 'JS-00777' } }),
  ];

  it('shows name, number, trade and area, time (overdue first and marked) and note; Call dials through the calling system', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /call-work/follow-ups': { now: NOW.toISOString(), rows: [] },
      'GET /callback-leads': { leads },
      'POST /call-tab/dial': { known: false, callRecordId: 'c1', callCode: 'CALL-1', prefill: 'p' },
    });
    signInAs('call_agent');
    renderScreen(<FollowUps />, { portal: 'call-agent', path: '/call-agent/follow-ups', now: NOW });
    const first = await screen.findByTestId('cb-row-l1');
    expect(within(first).getByText('Kavya Reddy')).toBeInTheDocument();
    expect(within(first).getByText('+91 98450 12345')).toBeInTheDocument();
    expect(within(first).getByText('Housekeeping · BTM Layout 2nd Stage')).toBeInTheDocument();
    expect(within(first).getByText(/Overdue · Today 10:30 AM/)).toBeInTheDocument();
    expect(within(first).getByText('At work, call after 6')).toBeInTheDocument();
    const second = screen.getByTestId('cb-row-l2');
    expect(within(second).getByText('No name yet')).toBeInTheDocument();
    expect(within(second).getByText('Tailor · JP Nagar')).toBeInTheDocument();
    expect(within(second).queryByText(/Overdue/)).toBeNull();
    expect(within(second).getByText('12 Nov 10:00 AM')).toBeInTheDocument();
    // Registered since: Mark done instead of Resume.
    const third = screen.getByTestId('cb-row-l3');
    expect(within(third).getByText('Already registered JS-00777')).toBeInTheDocument();
    expect(within(third).queryByRole('button', { name: /Resume/ })).toBeNull();
    // The rows keep the server's order (soonest first).
    const rows = screen.getAllByTestId(/^cb-row-/).map((r) => r.getAttribute('data-testid'));
    expect(rows).toEqual(['cb-row-l1', 'cb-row-l2', 'cb-row-l3']);

    await user.click(within(first).getByRole('button', { name: 'Call Kavya Reddy' }));
    await waitFor(() => expect(api.calls('POST /call-tab/dial')).toHaveLength(1));
    expect(api.calls('POST /call-tab/dial')[0]!.body).toEqual({ phone: '9845012345' });
  });

  it('Call waits for the browser phone to be ready', async () => {
    const user = userEvent.setup();
    phoneNow.value = { state: { kind: 'connecting' } } as unknown as Partial<PhoneApi>;
    const api = mockApi({ 'GET /call-work/follow-ups': { now: NOW.toISOString(), rows: [] }, 'GET /callback-leads': { leads: [lead()] } });
    signInAs('call_agent');
    renderScreen(<FollowUps />, { portal: 'call-agent', path: '/call-agent/follow-ups', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Call Kavya Reddy' }));
    expect(await screen.findByText(/The phone is not ready yet/)).toBeInTheDocument();
    expect(api.calls('POST /call-tab/dial')).toHaveLength(0);
  });

  it('Reschedule, Drop (asked once) and Mark done', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      'GET /call-work/follow-ups': { now: NOW.toISOString(), rows: [] },
      'GET /callback-leads': { leads },
      'PATCH /callback-leads/l2': lead({ id: 'l2' }),
      'POST /callback-leads/l2/drop': { id: 'l2', status: 'dropped' },
      'POST /callback-leads/l3/done': { id: 'l3', status: 'done', jobSeekerId: 'js7' },
    });
    signInAs('call_agent');
    renderScreen(<FollowUps />, { portal: 'call-agent', path: '/call-agent/follow-ups', now: NOW });
    await screen.findByTestId('cb-row-l2');

    await user.click(screen.getByRole('button', { name: 'Reschedule No name yet' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reschedule' });
    await user.click(within(dialog).getByLabelText('This evening 6 PM'));
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Wife picks up');
    await user.click(within(dialog).getByRole('button', { name: 'Save for call back' }));
    await waitFor(() => expect(api.calls('PATCH /callback-leads/l2')).toHaveLength(1));
    expect(api.calls('PATCH /callback-leads/l2')[0]!.body).toEqual({ callBackAt: '2026-11-11T12:30:00.000Z', note: 'Wife picks up' });
    expect(await screen.findByText('Call-back time changed')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Drop No name yet' }));
    const confirm = await screen.findByRole('dialog', { name: 'Drop this lead?' });
    expect(api.calls('POST /callback-leads/l2/drop')).toHaveLength(0);
    await user.click(within(confirm).getByRole('button', { name: 'Drop' }));
    await waitFor(() => expect(api.calls('POST /callback-leads/l2/drop')).toHaveLength(1));

    await user.click(within(screen.getByTestId('cb-row-l3')).getByRole('button', { name: 'Mark done' }));
    await waitFor(() => expect(api.calls('POST /callback-leads/l3/done')).toHaveLength(1));
    expect(api.calls('POST /callback-leads/l3/done')[0]!.body).toEqual({ jobSeekerId: 'js7' });
  });

  it('Resume opens the registration with what was typed; saving the registration closes the lead with the job seeker', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /call-work/follow-ups': { now: NOW.toISOString(), rows: [] }, 'GET /callback-leads': { leads: [lead()] } });
    signInAs('call_agent');
    renderScreen(<FollowUps />, { portal: 'call-agent', path: '/call-agent/follow-ups', now: NOW });
    await user.click(await screen.findByRole('button', { name: 'Resume Kavya Reddy' }));
    expect(sessionStorage.getItem('laboura.callbackLead.resume.staff-ca')).toBe('l1');
    cleanup();

    const api = mockApi(
      registerRoutes({
        'POST /job-seekers': { id: 'js-uuid', code: 'JS-01042' },
        'PATCH /job-seekers/js-uuid/profile': { id: 'js-uuid' },
        'POST /callback-leads/l1/done': { id: 'l1', status: 'done', jobSeekerId: 'js-uuid' },
      }),
    );
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await screen.findByRole('heading', { name: 'Register a job seeker' });
    expect(screen.getByDisplayValue('Kavya Reddy')).toBeInTheDocument();
    expect(screen.getByText(/Resumed from your call-back list/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send OTP' }));
    await screen.findByText('Code sent to ******2345');
    await user.click(screen.getByLabelText('Digit 1 of 6'));
    await user.paste('552901');
    await screen.findByText('✓ Verified');
    await user.click(screen.getByRole('button', { name: 'Save job seeker' }));
    await waitFor(() => expect(api.calls('POST /callback-leads/l1/done')).toHaveLength(1));
    expect(api.calls('POST /callback-leads/l1/done')[0]!.body).toEqual({ jobSeekerId: 'js-uuid' });
    expect(api.calls('POST /job-seekers')).toHaveLength(1);
  });
});

describe('call-back times', () => {
  it('In 1 hour, this evening 6 PM (until 5:30 PM), tomorrow 10 AM, a picked time (India time)', () => {
    expect(callBackAtOf('hour', NOW, '')).toBe('2026-11-11T06:30:00.000Z');
    expect(callBackAtOf('evening', NOW, '')).toBe('2026-11-11T12:30:00.000Z');
    expect(callBackAtOf('tomorrow', new Date('2026-11-11T20:00:00Z'), '')).toBe('2026-11-13T04:30:00.000Z');
    expect(callBackAtOf('pick', NOW, '2026-11-20T15:45')).toBe('2026-11-20T10:15:00.000Z');
    expect(callBackAtOf('pick', NOW, '2026-11-01T15:45')).toBe('');
    expect(callBackAtOf('pick', NOW, '')).toBe('');
    expect(eveningOffered(NOW)).toBe(true);
    expect(eveningOffered(new Date('2026-11-11T12:00:00Z'))).toBe(false);
    expect(workLine({}, '__other__')).toBe('');
  });
});
