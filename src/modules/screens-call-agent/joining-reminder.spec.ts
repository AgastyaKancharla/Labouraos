import { joiningRemindersForCallAgent } from './joining-reminder';

const DAY = 24 * 60 * 60 * 1000;
const END_OF_TODAY = new Date('2026-12-05T18:30:00.000Z'); // midnight IST, start of 6 Dec

const row = (id: string, accountAgentId: string | null) => ({ id, jobSeekerId: `js-${id}`, business: { name: `Biz ${id}`, accountAgentId } });

function prismaWith(placements: unknown[], staff: Array<{ id: string; role: string }> = [], calls: Array<{ relatedId: string }> = []) {
  const placementFind = jest.fn().mockResolvedValue(placements);
  const staffFind = jest.fn().mockResolvedValue(staff);
  const callFind = jest.fn().mockResolvedValue(calls);
  return { prisma: { placement: { findMany: placementFind }, staff: { findMany: staffFind }, callRecord: { findMany: callFind } } as never, placementFind, staffFind, callFind };
}

describe('day-before joining reminder on the call agent list (owner decision 5 Dec)', () => {
  it("asks for the call agent's own placements joining tomorrow and not yet joined", async () => {
    const { prisma, placementFind } = prismaWith([]);
    await joiningRemindersForCallAgent(prisma, 'call-agent-1', END_OF_TODAY);
    const where = placementFind.mock.calls[0][0].where;
    expect(where.createdByStaffId).toBe('call-agent-1');
    expect(where.joinedDate).toBeNull();
    // Tomorrow only: the next 24 hours after the end of today (IST).
    expect(where.joiningDate).toEqual({ gte: END_OF_TODAY, lt: new Date(END_OF_TODAY.getTime() + DAY) });
    expect(where.status).toEqual({ in: ['confirmed', 'active'] });
  });

  it('a business with no account agent: the call agent gets the reminder', async () => {
    const { prisma } = prismaWith([row('pl-1', null)]);
    await expect(joiningRemindersForCallAgent(prisma, 'call-agent-1', END_OF_TODAY)).resolves.toEqual([
      { placementId: 'pl-1', jobSeekerId: 'js-pl-1', businessName: 'Biz pl-1' },
    ]);
  });

  it('a business whose account agent is a field agent: left to Laboura Field, nothing here', async () => {
    const { prisma } = prismaWith([row('pl-2', 'fa-1')], [{ id: 'fa-1', role: 'field_agent' }]);
    await expect(joiningRemindersForCallAgent(prisma, 'call-agent-1', END_OF_TODAY)).resolves.toEqual([]);
  });

  it('an account agent who is not a field agent does not take it away from the call agent', async () => {
    const { prisma } = prismaWith([row('pl-3', 'tl-1')], [{ id: 'tl-1', role: 'team_lead' }]);
    await expect(joiningRemindersForCallAgent(prisma, 'call-agent-1', END_OF_TODAY)).resolves.toHaveLength(1);
  });

  it('after he has reached the job seeker today (answered call about the placement), the row is gone', async () => {
    const { prisma, callFind } = prismaWith([row('pl-4', null), row('pl-5', null)], [], [{ relatedId: 'pl-4' }]);
    const rows = await joiningRemindersForCallAgent(prisma, 'call-agent-1', END_OF_TODAY);
    expect(rows.map((r) => r.placementId)).toEqual(['pl-5']);
    const where = callFind.mock.calls[0][0].where;
    expect(where).toMatchObject({ staffId: 'call-agent-1', answered: true, purpose: 'follow_up', startedAt: { gte: new Date(END_OF_TODAY.getTime() - DAY) } });
  });
});
