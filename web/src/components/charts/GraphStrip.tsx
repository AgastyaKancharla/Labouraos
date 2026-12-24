import './charts.css';
import { Children, useCallback, useId, useRef, useState, type ReactNode } from 'react';
import { formatTimeIST } from '../../lib/format/date';
import { SkeletonCard } from '../Skeleton';

type Days = 14 | 30;

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* a private window or full storage: the choice just is not remembered */
  }
}

/**
 * The remembered choices of one strip: how many days, and whether it is hidden. Kept in localStorage
 * (`lb.graphs.<storageKey>.open`, `lb.graphs.days`); the open/closed choice is per page, the days are shared.
 */
export function useGraphStripState(storageKey: string): { days: Days; setDays: (d: Days) => void; open: boolean; setOpen: (o: boolean) => void } {
  const openKey = `lb.graphs.${storageKey}.open`;
  const daysKey = 'lb.graphs.days';
  const [days, setDaysState] = useState<Days>(() => (readStored(daysKey) === '30' ? 30 : 14));
  const [open, setOpenState] = useState<boolean>(() => readStored(openKey) !== 'false');
  const setDays = useCallback((d: Days) => {
    setDaysState(d);
    writeStored(daysKey, String(d));
  }, []);
  const setOpen = useCallback(
    (o: boolean) => {
      setOpenState(o);
      writeStored(openKey, o ? 'true' : 'false');
    },
    [openKey],
  );
  return { days, setDays, open, setOpen };
}

/** One chart inside the strip: a small title (and a grey aside such as "right now") over the chart. */
export function GraphPanel(props: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="gp" aria-label={props.title}>
      <div className="gp-head">
        <h3 className="gp-title">{props.title}</h3>
        {props.aside && <span className="gp-aside">{props.aside}</span>}
      </div>
      {props.children}
    </section>
  );
}

/**
 * The card around the charts: a summary line that is always visible, a 14 | 30 days toggle, Hide / Show graphs,
 * and the charts. On a phone the charts are one row you swipe sideways ("1 of 3"); from 900 px they sit in three
 * columns. While loading it shows a placeholder, on error a line with Retry (the page below keeps working).
 */
export function GraphStrip(props: {
  storageKey: string;
  summary: ReactNode;
  days: Days;
  onDays: (d: Days) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  note?: ReactNode;
  asOf?: string;
  children: ReactNode;
}) {
  const { storageKey, summary, days, onDays, open, onOpen, loading, error, onRetry, note, asOf, children } = props;
  const bodyId = `${useId()}-${storageKey}`;
  const rowRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const count = Children.toArray(children).length;
  const hasError = error !== null && error !== undefined && error !== false;

  const onScroll = () => {
    const row = rowRef.current;
    if (!row || count < 2) return;
    const step = (row.scrollWidth - row.clientWidth) / (count - 1);
    if (step <= 0) return;
    setPage(Math.min(count - 1, Math.max(0, Math.round(row.scrollLeft / step))));
  };
  const goTo = (i: number) => {
    const row = rowRef.current;
    if (!row || count < 2) return;
    const step = (row.scrollWidth - row.clientWidth) / (count - 1);
    setPage(i);
    try {
      row.scrollTo?.({ left: step * i, behavior: 'smooth' });
    } catch {
      row.scrollLeft = step * i;
    }
  };

  let asOfText: string | null = null;
  if (asOf) {
    try {
      asOfText = `As of ${formatTimeIST(asOf)}`;
    } catch {
      asOfText = null;
    }
  }

  return (
    <section className="panel gs" aria-label="Graphs" data-graph-strip={storageKey}>
      <div className="gs-head">
        <div className="gs-title">
          <h2 className="h2">Graphs</h2>
          <p className="gs-summary">{summary}</p>
        </div>
        <div className="gs-controls">
          {open && (
            <div className="gs-seg" role="group" aria-label="Days shown">
              {([14, 30] as const).map((d) => (
                <button key={d} type="button" className={d === days ? 'seg on' : 'seg'} aria-pressed={d === days} onClick={() => onDays(d)}>
                  {d} days
                </button>
              ))}
            </div>
          )}
          <button type="button" className="btn2 gs-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => onOpen(!open)}>
            {open ? 'Hide graphs' : 'Show graphs'}
          </button>
        </div>
      </div>

      {open && (
        <div id={bodyId} className="gs-body">
          {hasError ? (
            <div className="gs-error">
              <p>The graphs could not load.</p>
              <button type="button" className="btn2" onClick={onRetry}>
                Retry
              </button>
            </div>
          ) : loading ? (
            <SkeletonCard height={300} />
          ) : (
            <>
              <div className="gs-row" ref={rowRef} onScroll={onScroll}>
                {children}
              </div>
              {count > 1 && (
                <div className="gs-dots">
                  {Array.from({ length: count }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      className={i === page ? 'gs-dot on' : 'gs-dot'}
                      aria-label={`Show chart ${i + 1} of ${count}`}
                      aria-current={i === page ? 'true' : undefined}
                      onClick={() => goTo(i)}
                    />
                  ))}
                  <span className="gs-dots-n" aria-hidden="true">
                    {page + 1} of {count}
                  </span>
                </div>
              )}
              {(note || asOfText) && (
                <p className="gs-note">
                  {note}
                  {note && asOfText ? ' ' : ''}
                  {asOfText && <span className="gs-asof">{asOfText}.</span>}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
