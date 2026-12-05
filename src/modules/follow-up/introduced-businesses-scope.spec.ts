import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { FollowUpService } from './follow-up.service';
import { findManyOver } from '../../test-support/prisma-where';

/**
 * GET /follow-up-tasks/:id/introduced-businesses only answers for the asking
 * agent's own introductions or task, or for a Team Lead's / Manager's
 * reporting scope. The CEO sees all.
 */
type Intro = { businessId: string; shownByStaffId: string; business: { id: string; code: string; name: string } };

const biz = (n: number) => ({ id: `bz-${n}`, code: `BZ-0000${n}`, name: `Biz ${n}` });
const INTROS: Intro[] = [
  { businessId: 'bz-1', shownByStaffId: 'agent-a', business: biz(1) },
  { businessId: 'bz-2', shownByStaffId: 'agent-b', business: biz(2) },
  { businessId: 'bz-3', shownByStaffId: 'agent-c', business: biz(3) },
];
// Reporting tree: manager-1 → tl-1 → agent-a, agent-b; manager-2 → tl-2 → agent-c.
const UNDER: Record<string, string[]> = {
  'manager-1': ['tl-1', 'agent-a', 'agent-b'],
  'tl-1': ['agent-a', 'agent-b'],
  'manager-2': ['tl-2', 'agent-c'],
  'tl-2': ['agent-c'],
};

const STAFF = [
  { id: 'tl-1', role: 'team_lead', teamLeadId: null, reportsToId: 'manager-1' },
  { id: 'agent-a', role: 'call_agent', teamLeadId: null, reportsToId: 'tl-1' },
  { id: 'agent-b', role: 'field_agent', teamLeadId: null, reportsToId: 'tl-1' },
  { id: 'tl-2', role: 'team_lead', teamLeadId: null, reportsToId: 'manager-2' },
  { id: 'agent-c', role: 'call_agent', teamLeadId: null, reportsToId: 'tl-2' },
];

function makeService(task: Record<string, unknown> | null) {
  const prisma = {
    followUpTask: { findUnique: jest.fn().mockResolvedValue(task) },
    // No one has a teamLeadId link here; the reporting line (UNDER) is the team.
    staff: { findMany: jest.fn(findManyOver(STAFF)) },
    candidateIntroduction: {
      findMany: jest.fn(async ({ where }: { where: { jobSeekerId: string; shownByStaffId?: { in: string[] } } }) =>
        INTROS.filter((i) => !where.shownByStaffId || where.shownByStaffId.in.includes(i.shownByStaffId)).map((i) => ({ business: i.business })),
      ),
    },
  };
  const scope = { peopleUnder: jest.fn(async (id: string) => UNDER[id] ?? []) };
  const service = new FollowUpService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, undefined, scope as never);
  return { service, prisma };
}

const task = { id: 'task-1', subjectType: 'job_seeker', subjectId: 'js-1', assignedStaffId: 'agent-c' };
const ids = (list: Array<{ id: string }>) => list.map((b) => b.id);

describe('FollowUpService.getIntroducedBusinesses: ownership and reporting scope', () => {
  it('CEO and the agent the task is assigned to see every introduction', async () => {
    const { service } = makeService(task);
    expect(ids(await service.getIntroducedBusinesses('task-1', { id: 'ceo-1', role: 'ceo' }))).toEqual(['bz-1', 'bz-2', 'bz-3']);
    expect(ids(await service.getIntroducedBusinesses('task-1', { id: 'agent-c', role: 'call_agent' }))).toEqual(['bz-1', 'bz-2', 'bz-3']);
  });

  it('another agent sees only the businesses they introduced', async () => {
    const { service, prisma } = makeService(task);
    expect(ids(await service.getIntroducedBusinesses('task-1', { id: 'agent-a', role: 'field_agent' }))).toEqual(['bz-1']);
    expect(prisma.candidateIntroduction.findMany.mock.calls[0][0].where).toEqual({ jobSeekerId: 'js-1', shownByStaffId: { in: ['agent-a'] } });
  });

  it('an agent who introduced nothing to this job seeker and does not own the task: 403', async () => {
    const { service } = makeService(task);
    await expect(service.getIntroducedBusinesses('task-1', { id: 'agent-z', role: 'call_agent' })).rejects.toThrow(ForbiddenException);
  });

  it('Team Lead and Manager: only introductions by their own reporting scope', async () => {
    const { service } = makeService(task);
    expect(ids(await service.getIntroducedBusinesses('task-1', { id: 'tl-1', role: 'team_lead' }))).toEqual(['bz-1', 'bz-2']);
    expect(ids(await service.getIntroducedBusinesses('task-1', { id: 'manager-1', role: 'manager' }))).toEqual(['bz-1', 'bz-2']);
  });

  it('Team Lead and Manager whose scope holds the task’s agent see every introduction', async () => {
    const { service } = makeService(task);
    expect(ids(await service.getIntroducedBusinesses('task-1', { id: 'tl-2', role: 'team_lead' }))).toEqual(['bz-1', 'bz-2', 'bz-3']);
    expect(ids(await service.getIntroducedBusinesses('task-1', { id: 'manager-2', role: 'manager' }))).toEqual(['bz-1', 'bz-2', 'bz-3']);
  });

  it('out of scope: a Team Lead with nothing in scope gets 403', async () => {
    const { service } = makeService({ ...task, assignedStaffId: 'agent-x' });
    await expect(service.getIntroducedBusinesses('task-1', { id: 'tl-9', role: 'team_lead' })).rejects.toThrow(ForbiddenException);
  });

  it('Finance and unknown tasks are refused', async () => {
    await expect(makeService(task).service.getIntroducedBusinesses('task-1', { id: 'fin-1', role: 'finance' })).rejects.toThrow(ForbiddenException);
    await expect(makeService(null).service.getIntroducedBusinesses('nope', { id: 'ceo-1', role: 'ceo' })).rejects.toThrow(NotFoundException);
  });
});

