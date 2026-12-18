import { HttpException } from '@nestjs/common';
import { BusinessVerificationService } from './business-verification.service';
import { TL_OWN_BUSINESS_MESSAGE, teamLeadOnboardedHimself } from './business-check-route';

// The Team Lead owns the business's team in both cases below; the rule under test is the extra one.
jest.mock('../../common/rbac/own-team', () => ({
  ...jest.requireActual('../../common/rbac/own-team'),
  OwnTeam: class {
    ownsBusiness() {
      return Promise.resolve(true);
    }
  },
}));

/** Owner decision 5 Dec 2026 (AGENTS.md §7): a Team Lead cannot approve a business he onboarded himself. */
describe('a Team Lead approving a business (owner decision 5 Dec 2026)', () => {
  const actors: Record<string, { id: string; role: string; status: string; lockedByStaffId: null; lockedUntil: null }> = {
    tl: { id: 'tl1', role: 'team_lead', status: 'active', lockedByStaffId: null, lockedUntil: null },
    mgr: { id: 'mgr1', role: 'manager', status: 'active', lockedByStaffId: null, lockedUntil: null },
    ceo: { id: 'ceo1', role: 'ceo', status: 'active', lockedByStaffId: null, lockedUntil: null },
  };
  const own = { id: 'b-own', accountAgentId: 'tl1', leadCreatedByStaffId: 'tl1', verificationStatus: 'pending_tl_check' };
  const theirs = { id: 'b-their', accountAgentId: 'agent1', leadCreatedByStaffId: 'agent1', verificationStatus: 'pending_tl_check' };

  function service(actorKey: string, business: typeof own) {
    // After the Team Lead rule passes, the approval goes on to its other checks. The stop below
    // (the signed agreement's read, the one check left since 18 Dec 2026) proves it got past the
    // rule; a refused call never reaches it.
    let reachedLaterChecks = false;
    const prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue(actors[actorKey]) },
      business: { findUnique: jest.fn().mockResolvedValue(business) },
      businessAgreement: {
        findFirst: jest.fn(() => {
          reachedLaterChecks = true;
          throw new Error('STOP_AFTER_RULE');
        }),
      },
    };
    const clock = { now: () => new Date('2026-12-05T10:00:00Z') };
    const svc = new BusinessVerificationService(prisma as never, {} as never, {} as never, {} as never, clock as never);
    return { svc, reached: () => reachedLaterChecks };
  }

  it('is refused on a business he onboarded himself, in plain words', async () => {
    const { svc, reached } = service('tl', own);
    const err = await svc.approve('b-own', 'tl1').catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(403);
    expect(JSON.stringify(err.getResponse())).toContain(TL_OWN_BUSINESS_MESSAGE);
    expect(reached()).toBe(false);
  });

  it('is refused whatever state the business is in (the rule comes before the status check)', async () => {
    const { svc } = service('tl', { ...own, verificationStatus: 'verified' });
    const err = await svc.approve('b-own', 'tl1').catch((e) => e);
    expect(err.getStatus()).toBe(403);
    expect(JSON.stringify(err.getResponse())).toContain('TEAM_LEAD_OWN_BUSINESS');
  });

  it('is allowed on another agent\'s business (the rule lets it through to the usual checks)', async () => {
    const { svc, reached } = service('tl', theirs);
    await expect(svc.approve('b-their', 'tl1')).rejects.toThrow('STOP_AFTER_RULE');
    expect(reached()).toBe(true);
  });

  it('leaves the Manager and the CEO paths unchanged', async () => {
    for (const key of ['mgr', 'ceo']) {
      const { svc, reached } = service(key, own);
      await expect(svc.approve('b-own', actors[key].id)).rejects.toThrow('STOP_AFTER_RULE');
      expect(reached()).toBe(true);
    }
  });

  it('teamLeadOnboardedHimself follows the route\'s onboarder: the account agent, else the lead creator', () => {
    const tl = { id: 'tl1', role: 'team_lead' };
    expect(teamLeadOnboardedHimself({ accountAgentId: 'tl1' }, tl)).toBe(true);
    expect(teamLeadOnboardedHimself({ accountAgentId: null, leadCreatedByStaffId: 'tl1' }, tl)).toBe(true);
    // He created the lead but an agent of his team is the account agent: the agent onboarded it, so he decides.
    expect(teamLeadOnboardedHimself({ accountAgentId: 'agent1', leadCreatedByStaffId: 'tl1' }, tl)).toBe(false);
    expect(teamLeadOnboardedHimself({ accountAgentId: 'tl1' }, { id: 'tl1', role: 'manager' })).toBe(false);
  });
});
