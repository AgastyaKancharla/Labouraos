import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../../../../lib/api/client';
import { formatDateIST, formatTimeIST } from '../../../../lib/format/date';
import { ErrorState } from '../../../../components/ErrorState';
import { lineOf } from '../../person-page/Timeline';
import type { TimelineEvent } from '../../person-page/api';
import { Box } from './Box';

/** The server's chips on GET /person-timeline/... (28 Dec 2026). */
export type ProfileTimelineFilter = 'all' | 'talk' | 'money' | 'jobs' | 'changes' | 'milestones';
const CHIPS: ReadonlyArray<{ id: ProfileTimelineFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'talk', label: 'Talk' },
  { id: 'money', label: 'Money & links' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'changes', label: 'Changes' },
  { id: 'milestones', label: 'Milestones' },
];

export interface FieldChange {
  field: string;
  label: string;
  /** Both null: the line says only "changed". */
  from: string | null;
  to: string | null;
}
export type ProfileTimelineEvent = TimelineEvent | { kind: 'change'; id: string; at: string; staffName: string | null; changes: FieldChange[] };

interface Page {
  events: ProfileTimelineEvent[];
  hasMore: boolean;
  nextCursor: string | null;
}

export const profileTimelineKey = (kind: 'job-seekers' | 'businesses', id: string) => ['person-timeline', 'profile', kind, id] as const;

export function changeText(changes: FieldChange[]): string {
  return changes.map((c) => (c.from === null && c.to === null ? `${c.label}: changed` : `${c.label}: ${c.from} → ${c.to}`)).join(' · ');
}

function describe(e: ProfileTimelineEvent): { icon: string; title: string; detail: string | null } {
  if (e.kind === 'change') return { icon: '✎', title: `Details changed${e.staffName ? ` by ${e.staffName}` : ''}`, detail: changeText(e.changes) };
  const line = lineOf(e);
  // A Manager sees no rupee sign, not even as a line's picture.
  return line.icon === '₹' ? { ...line, icon: '💳' } : line;
}

function classOf(e: ProfileTimelineEvent): string {
  if (e.kind === 'missed') return e.calledBackAt ? 'ev' : 'ev wait';
  if (e.kind === 'registered' || e.kind === 'status') return 'ev ms';
  if (e.kind === 'payment' && e.state === 'received') return 'ev ms';
  return 'ev';
}

/** "Everything that happened": newest first, with the category chips, scrolling inside its box. */
export function TimelineBox({ kind, id, words = (s) => s }: { kind: 'job-seekers' | 'businesses'; id: string; words?: (text: string) => string }) {
  const [filter, setFilter] = useState<ProfileTimelineFilter>('all');
  const q = useInfiniteQuery({
    queryKey: [...profileTimelineKey(kind, id), filter],
    queryFn: ({ pageParam }) => api.get<Page>(`/person-timeline/${kind}/${encodeURIComponent(id)}`, { query: { filter, ...(pageParam ? { cursor: pageParam } : {}) } }),
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30_000,
    retry: false,
  });
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <Box
      title="Everything that happened"
      height="h-time"
      testId="timeline"
      aside={
        <div className="rad" role="group" aria-label="Show">
          {CHIPS.map((c) => (
            <button key={c.id} type="button" data-testid={`filter-${c.id}`} aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
      }
    >
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} compact />}
      {q.isPending && <p className="s">Loading…</p>}
      {q.data && events.length === 0 && <p className="s">Nothing here yet.</p>}
      {events.map((e, i) => {
        const day = formatDateIST(e.at);
        const line = describe(e);
        return (
          <div key={`${e.kind}-${e.id}`}>
            {(i === 0 || formatDateIST(events[i - 1].at) !== day) && <div className="day">{day}</div>}
            <div className={classOf(e)} data-testid={`event-${e.kind}`}>
              <span className="ic" aria-hidden="true">{line.icon}</span>
              <div className="tx">
                <b>{words(line.title)}</b>
                {line.detail && <> · {words(line.detail)}</>}
              </div>
              <time className="tm" dateTime={e.at}>{formatTimeIST(e.at)}</time>
            </div>
          </div>
        );
      })}
      {q.hasNextPage && (
        <button type="button" className="b" data-testid="timeline-more" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          Show older
        </button>
      )}
    </Box>
  );
}
