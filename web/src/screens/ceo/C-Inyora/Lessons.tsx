import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { inyoraTab } from '../../../i18n/inyora';
import { api } from '../../../lib/api/client';
import { formatDayMonthIST } from '../../../lib/format/date';
import { fill, fmt, LESSONS_KEY, useLessons, type LessonRow, type LessonsData, type LessonSteps } from './data';

const w = inyoraTab.lessons;
/** With fewer people than this the two numbers say nothing yet. The same number as on the server. */
const FEWEST = 40;

/** What she taught herself (owner, 31 Dec 2026: "it should start improving itself"): each lesson with why, and one tap takes it out. */
export function Lessons({ onSettings }: { onSettings: () => void }) {
  const q = useLessons();
  if (q.isPending) return <SkeletonCard height={200} />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const lessons = d.current?.lessons ?? [];
  return (
    <Card title={w.title}>
      <div data-testid="inyora-lessons">
        {!d.on ? (
          <>
            <p className="iny-text">{w.off}</p>
            {lessons.length > 0 && <p className="iny-text iny-gap">{w.offKept}</p>}
            <Button variant="primary" className="iny-tap" onClick={onSettings}>
              {w.offButton}
            </Button>
          </>
        ) : (
          <>
            <p className="iny-lead">{lessons.length === 0 ? w.none : lessons.length === 1 ? w.usesOne : fill(w.uses, { n: fmt(lessons.length) })}</p>
            <p className="iny-text">{fill(w.next, { n: fmt(d.chatsRead), total: fmt(d.learnsAfter) })}</p>
          </>
        )}
        {lessons.length > 0 && (
          <ol className="iny-rows iny-rows--numbered">
            {lessons.map((l, i) => (
              <OneLesson key={l.id} lesson={l} no={i + 1} />
            ))}
          </ol>
        )}
        {d.on && d.current && <Helped now={d.current.steps} before={d.current.before} />}
        <Before d={d} />
        <p className="iny-text iny-gap">{w.limits}</p>
      </div>
    </Card>
  );
}

function OneLesson({ lesson, no }: { lesson: LessonRow; no: number }) {
  const queryClient = useQueryClient();
  const [sure, setSure] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.post<LessonsData>(`/sales-bot/lessons/${encodeURIComponent(lesson.id)}/remove`, {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: LESSONS_KEY }),
  });
  return (
    <li>
      <span className="iny-step__no" aria-hidden="true">{no}</span>
      <div className="iny-rows__main">
        {lesson.text}
        <div className="ceo-sub">{fill(w.why, { why: lesson.why })}</div>
        {remove.isError && <ErrorState error={remove.error} compact />}
        {sure ? (
          <div className="iny-gap">
            <span className="iny-text">{w.sure} </span>
            <Button variant="danger" className="iny-tap" loading={remove.isPending} onClick={() => remove.mutate()}>
              {w.yes}
            </Button>{' '}
            <Button className="iny-tap" disabled={remove.isPending} onClick={() => setSure(false)}>
              {w.no}
            </Button>
          </div>
        ) : (
          <button type="button" className="ceo-linkbtn iny-more" aria-label={`${w.remove}: ${lesson.text}`} onClick={() => setSure(true)}>
            {w.remove}
          </button>
        )}
      </div>
    </li>
  );
}

const share = (n: number, of: number) => `${Math.round((n / of) * 100)}%`;

function Helped({ now, before }: { now: LessonSteps; before: LessonSteps }) {
  if (now.replied < FEWEST || before.replied < FEWEST) return <p className="iny-text iny-gap">{fill(w.tooEarly, { n: fmt(now.replied) })}</p>;
  const line = (words: string, key: 'link' | 'page') => (
    <div className="iny-money__row">
      <span>{words}</span>
      <strong className="iny-nowrap">{fill(w.beforeNow, { before: share(before[key], before.replied), now: share(now[key], now.replied) })}</strong>
    </div>
  );
  return (
    <div className="iny-money iny-gap" data-testid="lessons-helped">
      <strong>{w.helped}</strong>
      {line(w.gotLink, 'link')}
      {line(w.finishedPage, 'page')}
    </div>
  );
}

function Before({ d }: { d: LessonsData }) {
  const old = d.history.filter((h) => h.endReason === 'worse' && h.added.length > 0);
  if (old.length === 0) return null;
  return (
    <div className="iny-gap" data-testid="lessons-taken-back">
      <strong>{w.takenBack}</strong>
      <ul className="iny-rows">
        {old.flatMap((h) => h.added.map((text) => (
          <li key={`${h.version}${text}`}>
            <div className="iny-rows__main">
              {text}
              {h.endedAt && <div className="ceo-sub">{formatDayMonthIST(new Date(h.endedAt))}</div>}
            </div>
          </li>
        )))}
      </ul>
    </div>
  );
}
