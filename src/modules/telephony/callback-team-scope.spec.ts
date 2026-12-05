import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { TelephonyService } from './telephony.service';
import { findManyOver } from '../../test-support/prisma-where';

/**
 * Missed calls (POST /telephony/callbacks/:id/assign and /complete), owner
 * decision of 14 Nov as changed by the 21 Nov fixes:
 * - a call agent takes a missed call only for himself (one that is unassigned),
 *   never for a colleague and never one someone else holds; it stays with him
 *   even when he is not Available; he completes only his own or unassigned ones;
 * - a Team Lead works only on their own team's missed calls and gives them
 *   only to their own team;
 * - a Manager works only inside his reporting tree (rev 182; 4 Dec Q1): unassigned or
 *   held in his tree, given to someone in it; the CEO: any.
 */
describe('TelephonyService: who may assign and complete a missed call', () => {
  let callbacks: Record<string, { id: string; assignedToStaffId: string | null; status: string }>;
  const team: Record<string, string[]> = { 'tl-a': ['agent-a1', 'agent-a2'], 'tl-b': ['agent-b1'] };
  const staff: Record<string, { role: string; status: string }> = {
    'agent-a1': { role: 'call_agent', status: 'active' },
    'agent-a2': { role: 'field_agent', status: 'active' },
    'agent-b1': { role: 'call_agent', status: 'active' },
    'agent-gone': { role: 'call_agent', status: 'deactivated' },
    'fin-1': { role: 'finance', status: 'active' },
    'tl-a': { role: 'team_lead', status: 'active' },
  };
  let available: Set<string>;
  let movedMeanwhile: boolean;

  function build() {
    const prisma = {
      callbackTask: {
        findUnique: jest.fn(async ({ where }) => callbacks[where.id] ?? null),
        findUniqueOrThrow: jest.fn(async ({ where }) => callbacks[where.id]),
        update: jest.fn(async ({ where, data }) => (callbacks[where.id] = { ...callbacks[where.id], ...data })),
        updateMany: jest.fn(async ({ where, data }) => {
          const row = callbacks[where.id];
          if (movedMeanwhile || !row || row.assignedToStaffId !== where.assignedToStaffId || row.status !== where.status) {
            return { count: 0 };
          }
          callbacks[where.id] = { ...row, ...data };
          return { count: 1 };
        }),
      },
      staff: {
        findUnique: jest.fn(async ({ where }) => staff[where.id] ?? null),
        findMany: jest.fn(findManyOver(() => Object.entries(staff).map(([id, row]) => ({
          id,
          ...row,
          teamLeadId: Object.keys(team).find((lead) => team[lead].includes(id)) ?? null,
          reportsToId: null,
        })))),
      },
    };
    const attendance = {
      isAvailable: jest.fn(async (id: string) => available.has(id)),
      nextAvailableAgent: jest.fn(async () => (available.has('agent-b1') ? 'agent-b1' : null)),
    };
    // mgr-a manages tl-a's team (agent-a1, agent-a2); agent-b1 is in another tree.
    const scope = { peopleUnder: jest.fn(async (id: string) => (id === 'mgr-a' ? ['tl-a', ...team['tl-a']] : team[id] ?? [])) };
    const service = new TelephonyService({} as never, prisma as never, attendance as never, undefined, scope as never);
    return { service, attendance };
  }
  const as = (sub: string, role: string) => ({ sub, role, code: 'X', email: null });

  beforeEach(() => {
    callbacks = {
      'cb-free': { id: 'cb-free', assignedToStaffId: null, status: 'pending' },
      'cb-a': { id: 'cb-a', assignedToStaffId: 'agent-a1', status: 'assigned' },
      'cb-b': { id: 'cb-b', assignedToStaffId: 'agent-b1', status: 'assigned' },
    };
    available = new Set(['agent-a1', 'agent-a2', 'agent-b1']);
    movedMeanwhile = false;
  });

  describe('call agents', () => {
    it('take an unassigned missed call for themselves, even when not Available (it waits on their list)', async () => {
      const { service } = build();
      available = new Set();
      await expect(service.assignCallback('cb-free', 'agent-a1', as('agent-a1', 'call_agent'))).resolves.toMatchObject({ assignedToStaffId: 'agent-a1', assignmentReason: 'taken' });
    });

    it('never give one to a colleague: a Team Lead does that (21 Nov fixes)', async () => {
      const { service } = build();
      await expect(service.assignCallback('cb-free', 'agent-b1', as('agent-a1', 'call_agent'))).rejects.toThrow(/only for themselves/);
      await expect(service.assignCallback('cb-a', 'agent-b1', as('agent-a1', 'call_agent'))).rejects.toThrow(ForbiddenException);
      expect(callbacks['cb-free'].assignedToStaffId).toBeNull();
      expect(callbacks['cb-a'].assignedToStaffId).toBe('agent-a1');
    });

    it('cannot move one someone else holds', async () => {
      const { service } = build();
      await expect(service.assignCallback('cb-b', 'agent-a1', as('agent-a1', 'call_agent'))).rejects.toThrow(/held by someone else/);
    });

    it('complete only their own or unassigned missed calls', async () => {
      const { service } = build();
      await expect(service.completeCallback('cb-b', as('agent-a1', 'call_agent'))).rejects.toThrow(ForbiddenException);
      await expect(service.completeCallback('cb-a', as('agent-a1', 'call_agent'))).resolves.toMatchObject({ status: 'completed' });
      await expect(service.completeCallback('cb-free', as('agent-a1', 'call_agent'))).resolves.toMatchObject({ status: 'completed' });
    });
  });

  describe('Team Leads', () => {
    it('cannot assign another team\'s missed call, or to another team\'s agent', async () => {
      const { service } = build();
      await expect(service.assignCallback('cb-b', 'agent-a1', as('tl-a', 'team_lead'))).rejects.toThrow(ForbiddenException);
      await expect(service.assignCallback('cb-free', 'agent-b1', as('tl-a', 'team_lead'))).rejects.toThrow(/not part of your team/);
    });

    it('assign unassigned and own-team missed calls to their own agents', async () => {
      const { service } = build();
      await expect(service.assignCallback('cb-free', 'agent-a1', as('tl-a', 'team_lead'))).resolves.toMatchObject({ assignedToStaffId: 'agent-a1' });
      await expect(service.assignCallback('cb-a', 'agent-a2', as('tl-a', 'team_lead'))).resolves.toMatchObject({ assignedToStaffId: 'agent-a2' });
    });

    it('their choice sticks even when the agent is not Available: never silently moved to someone else', async () => {
      const { service, attendance } = build();
      available = new Set(['agent-a2', 'agent-b1']);
      await expect(service.assignCallback('cb-free', 'agent-a1', as('tl-a', 'team_lead'))).resolves.toMatchObject({ assignedToStaffId: 'agent-a1', assignmentReason: 'manual' });
      expect(attendance.nextAvailableAgent).not.toHaveBeenCalled();
    });

    it('complete only unassigned or own-team missed calls', async () => {
      const { service } = build();
      await expect(service.completeCallback('cb-b', as('tl-a', 'team_lead'))).rejects.toThrow(ForbiddenException);
      await expect(service.completeCallback('cb-a', as('tl-a', 'team_lead'))).resolves.toMatchObject({ status: 'completed' });
    });
  });

  it('the CEO assigns and completes any missed call', async () => {
    const { service } = build();
    await expect(service.assignCallback('cb-b', 'agent-a1', as('ceo', 'ceo'))).resolves.toMatchObject({ assignedToStaffId: 'agent-a1' });
    await expect(service.completeCallback('cb-a', as('ceo', 'ceo'))).resolves.toMatchObject({ status: 'completed' });
  });

  // 4 Dec 2026 (AGENTS.md §7 rev 182, decision Q1): a Manager acts only inside his own tree, as on the list.
  it('a Manager gives out unassigned or own-tree missed calls, only to his own tree, and completes only those', async () => {
    const { service } = build();
    await expect(service.assignCallback('cb-free', 'agent-a2', as('mgr-a', 'manager'))).resolves.toMatchObject({ assignedToStaffId: 'agent-a2' });
    await expect(service.assignCallback('cb-a', 'agent-a2', as('mgr-a', 'manager'))).resolves.toMatchObject({ assignedToStaffId: 'agent-a2' });
    await expect(service.assignCallback('cb-b', 'agent-a1', as('mgr-a', 'manager'))).rejects.toBeInstanceOf(ForbiddenException);
    callbacks['cb-free2'] = { id: 'cb-free2', assignedToStaffId: null, status: 'pending' };
    await expect(service.assignCallback('cb-free2', 'agent-b1', as('mgr-a', 'manager'))).rejects.toBeInstanceOf(ForbiddenException);
    expect(callbacks['cb-b'].assignedToStaffId).toBe('agent-b1');
    expect(callbacks['cb-free2'].assignedToStaffId).toBeNull();
    await expect(service.completeCallback('cb-b', as('mgr-a', 'manager'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.completeCallback('cb-a', as('mgr-a', 'manager'))).resolves.toMatchObject({ status: 'completed' });
  });

  it('a missed call goes only to an active call or field agent (no 500 for an unknown id)', async () => {
    const { service } = build();
    for (const who of ['nobody', 'agent-gone', 'fin-1', 'tl-a']) {
      await expect(service.assignCallback('cb-free', who, as('ceo', 'ceo'))).rejects.toThrow(BadRequestException);
    }
  });

  it('refuses a missed call that is already done', async () => {
    const { service } = build();
    callbacks['cb-done'] = { id: 'cb-done', assignedToStaffId: null, status: 'completed' };
    await expect(service.assignCallback('cb-done', 'agent-a1', as('ceo', 'ceo'))).rejects.toThrow(ConflictException);
  });

  it('does not overwrite a change made in between (the update checks who held it)', async () => {
    const { service } = build();
    movedMeanwhile = true;
    await expect(service.assignCallback('cb-free', 'agent-a1', as('agent-a1', 'call_agent'))).rejects.toThrow(/changed this missed call/);
  });
});