/** Owner rule (Master Guide, 14 Nov): agents complete only their own follow-ups, Team Leads their team's. */
describe('FollowUpService.assertMayComplete: who completes a follow-up', () => {
  it('a Team Lead is refused a follow-up assigned outside their team, or to no one', async () => {
    await expect(makeService(task).service.assertMayComplete('task-1', { id: 'tl-1', role: 'team_lead' })).rejects.toThrow(ForbiddenException);
    await expect(makeService({ ...task, assignedStaffId: null }).service.assertMayComplete('task-1', { id: 'tl-1', role: 'team_lead' })).rejects.toThrow(ForbiddenException);
  });

  it('a Team Lead may complete their own and their team’s follow-ups', async () => {
    await expect(makeService(task).service.assertMayComplete('task-1', { id: 'tl-2', role: 'team_lead' })).resolves.toBeUndefined();
    await expect(makeService({ ...task, assignedStaffId: 'tl-2' }).service.assertMayComplete('task-1', { id: 'tl-2', role: 'team_lead' })).resolves.toBeUndefined();
  });

  it('a call or field agent completes only follow-ups assigned to them', async () => {
    await expect(makeService(task).service.assertMayComplete('task-1', { id: 'agent-a', role: 'call_agent' })).rejects.toThrow(ForbiddenException);
    await expect(makeService({ ...task, assignedStaffId: null }).service.assertMayComplete('task-1', { id: 'agent-c', role: 'field_agent' })).rejects.toThrow(ForbiddenException);
    await expect(makeService(task).service.assertMayComplete('task-1', { id: 'agent-c', role: 'call_agent' })).resolves.toBeUndefined();
    await expect(makeService(task).service.assertMayComplete('task-1', { id: 'agent-c', role: 'field_agent' })).resolves.toBeUndefined();
  });

  it("the task's own Manager, the CEO and missing tasks are left to completeTask", async () => {
    await expect(makeService(task).service.assertMayComplete('task-1', { id: 'manager-2', role: 'manager' })).resolves.toBeUndefined();
    await expect(makeService(null).service.assertMayComplete('nope', { id: 'tl-1', role: 'team_lead' })).resolves.toBeUndefined();
  });
});

describe('FollowUpService.assertMayComplete: a Manager only in his tree (5 Dec, least privilege)', () => {
  it("completes his tree's follow-up or nobody's; another tree's is 404", async () => {
    await expect(makeService({ assignedStaffId: 'agent-a' }).service.assertMayComplete('task-1', { id: 'manager-1', role: 'manager' })).resolves.toBeUndefined();
    await expect(makeService({ assignedStaffId: null }).service.assertMayComplete('task-1', { id: 'manager-1', role: 'manager' })).resolves.toBeUndefined();
    await expect(makeService({ assignedStaffId: 'agent-c' }).service.assertMayComplete('task-1', { id: 'manager-1', role: 'manager' })).rejects.toThrow(NotFoundException);
    await expect(makeService({ assignedStaffId: 'agent-c' }).service.assertMayComplete('task-1', { id: 'ceo-1', role: 'ceo' })).resolves.toBeUndefined();
  });
});
