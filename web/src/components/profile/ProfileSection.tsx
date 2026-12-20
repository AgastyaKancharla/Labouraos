import { useId, useState, type ReactNode } from 'react';
import './profile.css';

/**
 * A compact titled section below the profile top: a small heading with an optional count, and an
 * optional collapse (open by default, so nothing is hidden unless the page asks for it).
 */
export function ProfileSection({
  title,
  count,
  collapsible = false,
  defaultOpen = true,
  wide = false,
  testId,
  children,
}: {
  title: ReactNode;
  count?: number;
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Spans both columns (tables, the history). */
  wide?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const heading = (
    <>
      <span>{title}</span>
      {typeof count === 'number' && <span className="pf-section__count">{count}</span>}
    </>
  );
  return (
    <section className={`pf-section card${wide ? ' pf-section--wide' : ''}`} data-testid={testId}>
      <h2 className="h2 pf-section__title">
        {collapsible ? (
          <button type="button" className="pf-section__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
            {heading}
            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
          </button>
        ) : (
          heading
        )}
      </h2>
      {(!collapsible || open) && (
        <div className="pf-section__body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}

/** The two-column grid of sections (one column under 1100 px). */
export function ProfileGrid({ children }: { children: ReactNode }) {
  return <div className="pf-grid">{children}</div>;
}
