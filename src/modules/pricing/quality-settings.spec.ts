import { BadRequestException } from '@nestjs/common';
import { PricingService } from './pricing.service';
import { SEEDED_PRICING_POLICY } from '../../test-support/seeded-pricing';
import { AUDIT_TYPE_LABELS, QUALITY_SETTING_DEFAULTS, QUALITY_SETTING_RANGES, auditTypeOf, maskPhonesInText, qualitySettingsFrom } from '../screens-team-lead/quality';

/**
 * Audit feedback to agents (9 Dec 2026, plan 4.1 G): the review window, the chat window and the three audit targets
 * are CEO settings (nullable PricingPolicy columns). Null means the default in quality.ts; a new Settings version keeps
 * the ones not changed; out-of-range values are refused.
 */
describe('quality settings in Pricing & policy', () => {
  const create = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'pp-2', ...data }));
  const prisma = {
    pricingPolicy: { findFirst: jest.fn().mockResolvedValue({ ...SEEDED_PRICING_POLICY, qualityTlAuditsPerAgentWeek: 4 }), create },
    staff: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const service = new PricingService(prisma as never, { log: jest.fn() } as never);

  beforeEach(() => create.mockClear());

  it('has the owner defaults: 48 hours to ask for a review, 7 days of chat, targets 2 / 3 / 1', () => {
    expect(QUALITY_SETTING_DEFAULTS).toEqual({ qualityReviewFlagHours: 48, qualityThreadOpenDays: 7, qualityTlAuditsPerAgentWeek: 2, qualityAuditorAuditsPerAgentWeek: 3, qualityManagerAuditsPerAgentMonth: 1 });
    const s = qualitySettingsFrom(null);
    expect(s.reviewFlagHours).toBe(48);
    expect(s.threadOpenDays).toBe(7);
    expect(s.targets).toEqual({ team_lead: { perPerson: 2, period: 'week' }, quality_auditor: { perPerson: 3, period: 'week' }, manager: { perPerson: 1, period: 'month' } });
  });

  it('reads the current policy, and falls back to the default for null, a missing column or a value out of range', () => {
    expect(qualitySettingsFrom({ qualityReviewFlagHours: 24, qualityThreadOpenDays: 3, qualityTlAuditsPerAgentWeek: 5, qualityAuditorAuditsPerAgentWeek: null, qualityManagerAuditsPerAgentMonth: 2 })).toMatchObject({
      reviewFlagHours: 24,
      threadOpenDays: 3,
      targets: { team_lead: { perPerson: 5 }, quality_auditor: { perPerson: 3 }, manager: { perPerson: 2 } },
    });
    expect(qualitySettingsFrom({ qualityReviewFlagHours: 0, qualityThreadOpenDays: 1.5, qualityTlAuditsPerAgentWeek: 999 })).toMatchObject({ reviewFlagHours: 48, threadOpenDays: 7, targets: { team_lead: { perPerson: 2 } } });
  });

  it('a new version keeps the quality settings it was not asked to change, and changes only what was sent', async () => {
    await service.createVersion({ qualityThreadOpenDays: 3 } as never, 'ceo-1');
    const data = create.mock.calls[0]![0].data;
    expect(data).toEqual(expect.objectContaining({ qualityThreadOpenDays: 3, qualityTlAuditsPerAgentWeek: 4 }));
    await service.createVersion({ qualityReviewFlagHours: null } as never, 'ceo-1'); // null clears back to the default
    expect(create.mock.calls[1]![0].data.qualityReviewFlagHours).toBeNull();
  });

  it('refuses a value outside the allowed range', async () => {
    for (const [field, [min, max]] of Object.entries(QUALITY_SETTING_RANGES)) {
      await expect(service.createVersion({ [field]: min - 1 } as never, 'ceo-1')).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.createVersion({ [field]: max + 1 } as never, 'ceo-1')).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.createVersion({ [field]: 1.5 } as never, 'ceo-1')).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(create).not.toHaveBeenCalled();
  });
});

describe('audit types and text masking', () => {
  it('stores the auditor role as the audit type, and only for roles that audit', () => {
    expect(auditTypeOf('team_lead')).toBe('team_lead');
    expect(auditTypeOf('manager')).toBe('manager');
    expect(auditTypeOf('ceo')).toBe('ceo');
    expect(auditTypeOf('quality_auditor')).toBe('quality_auditor');
    for (const role of ['call_agent', 'field_agent', 'finance', 'intern']) expect(auditTypeOf(role)).toBeNull();
    expect(AUDIT_TYPE_LABELS.manager).toBe('Manager spot check');
  });

  it('hides 10 or more digits in free text and keeps the last 4; shorter numbers stay', () => {
    expect(maskPhonesInText('Call him on 9876543210 tomorrow')).toBe('Call him on ******3210 tomorrow');
    expect(maskPhonesInText('number +91 98765 43210 and 98765-43210')).toBe('number ******3210 and ******3210');
    expect(maskPhonesInText('Paid 4 of 12, ref 2345')).toBe('Paid 4 of 12, ref 2345');
    expect(maskPhonesInText(null)).toBeNull();
  });
});
