import './profile.css';
import type { ReactNode } from 'react';

/**
 * One box of a one-page profile: a heading, what sits beside it, and a body. `height` is one of the fixed sizes in
 * profile.css; the body then scrolls inside, so the page never grows with what is in the box (owner, 28 Dec 2026).
 */
export function Box({ id, title, aside, height, children, testId }: { id?: string; title: string; aside?: ReactNode; height?: 'h-reach' | 'h-jobs' | 'h-hits' | 'h-time'; children: ReactNode; testId?: string }) {
  return (
    <section id={id} className={`c${height ? ` ${height}` : ''}`} aria-label={title} data-testid={testId}>
      <div className="hd">
        <h2 className="t">{title}</h2>
        {aside}
      </div>
      {height ? <div className="sc">{children}</div> : children}
    </section>
  );
}
