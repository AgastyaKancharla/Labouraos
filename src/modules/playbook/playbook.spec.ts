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

  // Job seeker terms 7.1 and 8.4 (REFUND_FORFEITING_HIT_REASONS): saying no to a suitable offer is a hit AND ends the refund.
  it('says that a no to a suitable offer ends the refund, wherever it says it is a hit', () => {
    const book = buildPlaybook(numbers);
    const item = (section: string, id: string) => flat(book.sections.find((s) => s.id === section)!.items.find((i) => i.id === id));
    expect(item('job-seeker', 'js-offer')).toContain('ends his refund');
    expect(item('faq', 'faq-salary')).toContain('ends his refund');
    expect(item('faq', 'faq-salary')).toContain('never a hit');
    const p5 = book.practice.find((q) => q.id === 'p5')!;
    expect(p5.options[p5.correct]).toContain('ends his refund');
    expect(flat(book)).not.toContain('pause the profile');
  });

  // QA BUG-MGR-01 (14 Dec 2026): a Manager's answer goes through the money-visibility interceptor,
  // which replaces every rupee amount with the literal text "₹ (hidden)". Built with showAmounts
  // false (as the controller does for a Manager), the playbook must never embed a rupee figure in
  // the first place, so that substitution has nothing to do and nothing reads "₹ (hidden)".
  it('reads naturally with no rupee figure at all when built for a money-blind role (showAmounts false)', () => {
    const book = buildPlaybook(numbers, false);
    const text = flat(book);
    expect(text).not.toContain('₹');
    expect(text).not.toContain('(hidden)');
    const steps = book.sections.flatMap((s) => s.items.flatMap((i) => i.steps ?? []));
    expect(steps).toContain("Pay the registration fee by Laboura's link only.");
    const scamAnswer = book.sections.find((s) => s.id === 'faq')!.items.find((i) => i.id === 'faq-scam')!.answer!;
    expect(scamAnswer).toMatch(/^The registration fee is paid only by Laboura's own link/);
    const payoutAnswer = book.sections.find((s) => s.id === 'partner')!.items.find((i) => i.id === 'partner-payout')!.answer!;
    expect(payoutAnswer).toMatch(/^The referral payout is paid when/);
  });

  it('still quotes the real prices when built for a role that sees money (showAmounts true, the default)', () => {
    const text = flat(buildPlaybook(numbers));
    expect(text).toContain('₹499');
    expect(text).toContain('₹150');
    expect(text).not.toContain('(hidden)');
  });
});
