import { takesChats, takesInboundCalls } from '../../staff/work-queue';
import { effectivePriority } from '../inbox-state';
import { INBOX_CAP } from './inbox-assign-active';

/** States in which an item is on an agent's To-do list (inbox-scale-plan 5.3). */
export const TODO_STATES = ['new', 'waiting_us', 'tried', 'call_back'] as const;

export interface PlanAgent {
  id: string;
  code: string;
  workQueue: string | null;
  /** His to-do items handed out by the software now (ownerReason 'inbox_assign'). */
  held: number;
  /** Still owes the outcome of his last answered call: not handed a call (owner, 21 Dec 2026). */
  owesOutcome?: boolean;
}

export interface PlanItem {
  phone: string;
  state: string;
  needsReply: boolean;
  needsCall: boolean;
  priority: number;
  waitingSince: Date | null;
  dueAt: Date | null;
  lastHandledByStaffId: string | null;
  ownerStaffId: string | null;
}

export interface PlanStep {
  phone: string;
  staffId: string;
}

/** Can this agent take this item? needsCall -> a queue that takes calls; needsReply -> a queue that takes chats; both -> both. Outbound takes none. */
export function agentCanTake(agent: Pick<PlanAgent, 'workQueue' | 'owesOutcome'>, item: Pick<PlanItem, 'needsReply' | 'needsCall'>): boolean {
  if (!item.needsReply && !item.needsCall) return false;
  if (item.needsCall && (!takesInboundCalls(agent.workQueue) || agent.owesOutcome)) return false;
  if (item.needsReply && !takesChats(agent.workQueue)) return false;
  return true;
}

/** An item that nobody holds and that is on the to-do list now (a retry or call-back that is not due yet is not). */
export function isHandable(item: PlanItem, now: Date): boolean {
  if (item.ownerStaffId) return false;
  if (!(TODO_STATES as readonly string[]).includes(item.state)) return false;
  if (!item.needsReply && !item.needsCall) return false;
  if ((item.state === 'tried' || item.state === 'call_back') && item.dueAt && item.dueAt.getTime() > now.getTime()) return false;
  return true;
}

/**
 * Who gets what, as a pure function (owner decisions 21 Dec 2026): pile order = effective priority (high first; waiting over
 * 4 working hours counts +10), then call-needed before reply-only, then oldest waiting first. Each agent holds at most
 * INBOX_CAP. The agent who last handled the person gets him back first (sticky) when he can take it and is under his cap;
 * otherwise the agent holding the fewest, then by staff code. Nobody working or everybody full: the item waits.
 */
export function planHandOut(items: PlanItem[], agents: PlanAgent[], now: Date, officeMinutes: (from: Date, to: Date) => number, cap: number = INBOX_CAP): PlanStep[] {
  const held = new Map(agents.map((a) => [a.id, a.held]));
  const free = () => agents.some((a) => (held.get(a.id) ?? 0) < cap);
  if (agents.length === 0 || !free()) return [];
  const pile = items
    .filter((i) => isHandable(i, now))
    .map((i) => ({ item: i, rank: effectivePriority({ priority: i.priority, waitingSince: i.waitingSince, state: i.state }, now, officeMinutes) }))
    .sort((a, b) => b.rank - a.rank || Number(b.item.needsCall) - Number(a.item.needsCall) || (a.item.waitingSince?.getTime() ?? 0) - (b.item.waitingSince?.getTime() ?? 0) || a.item.phone.localeCompare(b.item.phone));
  const byCode = [...agents].sort((a, b) => a.code.localeCompare(b.code));
  const steps: PlanStep[] = [];
  for (const { item } of pile) {
    if (!free()) break;
    const open = byCode.filter((a) => (held.get(a.id) ?? 0) < cap && agentCanTake(a, item));
    if (open.length === 0) continue;
    const sticky = item.lastHandledByStaffId ? open.find((a) => a.id === item.lastHandledByStaffId) : undefined;
    const pick = sticky ?? [...open].sort((a, b) => (held.get(a.id) ?? 0) - (held.get(b.id) ?? 0))[0];
    held.set(pick.id, (held.get(pick.id) ?? 0) + 1);
    steps.push({ phone: item.phone, staffId: pick.id });
  }
  return steps;
}
