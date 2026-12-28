import type { ReactNode } from 'react';
import { formatDayMonthIST, istStartOfDay } from '../../../../lib/format/date';
import { periodRangeLabel, type Period } from '../../../../lib/period';
import './home.css';

/** The pieces every Home section is made of: numbered header, fixed-height scroll box, grey check line. */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The days a section's numbers are for: "Saturday 26 Dec" for one day, else "1–7 Dec". */
export function periodDaysLabel(period: Period): string {
  if (period.from !== period.to) return periodRangeLabel(period);
  return `${WEEKDAYS[new Date(`${period.from}T00:00:00.000Z`).getUTCDay()]} ${formatDayMonthIST(istStartOfDay(period.from))}`;
}

export function HomeSection({ n, title, description, children }: { n: number; title: string; description: ReactNode; children: ReactNode }) {
  return (
    <section className="h-section" aria-labelledby={`h-sec-${n}`} data-testid={`home-section-${n}`}>
      <div className="h-sec">
        <span className="h-sec__n" aria-hidden="true">
          {n}
        </span>
        <div>
          <h2 className="h-sec__t" id={`h-sec-${n}`}>
            {title}
          </h2>
          <div className="h-sec__d">{description}</div>
        </div>
      </div>
      {children}
    </section>
  );
}

/** A box that never grows past `height` pixels: the rest scrolls inside it. No height: only wide content scrolls. */
export function ScrollBox({ height, label, testId, children }: { height?: number; label: string; testId?: string; children: ReactNode }) {
  return (
    <div className="h-scroll" style={{ maxHeight: height }} role="region" aria-label={label} tabIndex={0} data-testid={testId}>
      {children}
    </div>
  );
}

/** The sum behind a number, in grey monospace: "499 + 99 = 598". */
export function CheckLine({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div className="h-chk" data-testid={testId}>
      {children}
    </div>
  );
}
