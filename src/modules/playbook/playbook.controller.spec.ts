import { PlaybookController } from './playbook.controller';
import { PricingService } from '../pricing/pricing.service';

const policy = {
  activationFeePaise: 49_900,
  placementFeePercent: 15,
  gstPercent: 0,
  referralPayoutPaise: 15_000,
  jobSeekerGuaranteeDays: 30,
  offerReplyHours: 48,
  firstHireFeePaise: 49_900,
  firstHireRefundDays: 15,
  firstHireRefundTurnDowns: 2,
  replacementWindowDays: 60,
  claimReportDays: 7,
  noBypassMonths: 12,
};

function req(role: string) {
  return { user: { sub: 'staff-1', role } } as never;
}

/**
 * QA BUG-MGR-01 (14 Dec 2026): GET /playbook must never hand a money-blind role (the Manager, the
 * Quality Auditor) a rupee figure — the money-visibility interceptor would otherwise turn it into
 * the literal "₹ (hidden)" inside these scripts. A role that sees money still gets the real prices.
 */
describe('PlaybookController', () => {
  const pricing = { current: () => Promise.resolve(policy) } as unknown as PricingService;
  const controller = new PlaybookController(pricing);

  it('hides every rupee figure for a Manager', async () => {
    const book = await controller.get(req('manager'));
    const text = JSON.stringify(book);
    expect(text).not.toContain('₹');
    expect(text).not.toContain('(hidden)');
  });

  it('hides every rupee figure for the Quality Auditor too (also money-blind)', async () => {
    const book = await controller.get(req('quality_auditor'));
    expect(JSON.stringify(book)).not.toContain('₹');
  });

  it('still shows the real prices to a call agent', async () => {
    const book = await controller.get(req('call_agent'));
    expect(JSON.stringify(book)).toContain('₹499');
  });

  it('still shows the real prices to the CEO', async () => {
    const book = await controller.get(req('ceo'));
    expect(JSON.stringify(book)).toContain('₹499');
  });
});
