import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import VacancyConfirm from './index';

const details = {
  vacancyCode: 'VC-00031', status: 'awaiting_confirmation', maskedPhone: '******4321', sentToLast4: '4321',
  expiresAt: '2026-11-18T07:10:00Z', preferredLanguage: 'en', business: 'Sri Sai Bakery', trade: 'Baker', roleTitle: null,
  headcountCount: 2, headcount: '2', salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'day', startDate: '2026-11-20',
};
const render = () => renderScreen(<VacancyConfirm />, { portal: 'public', path: '/p/vacancy-confirm/vtok', route: '/p/vacancy-confirm/:token' });

describe('P07-VacancyConfirm', () => {
  it('29 Nov: a salary below the legal minimum is said on the owner\'s own page, before he confirms', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': { ...details, belowLegalMinimum: true, legalMinimumPaise: 2337600 } });
    render();
    expect(await screen.findByText(/below the legal minimum wage for this work, about ₹23,376 a month/)).toBeInTheDocument();
  });

  it('1 Dec: below the legal minimum, the owner must tick that he understands before the code is sent; the tick goes with the confirm', async () => {
    const api = mockApi({
      'GET /vacancy-confirm/vtok': { ...details, belowLegalMinimum: true, legalMinimumPaise: 2337600 },
      'POST /vacancy-confirm/vtok/send-otp': { requestId: 'vreq', otpRequestId: 'vreq', phone: '******4321' },
      'POST /vacancy-confirm/vtok': { vacancyCode: 'VC-00031', status: 'open', confirmedAt: '2026-11-16T07:10:00Z' },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Send code to confirm' }));
    expect(await screen.findByText(/Tick the box above first/)).toBeInTheDocument();
    expect(api.calls('POST /vacancy-confirm/vtok/send-otp')).toHaveLength(0);
    await userEvent.click(screen.getByRole('checkbox', { name: /I understand this salary is below the legal minimum wage/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Send code to confirm' }));
    await userEvent.click(screen.getAllByRole('textbox').find((el) => el.getAttribute('inputmode') === 'numeric')!);
    await userEvent.paste('802291');
    await screen.findByText('Confirmed, thank you');
    expect(api.calls('POST /vacancy-confirm/vtok')[0]!.body).toEqual({ otpRequestId: 'vreq', code: '802291', acceptBelowMinimum: true });
  });

  it('item 19 (3 Dec 2026): "Details are wrong" sends the owner\'s note to the agent, without confirming', async () => {
    const api = mockApi({
      'GET /vacancy-confirm/vtok': { ...details, belowLegalMinimum: false, legalMinimumPaise: null },
      'POST /vacancy-confirm/vtok/details-wrong': { reported: true, agentTold: true },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Details are wrong' }));
    await userEvent.type(screen.getByLabelText('What is wrong? (optional)'), 'Salary should be 18,000');
    await userEvent.click(screen.getByRole('button', { name: 'Tell my agent' }));
    expect(await screen.findByText(/Your Laboura agent will call you to correct it/)).toBeInTheDocument();
    expect(api.calls('POST /vacancy-confirm/vtok/details-wrong')[0]!.body).toEqual({ note: 'Salary should be 18,000' });
    expect(api.calls('POST /vacancy-confirm/vtok')).toHaveLength(0);
  });

  it('no below-minimum line when the salary is legal', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': { ...details, belowLegalMinimum: false, legalMinimumPaise: null } });
    render();
    await screen.findByRole('heading', { name: 'Confirm your vacancy · Sri Sai Bakery' });
    expect(screen.queryByText(/below the legal minimum/)).not.toBeInTheDocument();
  });

  it('17 Nov: a business shift shows its name and times; older free text shows as written', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': { ...details, shift: 'Morning 07:00–15:00' } });
    render();
    expect(await screen.findByText('Morning 07:00–15:00')).toBeInTheDocument();
    expect(screen.queryByText('any shift')).not.toBeInTheDocument();
  });


  it('shows the vacancy (job, people, salary, shift, start date, business); one button sends the code and typing it confirms (rev 193)', async () => {
    const api = mockApi({
      'GET /vacancy-confirm/vtok': details,
      'POST /vacancy-confirm/vtok/send-otp': { requestId: 'vreq', otpRequestId: 'vreq', phone: '******4321' },
      'POST /vacancy-confirm/vtok': { vacancyCode: 'VC-00031', status: 'open', confirmedAt: '2026-11-16T07:10:00Z' },
    });
    render();
    expect(await screen.findByRole('heading', { name: 'Confirm your vacancy · Sri Sai Bakery' })).toBeInTheDocument();
    expect(screen.getByText('Baker')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText(/₹15,000–18,000/)).toBeInTheDocument();
    expect(screen.getByText('day shift')).toBeInTheDocument();
    expect(screen.getByText('Fri, 20 Nov')).toBeInTheDocument();
    expect(screen.getByText('This link works until 18 Nov, 12:40 PM.')).toBeInTheDocument();
    // One button: no separate "Confirm vacancy" button before or after the code.
    expect(screen.queryByRole('button', { name: 'Confirm vacancy' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send code to confirm' }));
    expect(screen.queryByRole('button', { name: 'Confirm vacancy' })).not.toBeInTheDocument();
    expect(api.calls('POST /vacancy-confirm/vtok')).toHaveLength(0);
    await userEvent.click(screen.getAllByRole('textbox').find((el) => el.getAttribute('inputmode') === 'numeric')!);
    await userEvent.paste('802291');
    await screen.findByText('Confirmed, thank you');
    expect(api.calls('POST /vacancy-confirm/vtok')).toHaveLength(1);
    expect(api.calls('POST /vacancy-confirm/vtok')[0]!.body).toEqual({ otpRequestId: 'vreq', code: '802291' });
    expect(await screen.findByText('Confirmed, thank you')).toBeInTheDocument();
    expect(screen.getByText("We'll start finding 2 people for Baker. Your Laboura agent will be in touch.")).toBeInTheDocument();
  });

  it('a wrong code keeps the page and says so in the reader’s words', async () => {
    mockApi({
      'GET /vacancy-confirm/vtok': details,
      'POST /vacancy-confirm/vtok/send-otp': { requestId: 'vreq', phone: '******4321' },
      'POST /vacancy-confirm/vtok': apiError(400, 'Wrong or expired code'),
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Send code to confirm' }));
    await userEvent.click(screen.getAllByRole('textbox').find((el) => el.getAttribute('inputmode') === 'numeric')!);
    await userEvent.paste('111111');
    expect(await screen.findByText(/That code is wrong or has run out/)).toBeInTheDocument();
    expect(screen.queryByText('Confirmed, thank you')).not.toBeInTheDocument();
  });

  it('a vacancy already confirmed (by code on the visit) says so, with no button', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': { ...details, status: 'open' } });
    render();
    expect(await screen.findByText('This vacancy is already confirmed. Thank you.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send code to confirm' })).not.toBeInTheDocument();
  });

  it('opening the used link again explains it', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': apiError(400, 'Public link has already been used') });
    render();
    expect(await screen.findByText(/This link has already been used/)).toBeInTheDocument();
  });

  it('explains an expired link', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': apiError(400, 'Public link has expired') });
    render();
    expect(await screen.findByText(/This link has expired/)).toBeInTheDocument();
  });

  it('is in English even when an old link says Kannada (rev 193)', async () => {
    mockApi({ 'GET /vacancy-confirm/vtok': { ...details, preferredLanguage: 'kn' } });
    render();
    expect(await screen.findByRole('heading', { name: 'Confirm your vacancy · Sri Sai Bakery' })).toBeInTheDocument();
  });
});
