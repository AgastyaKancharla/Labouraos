import { journeyPlan, journeyStepLabel, JourneyFacts } from './business-journey.rules';

const base: JourneyFacts = {
  signed: false, proofsRequired: false, proofsDone: false, vacanciesPending: 0, vacanciesConfirmedInJourney: 0,
  payRequired: true, paid: false, paidInJourney: false, doneBefore: false,
};

describe('one-link business journey: which step', () => {
  it('shows only the steps the business needs: sign and pay', () => {
    const plan = journeyPlan(base);
    expect(plan.steps.map((s) => s.key)).toEqual(['sign', 'pay']);
    expect(plan).toMatchObject({ current: 'sign', index: 1, total: 2 });
  });

  it('adds the proofs step only for a small business and the vacancy step only when some wait', () => {
    const plan = journeyPlan({ ...base, signed: true, proofsRequired: true, vacanciesPending: 2 });
    expect(plan.steps.map((s) => s.key)).toEqual(['sign', 'proofs', 'vacancies', 'pay']);
    expect(plan).toMatchObject({ current: 'proofs', index: 2, total: 4 });
  });

  it('moves on step by step and resumes at the first one not done', () => {
    const f = { ...base, signed: true, proofsRequired: true, proofsDone: true, vacanciesPending: 1 };
    expect(journeyPlan(f)).toMatchObject({ current: 'vacancies', index: 3, total: 4 });
    expect(journeyPlan({ ...f, vacanciesPending: 0, vacanciesConfirmedInJourney: 1 })).toMatchObject({ current: 'pay', index: 4, total: 4 });
  });

  it('asks no ₹499 when the business is not asked or already paid before the journey', () => {
    expect(journeyPlan({ ...base, signed: true, payRequired: false }).current).toBe('done');
    expect(journeyPlan({ ...base, signed: true, paid: true }).steps.map((s) => s.key)).toEqual(['sign']);
  });

  it('has no pay step on the "15% at selection" plan: nothing is paid now (payRequired is false for it)', () => {
    const plan = journeyPlan({ ...base, signed: false, payRequired: false });
    expect(plan.steps.map((s) => s.key)).toEqual(['sign']);
    expect(journeyPlan({ ...base, signed: true, payRequired: false })).toMatchObject({ current: 'done', total: 1 });
  });

  it('keeps the pay step counted after it is paid in the journey, and is done when everything is', () => {
    const plan = journeyPlan({ ...base, signed: true, paid: true, paidInJourney: true });
    expect(plan.steps.map((s) => s.key)).toEqual(['sign', 'pay']);
    expect(plan).toMatchObject({ current: 'done', index: 2, total: 2 });
  });

  it('stays done once done, even if a vacancy is added later', () => {
    const plan = journeyPlan({ ...base, signed: true, paid: true, paidInJourney: true, vacanciesPending: 1, doneBefore: true });
    expect(plan.current).toBe('done');
  });

  it('words the step for the agent', () => {
    expect(journeyStepLabel('pay', '₹499')).toBe('Pay ₹499');
    expect(journeyStepLabel('vacancies', '₹499')).toBe('Confirm vacancies');
  });
});
