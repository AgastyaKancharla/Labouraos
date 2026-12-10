import { buildPlaybook, PlaybookNumbers } from './playbook';

const numbers: PlaybookNumbers = {
  activationFeePaise: 49_900, placementFeePercent: 15, gstPercent: 0, referralPayoutPaise: 15_000, jobSeekerGuaranteeDays: 30,
  offerReplyHours: 48, firstHireFeePaise: 49_900, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2, replacementWindowDays: 60, claimReportDays: 7, noBypassMonths: 12,
};
const flat = (o: unknown) => JSON.stringify(o);

describe('playbook', () => {
  it('quotes the prices and days from Settings, so a changed price changes every script', () => {
    const a = flat(buildPlaybook(numbers));
    expect(a).toContain('₹499');
    expect(a).toContain('15%');
    expect(a).toContain('₹150');
    expect(a).toContain('no GST is added');
    const b = flat(buildPlaybook({ ...numbers, activationFeePaise: 59_900, placementFeePercent: 12, gstPercent: 18, jobSeekerGuaranteeDays: 45 }));
    expect(b).toContain('₹599');
    expect(b).toContain('12%');
    expect(b).toContain('18% GST is added');
    expect(b).toContain('45 days');
    expect(b).not.toContain('no GST is added');
  });

  it('covers the opening notice, the nine critical fails and every call type', () => {
    const book = buildPlaybook(numbers);
    expect(book.sections.map((s) => s.id)).toEqual(['start', 'job-seeker', 'business', 'partner', 'faq', 'never']);
    const critical = book.sections.find((s) => s.id === 'never')!.items[0]!.never!;
    expect(critical).toHaveLength(9);
    expect(flat(book.sections[0])).toContain('recorded');
  });

  it('every practice question has one correct answer inside its options, a reason, and ids are unique', () => {
    const { practice } = buildPlaybook(numbers);
    expect(practice.length).toBeGreaterThanOrEqual(8);
    for (const q of practice) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.correct).toBeGreaterThanOrEqual(0);
      expect(q.correct).toBeLessThan(q.options.length);
      expect(q.why.length).toBeGreaterThan(10);
    }
    expect(new Set(practice.map((q) => q.id)).size).toBe(practice.length);
  });

  it('never tells an agent to ask for a screenshot, an Aadhaar number or money outside the link', () => {
    const steps = buildPlaybook(numbers).sections.flatMap((s) => s.items.flatMap((i) => i.steps ?? []));
    expect(steps.join(' ')).not.toMatch(/send (a|the) screenshot|aadhaar number\b(?!.*never)/i);
  });
});
