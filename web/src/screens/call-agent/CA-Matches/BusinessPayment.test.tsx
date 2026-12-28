import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import Matches from './LegacyMatches';
import { BusinessPaymentBlock, type BusinessPayment } from './BusinessPayment';

const v = (n: number, paid: boolean, amountPaise?: number) => ({ id: `v${n}`, code: `VC-0001${n}`, trade: 'Store helper', needs: 2, paid, ...(amountPaise !== undefined ? { amountPaise } : {}) });
const pay = (over: Partial<BusinessPayment> = {}): BusinessPayment => ({
  paid: true, paidCount: 1, paidAmountPaise: 49900, vacancyCount: 2, paidVacancies: 1, notPaidVacancies: 1, vacancies: [v(4, true, 49900), v(5, false)], ...over,
});

describe('Business payment on top of a job (owner, 23 Dec 2026)', () => {
  it('paid: green words, how many payments and how much, each vacancy with its own state', () => {
    render(<BusinessPaymentBlock pay={pay()} currentId="v4" />);
    const block = screen.getByTestId('business-payment');
    expect(within(block).getByText('Business paid')).toHaveClass('mt-good');
    expect(block).toHaveTextContent('1 payment · ₹499');
    expect(block).toHaveTextContent('Vacancies: 1 paid, 1 not paid');
    const [a, b] = screen.getAllByTestId('business-vacancy');
    expect(a).toHaveTextContent('VC-00014 Store helper · needs 2');
    expect(a).toHaveTextContent('Paid ₹499');
    expect(a).toHaveClass('mt-pay__this');
    expect(b).toHaveTextContent('Not paid yet');
    expect(within(b).getByText('Not paid yet')).toHaveClass('mt-warn');
  });

  it('not paid: amber words; "pays when selected" when nothing is due before a hire', () => {
    const { rerender } = render(<BusinessPaymentBlock pay={pay({ paid: false, paidCount: 0, paidAmountPaise: 0, vacancyCount: 1, paidVacancies: 0, notPaidVacancies: 1, vacancies: [v(4, false)] })} />);
    expect(screen.getByText('Business not paid yet')).toHaveClass('mt-warn');
    expect(screen.queryByText(/payment/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pays when/)).not.toBeInTheDocument();
    rerender(<BusinessPaymentBlock pay={pay({ paid: false, paysAtSelection: true, paidCount: 0, vacancyCount: 1, paidVacancies: 0, notPaidVacancies: 1, vacancies: [v(4, false)] })} />);
    expect(screen.getByText('Pays when a person is selected')).toBeInTheDocument();
  });

  it('no business total or amounts when the server sends none (Team Lead, agent) or no money at all (Manager)', () => {
    render(<BusinessPaymentBlock pay={pay({ paidAmountPaise: undefined, vacancies: [v(4, true), v(5, false)] })} />);
    const block = screen.getByTestId('business-payment');
    expect(block).toHaveTextContent('1 payment');
    expect(block).not.toHaveTextContent('₹');
    expect(screen.getAllByTestId('business-vacancy')[0]).toHaveTextContent('Paid');
  });

  it('shows three vacancies and collapses the rest into "+N more"', () => {
    const many = [v(1, true, 49900), v(2, false), v(3, false), v(4, false), v(5, true, 250000)];
    render(<BusinessPaymentBlock pay={pay({ paidCount: 2, vacancyCount: 5, paidVacancies: 2, notPaidVacancies: 3, vacancies: many })} />);
    expect(screen.getAllByTestId('business-vacancy')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '+2 more' }));
    expect(screen.getAllByTestId('business-vacancy')).toHaveLength(5);
    expect(screen.getByText('Paid ₹2,500')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(screen.getAllByTestId('business-vacancy')).toHaveLength(3);
  });

  it('an older server with no field shows nothing', () => {
    const { container } = render(<BusinessPaymentBlock pay={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is on top of every job in Today's matches and on every by-vacancy card", async () => {
    const job = {
      id: 'v4', code: 'VC-00014', trade: 'Store helper', roleTitle: null, business: { id: 'b1', code: 'BZ-00008', name: 'Sri Guru Raghavendra Stores' }, area: 'Basavanagudi', pincode: '560004',
      salaryMinPaise: 1200000, salaryMaxPaise: 1400000, salaryPeriod: 'monthly', shift: 'day', openings: 2, readiness: { key: 'ready', label: 'Ready', next: 'Show candidates' }, createdAt: '2026-12-19T08:00:00Z',
      businessPayment: pay(),
    };
    mockApi({
      'GET /matches/today': { updatedAt: '2026-12-23T05:00:00Z', perJob: 3, summary: { jobs: 1, people: 0, paid: 0, notPaid: 0, bookable: 0, jobsWithNobody: 0 }, page: 1, pageSize: 50, total: 1, rows: [{ ...job, people: [], total: 0, bookableCount: 0, notPaidCount: 0, moreCount: 0 }], noneFit: [] },
      'GET /matches/vacancies': { page: 1, pageSize: 50, total: 1, rows: [{ ...job, fitCount: 0, readyCount: 0, bookableCount: 0 }] },
    });
    signInAs('ceo');
    renderScreen(<Matches />, { portal: 'ceo', path: '/ceo/matches' });
    const today = await screen.findByLabelText('Store helper at Sri Guru Raghavendra Stores');
    expect(within(today).getByTestId('business-payment')).toHaveTextContent('Business paid');
    // The payment block comes before the job's heading line.
    expect(today.firstElementChild).toBe(within(today).getByTestId('business-payment'));
    const card = await screen.findByTestId('match-card');
    expect(within(card).getByTestId('business-payment')).toHaveTextContent('Paid ₹499');
  });
});
