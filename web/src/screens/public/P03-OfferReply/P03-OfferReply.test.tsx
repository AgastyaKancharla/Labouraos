import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen } from '../../../test/utils';
import OfferReply from './index';

const offer = {
  firstName: 'Ramesh', job: 'Electrician', area: 'HSR Layout', salaryMinPaise: 1600000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly',
  shift: 'day', slotStartsAt: '2026-11-10T05:00:00Z', slotEndsAt: '2026-11-10T12:30:00Z', replyDueAt: '2026-11-12T04:45:00Z',
  awaitingReply: true, belowGuaranteeFloor: false, language: 'hi',
};
const render = () => renderScreen(<OfferReply />, { portal: 'public', path: '/p/offer/otok', route: '/p/offer/:token' });

describe('P03-OfferReply / P03b-OfferYes', () => {
  it('17 Nov: a business shift shows its name and times, never "any shift"', async () => {
    mockApi({ 'GET /interviews/reply/otok': { ...offer, shift: 'Night 22:00–06:00' } });
    render();
    expect(await screen.findByText('Night 22:00–06:00')).toBeInTheDocument();
    expect(screen.queryByText('any shift')).not.toBeInTheDocument();
  });


  it('shows the offer without the business, and after Yes shows the booking', async () => {
    const api = mockApi({
      'GET /interviews/reply/otok': offer,
      'POST /interviews/reply/otok': {
        status: 'confirmed',
        booked: { businessName: 'Sri Sai Hotel', address: '27th Main', area: 'HSR Layout Sector 2', slotStartsAt: offer.slotStartsAt, slotEndsAt: offer.slotEndsAt, contactPerson: 'Mr. Prakash' },
      },
    });
    render();
    // An offer whose record says Hindi is shown in English (rev 193).
    expect(await screen.findByRole('heading', { name: 'A job offer for you, Ramesh' })).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(screen.getByText('Electrician')).toBeInTheDocument();
    expect(screen.getByText('₹16,000–18,000 a month')).toBeInTheDocument();
    expect(screen.getByText(/uses up your 30-day guarantee/)).toBeInTheDocument();
    expect(screen.queryByText('Sri Sai Hotel')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: "Yes, I'll go" }));
    expect(api.calls('POST /interviews/reply/otok')[0]!.body).toEqual({ answer: 'yes' });
    expect(await screen.findByText("You're booked, Ramesh")).toBeInTheDocument();
    expect(screen.getByText('Sri Sai Hotel')).toBeInTheDocument();
    expect(screen.getByText('Mr. Prakash')).toBeInTheDocument();
    expect(screen.getByText(/Did they offer you the job\?/)).toBeInTheDocument();
  });

  it('4 Dec 2026: a Yes after the interview time has passed confirms nothing and says we will call with a new time', async () => {
    const api = mockApi({ 'GET /interviews/reply/otok': offer, 'POST /interviews/reply/otok': { id: 'iv', status: 'offered', timePassed: true } });
    render();
    await userEvent.click(await screen.findByRole('button', { name: "Yes, I'll go" }));
    expect(api.calls('POST /interviews/reply/otok')[0]!.body).toEqual({ answer: 'yes' });
    expect(await screen.findByTestId('time-passed')).toHaveTextContent("This interview time has passed. We'll call you with a new time.");
    expect(screen.queryByText(/You're booked/)).not.toBeInTheDocument();
  });

  it('4 Dec 2026: opening the link again after such a Yes shows the same words', async () => {
    mockApi({ 'GET /interviews/reply/otok': { ...offer, awaitingReply: false, needsNewTime: true } });
    render();
    expect(await screen.findByTestId('time-passed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Yes, I'll go" })).not.toBeInTheDocument();
  });

  it('asks before a No that ends the guarantee', async () => {
    const api = mockApi({ 'GET /interviews/reply/otok': { ...offer, language: null }, 'POST /interviews/reply/otok': { status: 'declined' } });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'No' }));
    expect(screen.getByText(/Saying no ends your 30-day guarantee/)).toBeInTheDocument();
    expect(api.calls('POST /interviews/reply/otok')).toHaveLength(0);
    await userEvent.click(screen.getAllByRole('button', { name: 'No' })[0]!);
    expect(api.calls('POST /interviews/reply/otok')[0]!.body).toEqual({ answer: 'no' });
    expect(await screen.findByText('Thank you for letting us know')).toBeInTheDocument();
  });

  it('says a below-minimum offer can be refused without losing the guarantee', async () => {
    mockApi({ 'GET /interviews/reply/otok': { ...offer, language: null, belowGuaranteeFloor: true } });
    render();
    expect(await screen.findByText(/saying no doesn't affect your guarantee/)).toBeInTheDocument();
  });

  // 4 Dec (live test): "Please reply by Sun, 6 Dec, 11:05 AM" for an interview that day at 12:00 PM.
  it('an interview before the 48 hours end asks for the reply before the interview; the 48-hour rule stays', async () => {
    mockApi({
      'GET /interviews/reply/otok': {
        ...offer, language: null, slotStartsAt: '2026-12-04T06:30:00Z', slotEndsAt: '2026-12-04T07:30:00Z', replyDueAt: '2026-12-06T05:35:00Z', replyHours: 48,
      },
    });
    render();
    expect(await screen.findByText(/Please reply before your interview \(Fri, 4 Dec, 12:00 PM\)\./)).toBeInTheDocument();
    expect(screen.getByText(/Saying no or not replying within 48 hours uses up your 30-day guarantee\./)).toBeInTheDocument();
    expect(screen.queryByText(/Please reply by/)).not.toBeInTheDocument();
    expect(screen.queryByText(/6 Dec/)).not.toBeInTheDocument();
  });

  it('an interview after the 48 hours keeps "Please reply by" the deadline', async () => {
    mockApi({
      'GET /interviews/reply/otok': {
        ...offer, language: null, slotStartsAt: '2026-12-08T05:00:00Z', slotEndsAt: '2026-12-08T12:30:00Z', replyDueAt: '2026-12-06T05:35:00Z', replyHours: 48,
      },
    });
    render();
    expect(await screen.findByText(/Please reply by Sun, 6 Dec, 11:05 AM\./)).toBeInTheDocument();
    expect(screen.getByText(/within 48 hours uses up your 30-day guarantee/)).toBeInTheDocument();
    expect(screen.queryByText(/before your interview/)).not.toBeInTheDocument();
  });

  it('explains a used link', async () => {
    mockApi({ 'GET /interviews/reply/otok': apiError(400, 'Consent link has already been used') });
    render();
    expect(await screen.findByText(/already been used/)).toBeInTheDocument();
  });
});
