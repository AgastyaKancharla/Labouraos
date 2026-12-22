/**
 * Work queues (owner decision 21 Dec 2026). A call agent is in exactly ONE queue; it decides which INCOMING work the
 * software gives him. It is separate from `callLane` (which call lists he sees) and from his own follow-up call list
 * (call tasks and reminders stay with him in every queue).
 *
 *   chats            new WhatsApp chats only
 *   calls            live calls and missed calls (one "Calls" queue)
 *   calls_and_chats  both (the default for everyone)
 *   outbound         no incoming work: he matches, books and follows up (outbound calls)
 *
 * Only call agents have a queue. This file is the one place that knows the names.
 */
export const WORK_QUEUES = ['chats', 'calls', 'calls_and_chats', 'outbound'] as const;
export type WorkQueue = (typeof WORK_QUEUES)[number];
export const DEFAULT_WORK_QUEUE: WorkQueue = 'calls_and_chats';
export const WORK_QUEUE_ROLE = 'call_agent';

export const WORK_QUEUE_LABELS: Record<WorkQueue, string> = {
  chats: 'Chats',
  calls: 'Calls',
  calls_and_chats: 'Calls and chats',
  outbound: 'Outbound',
};

export function isWorkQueue(value: unknown): value is WorkQueue {
  return typeof value === 'string' && (WORK_QUEUES as readonly string[]).includes(value);
}

/** Unknown or missing counts as the default, so older callers and rows behave as before. */
export function queueOf(value: string | null | undefined): WorkQueue {
  return isWorkQueue(value) ? value : DEFAULT_WORK_QUEUE;
}

export function takesChats(queue: string | null | undefined): boolean {
  const q = queueOf(queue);
  return q === 'chats' || q === 'calls_and_chats';
}

/** Live calls and missed calls. */
export function takesInboundCalls(queue: string | null | undefined): boolean {
  const q = queueOf(queue);
  return q === 'calls' || q === 'calls_and_chats';
}

/** Queues whose people take incoming calls: for Prisma `workQueue: { in: ... }` filters. */
export const CALL_TAKING_QUEUES: WorkQueue[] = ['calls', 'calls_and_chats'];
export const CHAT_TAKING_QUEUES: WorkQueue[] = ['chats', 'calls_and_chats'];

/**
 * Setting (env WORK_QUEUE_TELECMI_ENFORCE=true): make TeleCMI hold a person whose queue takes no calls as `break`, so company
 * calls do not ring him. OFF by default: it is not proven that TeleCMI lets a person on `break` still place click-to-call
 * outbound calls (the Outbound and Chats queues need that). Missed calls and chats are routed by us either way.
 */
export function teleCmiQueueEnforced(): boolean {
  return (process.env.WORK_QUEUE_TELECMI_ENFORCE ?? '').toLowerCase() === 'true';
}
