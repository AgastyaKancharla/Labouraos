import { StatusPill, type StatusTone } from '../../components/Badge';

/**
 * Work queues (owner decision 21 Dec 2026): the one place that names the four queues on screen. A call agent is in ONE
 * queue; it decides which incoming work he gets. Everyone else (field agents, Team Leads, owner accounts) shows none.
 */
export const WORK_QUEUES = ['chats', 'calls', 'calls_and_chats', 'outbound'] as const;
export type WorkQueue = (typeof WORK_QUEUES)[number];

export const QUEUE_LABELS: Record<WorkQueue, string> = {
  chats: 'Chats',
  calls: 'Calls',
  calls_and_chats: 'Calls and chats',
  outbound: 'Outbound',
};

/** One plain line for each queue: what the person gets. */
export const QUEUE_HELP: Record<WorkQueue, string> = {
  chats: 'New WhatsApp chats only. No incoming calls.',
  calls: 'Live calls and missed calls (one Calls queue). No new chats.',
  calls_and_chats: 'Live calls, missed calls and new chats (everyone starts here).',
  outbound: 'No incoming work. Matches, books interviews and follows up by outbound calls.',
};

const TONE: Record<WorkQueue, StatusTone> = { chats: 'info', calls: 'blue', calls_and_chats: 'muted', outbound: 'warn' };

export function isQueue(value: unknown): value is WorkQueue {
  return typeof value === 'string' && (WORK_QUEUES as readonly string[]).includes(value);
}

/** The queue chip; nothing at all for a person with no queue (not a call agent). */
export function QueueChip({ queue, label = true }: { queue: string | null | undefined; label?: boolean }) {
  if (!isQueue(queue)) return null;
  return (
    <StatusPill tone={TONE[queue]} title={`Work queue: ${QUEUE_LABELS[queue]}. ${QUEUE_HELP[queue]}`}>
      {label ? `Queue: ${QUEUE_LABELS[queue]}` : QUEUE_LABELS[queue]}
    </StatusPill>
  );
}

/** Plain text of a queue for filters and downloads ('' when the person has none). */
export function queueText(queue: string | null | undefined): string {
  return isQueue(queue) ? QUEUE_LABELS[queue] : '';
}
