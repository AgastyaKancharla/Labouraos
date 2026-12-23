import { NotFoundException } from '@nestjs/common';
import { CeoBusinessesService } from './ceo-businesses.service';
import { CeoPlacementsService } from './ceo-placements.service';

/**
 * Stage 1 live test (4 Dec 2026, Sri Sai Tea Stall, ₹499 first hire, PL-00002): the CEO record
 * pages say what happened — the ₹499 counts in what the business paid, a ₹499 first hire has no
 * guarantee, and a vacancy says how many of its openings are filled (fee paid).
 */
const policy = { replacementWindowDays: 60, replacementSearchDays: 15, maxFreeReplacements: 2, maxReplacementRejections: 2, noBypassMonths: 12 };
const pricing = { current: jest.fn().mockResolvedValue(policy) };

describe('C-Business: what the business has paid', () => {
  it('counts the ₹499 first hire, a guarantee added later and every other kind of business money — not only placement fees', async () => {
    const prisma = { business: { findFirst: jest.fn().mockResolvedValue(null) } };
    const service = new CeoBusinessesService(prisma as never, pricing as never);
    await expect(service.businessDetail('BZ-00013')).rejects.toThrow(NotFoundException);
    const include = prisma.business.findFirst.mock.calls[0][0].include as { payments: { where: { type: { in: string[] } } } };
    expect(include.payments.where.type.in).toEqual(expect.arrayContaining(['placement_fee', 'first_hire_fee', 'guarantee_upgrade', 'replacement_upgrade', 'bypass_charge']));
    // Never money out.
    expect(include.payments.where.type.in).not.toContain('refund');
  });
});

describe('C-Vacancy: openings filled', () => {
  it('counts a placement only once its fee is paid and the worker still holds the seat', async () => {
    const prisma = {
      vacancy: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'v1', code: 'VC-00020', status: 'open', tradeSkill: 'Tea maker', roleTitle: null, description: null, headcount: 2,
          salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: 'monthly', belowLegalMinimum: false, ownerToldMinimumWage: false, legalMinimumPaise: null,
          shift: null, workingHours: null, weeklyOff: null, extras: [], locality: null, confirmedAt: null, confirmationMethod: null, confirmedByName: null,
          replacementForPlacementId: null, createdAt: new Date('2026-12-03T06:00:00Z'),
          business: { id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', locality: null }, capturedBy: null,
          candidateIntroductions: [], interviews: [], placements: [{ id: 'pl2', code: 'PL-00002', status: 'confirmed', paidAt: new Date(), jobSeeker: { name: 'R' } }],
        }),
      },
      trade: { findMany: jest.fn().mockResolvedValue([]) },
      jobSeekerTrade: { findMany: jest.fn().mockResolvedValue([]) },
      statusHistory: { findMany: jest.fn().mockResolvedValue([]) },
      placement: { count: jest.fn().mockResolvedValue(1) },
    };
    const service = new CeoBusinessesService(prisma as never, pricing as never);
    const detail = await service.vacancyDetail('v1', new Date('2026-12-04T18:30:00Z'));
    expect(detail).toMatchObject({ headcount: 2, filled: 1 });
    expect(prisma.placement.count).toHaveBeenCalledWith({ where: { vacancyId: 'v1', paidAt: { not: null }, status: { in: ['confirmed', 'active', 'completed'] } } });
  });
});

describe('C-Placement: a ₹499 first hire has no guarantee', () => {
  const placementRow = (firstHirePlan: string | null) => ({
    id: 'pl2', code: 'PL-00002', status: 'confirmed', firstHirePlan, rootPlacementId: null, selectedAt: null, paidAt: null, joinedDate: null,
    agreedSalary: 1800000, placementFee: 49900, gstAmount: 0, salaryUpgradeDifferencePaise: null, invoiceCode: null, guaranteeEndedReason: null,
    dropoutReportedAt: null, joiningWorkerCallId: null, joiningBusinessCallId: null, replacementNumber: 0,
    jobSeeker: { id: 'js14', code: 'JS-00014', name: 'R', referredBy: null }, business: { id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall' },
    vacancy: { id: 'v1', code: 'VC-1', tradeSkill: 'Tea maker', roleTitle: null }, replacementCandidates: [], replacementClaims: [], payments: [], createdBy: null,
  });
  const build = (plan: string | null) => {
    const prisma = {
      placement: { findFirst: jest.fn().mockResolvedValue(placementRow(plan)), findMany: jest.fn().mockResolvedValue([]) },
      statusHistory: { findMany: jest.fn().mockResolvedValue([]) },
      followUpTask: { findMany: jest.fn().mockResolvedValue([]) },
      // The ₹499 first hire's own invoice, listed on the placement (5 Dec 2026).
      payment: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    return new CeoPlacementsService(prisma as never, pricing as never);
  };

  it('says so ("none"); a 15% first hire or any later hire keeps its guarantee', async () => {
    expect((await build('starter').detail('pl2')).guarantee.none).toBe(true);
    expect((await build('guarantee').detail('pl2')).guarantee.none).toBe(false);
    expect((await build(null).detail('pl2')).guarantee.none).toBe(false);
  });
});

describe('Send terms link from the Team Lead / Manager / CEO profile (4 Dec 2026)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ConsentLinkService } = require('../consent/consent-link.service');
  const build = (needsReconsent: boolean) => {
    const prisma = { jobSeeker: { findUnique: jest.fn().mockResolvedValue({ id: 'js1', code: 'JS-00014', city: 'Bengaluru' }) } };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const legal = { status: jest.fn().mockResolvedValue({ needsReconsent, acceptedVersion: '1.2', currentVersion: '1.3' }) };
    const none = {} as never;
    const service = new ConsentLinkService(prisma, none, none, none, none, none, none, audit, none, none, none, legal);
    const createLink = jest.spyOn(service, 'createLink').mockResolvedValue({ success: true, token: 't', linkId: 'l', expiresAt: new Date(), sentBy: 'whatsapp' } as never);
    return { service, createLink, audit };
  };

  it('sends the same link as the agents for someone on older terms, and audits who sent it', async () => {
    const { service, createLink, audit } = build(true);
    await service.sendTermsLinkAsSenior('js1', { id: 'tl-1', role: 'team_lead' }, 'sms');
    expect(createLink).toHaveBeenCalledWith('js1', { channel: 'sms', sentByStaffId: 'tl-1', registrationOnly: true });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'tl-1', action: 'job_seeker.terms_link_sent', entityCode: 'JS-00014' }));
  });

  it('refuses (403) anyone already on the current terms: other links stay with the agents (rev 211)', async () => {
    const { service, createLink, audit } = build(false);
    await expect(service.sendTermsLinkAsSenior('js1', { id: 'ceo-1', role: 'ceo' })).rejects.toMatchObject({ status: 403 });
    expect(createLink).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});
