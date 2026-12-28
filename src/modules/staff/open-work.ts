import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { WORK_QUEUE_ROLE } from './work-queue';

/**
 * A call agent's open work and moving it to someone else (owner, 28 Dec 2026: nothing stays stuck on a switched-off
 * account). Used by the deactivate dialog and the CEO's "Move open work" button; nothing calls it by itself. Who
 * registered a person, call records, targets and anything finished are not touched.
 */
export interface OpenWorkCounts {
  missedCalls: number;
  callTasks: number;
  followUps: number;
  callbackLeads: number;
  chats: number;
  partnerLeads: number;
  signups: number;
}

type Db = PrismaService | Prisma.TransactionClient;

/** The one definition of "open", used by both the count and the move. */
const openOf = (staffId: string) => ({
  missedCalls: { assignedToStaffId: staffId, status: { in: ['pending', 'assigned'] } },
  callTasks: { staffId, status: 'open' },
  followUps: { assignedStaffId: staffId, status: 'pending' },
  callbackLeads: { staffId, status: 'open' },
  chats: { assignedStaffId: staffId, status: 'open' },
  partnerLeads: { assignedStaffId: staffId, status: 'open' },
  signups: { assignedStaffId: staffId, outcome: 'open' },
});

export const totalOpenWork = (c: OpenWorkCounts): number => Object.values(c).reduce((sum: number, n: number) => sum + n, 0);

export async function openWorkCounts(db: Db, staffId: string): Promise<OpenWorkCounts> {
  const open = openOf(staffId);
  return {
    missedCalls: await db.callbackTask.count({ where: open.missedCalls }),
    callTasks: await db.callTask.count({ where: open.callTasks }),
    followUps: await db.followUpTask.count({ where: open.followUps }),
    callbackLeads: await db.callbackLead.count({ where: open.callbackLeads }),
    chats: await db.whatsAppConversation.count({ where: open.chats }),
    partnerLeads: await db.referralLead.count({ where: open.partnerLeads }),
    signups: await db.signupTracker.count({ where: open.signups }),
  };
}

/** Active call agents. An owner account (the parked list) is marked, so the screen can say so. */
export async function openWorkTakers(db: Db, fromStaffId: string) {
  const rows = await db.staff.findMany({
    where: { id: { not: fromStaffId }, role: WORK_QUEUE_ROLE, status: 'active' },
    select: { id: true, code: true, name: true, isOwnerAccount: true },
    orderBy: [{ isOwnerAccount: 'asc' }, { name: 'asc' }],
  });
  return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, parked: r.isOwnerAccount }));
}

export async function assertMoveTarget(db: Db, fromStaffId: string, toStaffId: string) {
  const taker = (await openWorkTakers(db, fromStaffId)).find((t) => t.id === toStaffId);
  if (!taker) throw new BadRequestException('Pick an active call agent to take the open work');
  return taker;
}

/** Call inside a transaction: everything moves or nothing does. Returns what moved. */
export async function moveOpenWork(tx: Prisma.TransactionClient, input: { fromStaffId: string; toStaffId: string; actorId: string; now: Date }): Promise<OpenWorkCounts> {
  const { fromStaffId, toStaffId, actorId, now } = input;
  const open = openOf(fromStaffId);
  const missedCalls = await tx.callbackTask.updateMany({ where: open.missedCalls, data: { assignedToStaffId: toStaffId, status: 'assigned', assignedAt: now, assignmentReason: 'handover' } });

  const signups = await tx.signupTracker.findMany({ where: open.signups, select: { id: true } });
  if (signups.length) {
    await tx.signupTracker.updateMany({ where: open.signups, data: { assignedStaffId: toStaffId, assignedAt: now, assignmentReason: 'handover' } });
    for (const s of signups) {
      await tx.signupTrackerEvent.create({ data: { trackerId: s.id, kind: 'reassigned', staffId: toStaffId, byStaffId: actorId, note: 'handover: account switched off' } });
    }
  }
  // A sign-up help task is counted with the other call tasks; it moves with them.
  const callTasks = await tx.callTask.updateMany({ where: open.callTasks, data: { staffId: toStaffId } });
  const followUps = await tx.followUpTask.updateMany({ where: open.followUps, data: { assignedStaffId: toStaffId } });
  const callbackLeads = await tx.callbackLead.updateMany({ where: open.callbackLeads, data: { staffId: toStaffId } });
  // 'manual': the software's own hand-outs never take these back.
  const chats = await tx.whatsAppConversation.updateMany({ where: open.chats, data: { assignedStaffId: toStaffId, assignedAt: now, assignmentReason: 'manual', ownerWaitSeconds: 0, ownerWaitCountedAt: null } });
  const partnerLeads = await tx.referralLead.updateMany({ where: open.partnerLeads, data: { assignedStaffId: toStaffId, assignedAt: now, assignmentReason: 'manual', ownerWaitSeconds: 0, ownerWaitCountedAt: null } });
  return {
    missedCalls: missedCalls.count,
    callTasks: callTasks.count,
    followUps: followUps.count,
    callbackLeads: callbackLeads.count,
    chats: chats.count,
    partnerLeads: partnerLeads.count,
    signups: signups.length,
  };
}
