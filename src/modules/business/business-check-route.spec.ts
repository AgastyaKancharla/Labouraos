import { StaffDirectory, DirectoryRow } from '../notification/staff-directory';
import { businessCheckLabel, businessCheckRoute, businessCheckRoutes, checkWaitsFor, parseCeoOverride } from './business-check-route';

/** Owner decision 5 Dec 2026: who a business's "Team Lead check" waits for. */
describe('businessCheckRoute (owner decision 5 Dec 2026)', () => {
  const row = (id: string, role: string, extra: Partial<DirectoryRow> = {}): DirectoryRow => ({
    id, code: id.toUpperCase(), name: `Name ${id}`, role, status: 'active', reportsToId: null, teamLeadId: null, ...extra,
  });
  const rows: DirectoryRow[] = [
    row('ceo1', 'ceo'),
    row('ceo2', 'ceo'),
    row('mgr', 'manager', { reportsToId: 'ceo1' }),
    row('tl', 'team_lead', { reportsToId: 'mgr' }),
    row('tlGone', 'team_lead', { reportsToId: 'mgr', status: 'deactivated' }),
    row('agent', 'field_agent', { teamLeadId: 'tl' }),
    row('agentLine', 'call_agent', { reportsToId: 'tl' }),
    row('agentOrphan', 'field_agent', { teamLeadId: 'tlGone' }),
    row('agentMgr', 'field_agent', { reportsToId: 'mgr' }),
    row('agentCeo', 'field_agent', { reportsToId: 'ceo1' }),
    row('owner', 'field_agent', { reportsToId: 'ceo2', isOwnerAccount: true }),
    row('tlNoMgr', 'team_lead', { reportsToId: 'ceo1' }),
  ];
  const dir = new StaffDirectory(rows);

  it("an agent with a Team Lead → the Team Lead (teamLeadId or the reporting line)", () => {
    expect(businessCheckRoute({ accountAgentId: 'agent' }, dir)).toMatchObject({ to: 'team_lead', staffId: 'tl', label: "Waiting for the Team Lead's check (Name tl)", onboardedBy: { id: 'agent', role: 'field_agent', ownerAccount: false } });
    expect(businessCheckRoute({ leadCreatedByStaffId: 'agentLine' }, dir)).toMatchObject({ to: 'team_lead', staffId: 'tl' });
  });

  it('the account agent wins over the lead creator (businessOwners)', () => {
    expect(businessCheckRoute({ accountAgentId: 'agentCeo', leadCreatedByStaffId: 'agent' }, dir)).toMatchObject({ to: 'ceo', onboardedBy: { id: 'agentCeo' } });
  });

  it('no Team Lead, reports to a Manager → the Manager; a Team Lead who left is skipped to his Manager', () => {
    expect(businessCheckRoute({ accountAgentId: 'agentMgr' }, dir)).toMatchObject({ to: 'manager', staffId: 'mgr', label: "Waiting for the Manager's check (Name mgr)" });
    expect(businessCheckRoute({ accountAgentId: 'agentOrphan' }, dir)).toMatchObject({ to: 'manager', staffId: 'mgr' });
  });

  it("reports to the CEO, a CEO account, an owner account or nobody → the CEO queue (e.g. Reddy mess BZ-00009)", () => {
    for (const b of [{ accountAgentId: 'agentCeo' }, { leadCreatedByStaffId: 'ceo1' }, { accountAgentId: 'owner' }, {}, { accountAgentId: 'unknown-id' }]) {
      expect(businessCheckRoute(b, dir)).toMatchObject({ to: 'ceo', staffId: null, label: "Waiting for the CEO's check" });
    }
    expect(businessCheckRoute({ leadCreatedByStaffId: 'ceo1' }, dir).onboardedBy).toMatchObject({ name: 'Name ceo1', role: 'ceo' });
    expect(businessCheckRoute({ accountAgentId: 'owner' }, dir).onboardedBy).toMatchObject({ ownerAccount: true });
    expect(businessCheckRoute({}, dir).onboardedBy).toBeNull();
  });

  it('a Team Lead who onboarded it → his Manager, else the CEO; a Manager → the CEO', () => {
    expect(businessCheckRoute({ leadCreatedByStaffId: 'tl' }, dir)).toMatchObject({ to: 'manager', staffId: 'mgr' });
    expect(businessCheckRoute({ leadCreatedByStaffId: 'tlNoMgr' }, dir)).toMatchObject({ to: 'ceo' });
    expect(businessCheckRoute({ leadCreatedByStaffId: 'mgr' }, dir)).toMatchObject({ to: 'ceo' });
  });

  it('"waiting for your check": every CEO for the CEO queue, else the named person only', () => {
    const ceoRoute = businessCheckRoute({ accountAgentId: 'owner' }, dir);
    expect(checkWaitsFor(ceoRoute, { id: 'ceo1', role: 'ceo' })).toBe(true);
    expect(checkWaitsFor(ceoRoute, { id: 'ceo2', role: 'ceo' })).toBe(true);
    expect(checkWaitsFor(ceoRoute, { id: 'mgr', role: 'manager' })).toBe(false);
    const tlRoute = businessCheckRoute({ accountAgentId: 'agent' }, dir);
    expect(checkWaitsFor(tlRoute, { id: 'tl', role: 'team_lead' })).toBe(true);
    expect(checkWaitsFor(tlRoute, { id: 'ceo1', role: 'ceo' })).toBe(false);
    expect(checkWaitsFor(tlRoute, null)).toBe(false);
  });

  it('labels', () => {
    expect(businessCheckLabel('ceo', null)).toBe("Waiting for the CEO's check");
    expect(businessCheckLabel('team_lead', null)).toBe("Waiting for the Team Lead's check");
  });

  it('businessCheckRoutes reads the staff once, and not at all for no businesses', async () => {
    const findMany = jest.fn().mockResolvedValue(rows);
    const prisma = { staff: { findMany } } as never;
    expect((await businessCheckRoutes(prisma, [])).size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
    const routes = await businessCheckRoutes(prisma, [{ id: 'b1', accountAgentId: 'agent' }, { id: 'b2', leadCreatedByStaffId: 'ceo2' }]);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(routes.get('b1')?.to).toBe('team_lead');
    expect(routes.get('b2')?.to).toBe('ceo');
  });
});

describe('parseCeoOverride (C2-15, owner 5 Dec 2026)', () => {
  it('none sent → null; a reason of 10+ characters and known ticks pass (deduplicated)', () => {
    expect(parseCeoOverride(undefined)).toBeNull();
    expect(parseCeoOverride(null)).toBeNull();
    expect(parseCeoOverride({ reason: '  Spoke to the owner myself ', verified: ['spoke_to_owner', 'spoke_to_owner'] })).toEqual({ reason: 'Spoke to the owner myself', verified: ['spoke_to_owner'] });
    expect(parseCeoOverride({ reason: 'Known to me for years' })).toEqual({ reason: 'Known to me for years', verified: [] });
  });
  it('refuses a short or missing reason, unknown ticks and wrong shapes', () => {
    expect(() => parseCeoOverride({ reason: 'ok' })).toThrow(/at least 10/);
    expect(() => parseCeoOverride({})).toThrow(/at least 10/);
    expect(() => parseCeoOverride({ reason: 'Known to me for years', verified: ['made_up'] })).toThrow(/Unknown check/);
    expect(() => parseCeoOverride({ reason: 'Known to me for years', verified: 'spoke_to_owner' })).toThrow(/list/);
    expect(() => parseCeoOverride('yes')).toThrow();
    expect(() => parseCeoOverride({ reason: 'x'.repeat(1001) })).toThrow(/too long/);
  });
});
