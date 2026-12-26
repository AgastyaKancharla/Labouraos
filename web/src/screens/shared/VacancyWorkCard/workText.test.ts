import { describe, expect, it } from 'vitest';
import { markChip, openingsText, paymentWords, payText, removedText, triesText, vacancyFacts, wantsVsJob } from './workText';
import type { WorkVacancy } from './types';

const NOW = new Date('2026-12-26T09:00:00Z'); // 2:30 PM in India
const label = { weeklyOff: (d: string) => d, extras: (xs: string[]) => xs.join(', ') };
const job = (over: Partial<WorkVacancy> = {}): WorkVacancy => ({
  id: 'v1', code: 'VC-00007', trade: 'Cook', roleTitle: null, business: { id: 'b1', code: 'BZ-00001', name: 'Sri Sai Hotel' }, area: 'Jayanagar', pincode: '560041',
  salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'morning', openings: 4, ...over,
});

describe('work card wording', () => {
  it('pay is shown as a range with the period', () => {
    expect(payText(1500000, 1800000, 'monthly')).toBe('₹15,000–₹18,000 a month');
    expect(payText(70000, 70000, 'daily')).toBe('₹700 a day');
    expect(payText(null, null, null)).toBe('Pay not set');
  });

  it('puts what he wants beside what the job pays', () => {
    expect(wantsVsJob({ minSalaryPaise: 1000000, maxSalaryPaise: 1200000, salaryPeriod: 'monthly' }, job())).toBe('Wants ₹10,000–₹12,000 a month · this job pays ₹15,000–₹18,000 a month');
    expect(wantsVsJob({ minSalaryPaise: 0, maxSalaryPaise: 0, salaryPeriod: null }, job())).toContain('Wants pay not asked');
  });

  it('says how many times we tried and when, in 12-hour India time', () => {
    expect(triesText(null, NOW)).toBeNull();
    expect(triesText({ count: 0, days: 0, lastAt: null, hardToReach: false }, NOW)).toBeNull();
    expect(triesText({ count: 2, days: 1, lastAt: '2026-12-26T06:10:00Z', hardToReach: false }, NOW)).toBe('Tried 2 times, last today 11:40 AM');
    expect(triesText({ count: 1, days: 1, lastAt: '2026-12-24T10:40:00Z', hardToReach: false }, NOW)).toBe('Tried 1 time, last 24 Dec 4:10 PM');
  });

  it('openings: wanted, filled, left', () => {
    expect(openingsText({ openings: 4, wanted: 4, filled: 0, left: 4 })).toBe('4 wanted, 0 filled, 4 left');
    expect(openingsText({ openings: 3 })).toBe('3 wanted');
  });

  it('payment is in words, never a rupee figure; "not recorded" when the server said nothing', () => {
    expect(paymentWords(job())).toBe('Payment not recorded');
    const pay = { paid: true, paidCount: 1, vacancyCount: 1, paidVacancies: 1, notPaidVacancies: 0, vacancies: [{ id: 'v1', code: 'VC-00007', trade: 'Cook', needs: 4, paid: true, words: 'Paid for 1 of 4 people · 3 not paid yet' }] };
    expect(paymentWords(job({ businessPayment: pay }))).toBe('Paid for 1 of 4 people · 3 not paid yet');
    expect(paymentWords(job({ businessPayment: { ...pay, vacancies: [{ ...pay.vacancies[0]!, words: undefined }] } }))).toBe('Paid');
    expect(paymentWords(job({ businessPayment: { ...pay, vacancies: [{ ...pay.vacancies[0]!, words: undefined, paid: false }] } }))).toBe('Not paid');
    for (const w of [paymentWords(job()), paymentWords(job({ businessPayment: pay }))]) expect(w).not.toMatch(/₹|paise|amount/i);
  });

  it('the live result chips: only Interested and Call back are shown on a person', () => {
    expect(markChip({ kind: 'interested', callBackAt: null })).toBe('Interested');
    expect(markChip({ kind: 'call_back', callBackAt: '2026-12-27T05:00:00Z' })).toBe('Call back 27 Dec 10:30 AM');
    expect(markChip({ kind: 'not_for_job', callBackAt: null })).toBeNull();
  });

  it('removed rows say who, why and until when', () => {
    expect(removedText({ kind: 'not_for_job', reason: 'too_far', note: null, untilDate: null, at: '2026-12-26T06:00:00Z', by: 'Deepa' })).toBe('Not for this job: too far · by Deepa, 26 Dec');
    expect(removedText({ kind: 'not_looking', reason: 'got_job', note: null, untilDate: '2027-01-03T00:00:00.000Z', at: '2026-12-26T06:00:00Z', by: null })).toBe('Not looking now: got a job · until 3 Jan · 26 Dec');
  });

  it('the vacancy facts: pay, shift and hours, weekly off, food and stay, who is wanted, interview, days open', () => {
    const facts = vacancyFacts(job({ shiftStartTime: '07:00', shiftEndTime: '15:00', weeklyOff: 'tuesday', extras: ['food', 'accommodation'], genderRequirement: 'male', ageMin: 20, ageMax: 40, experienceRequiredYears: 2, interviewType: 'walk_in', daysOpen: 3 }), label);
    expect(facts).toEqual([
      '₹15,000–₹18,000 a month', 'morning shift 7:00 AM – 3:00 PM', 'Weekly off tuesday', 'food, accommodation', 'Men only · Age 20–40 · 2+ yrs experience', 'Walk-in interview', 'Open 3 days',
    ]);
    expect(vacancyFacts(job({ daysOpen: 0 }), label).at(-1)).toBe('Opened today');
    expect(vacancyFacts(job({ experienceRequiredYears: 0 }), label)).toContain('Fresher is fine');
  });
});
