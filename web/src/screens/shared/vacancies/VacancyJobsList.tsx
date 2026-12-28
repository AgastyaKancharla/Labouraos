import type { ReactNode } from 'react';
import { StatusPill } from '../../../components/Badge';
import { CAN_BOOK, distanceText, payShort, peopleLeft } from './format';
import type { VacancyRow } from './types';
import './vacancies-list.css';

/**
 * One line per job (owner, locked 28 Dec 2026): work · business and area · distance (only when "Near" is set) · pay ·
 * people still wanted · "Can we book?" · buttons. The header stays and the lines scroll inside a fixed-height box. The CEO
 * page (inside each kind of work) and the call agent page use it.
 */
export function VacancyJobsList({
  rows,
  near,
  actions,
  label,
  boxed = true,
  showWork = true,
}: {
  rows: readonly VacancyRow[];
  near: boolean;
  actions: (row: VacancyRow) => ReactNode;
  label: string;
  /** Its own fixed-height scrolling box; false inside a page's scrolling box. */
  boxed?: boolean;
  showWork?: boolean;
}) {
  const cls = `vl-grid${near ? ' vl-grid--near' : ''}${showWork ? '' : ' vl-grid--nowork'}`;
  return (
    <div className="vl" role="table" aria-label={label}>
      <div className={`${cls} vl-head`} role="row">
        {showWork && <span role="columnheader">Work</span>}
        <span role="columnheader">Business · area</span>
        {near && <span role="columnheader">Distance</span>}
        <span role="columnheader">Pay a month</span>
        <span role="columnheader">People</span>
        <span role="columnheader">Can we book?</span>
        <span role="columnheader" aria-label="Actions" />
      </div>
      <div className={boxed ? 'vl-box' : undefined} data-testid="vl-box">
        {rows.map((r) => (
          <div key={r.id} className={cls} role="row" data-testid="vl-row">
            {showWork && (
              <span role="cell">
                <b>{r.trade}</b>
                <span className="sub">{r.code}</span>
              </span>
            )}
            <span role="cell">
              <b>{r.business.name}</b>
              <span className="sub">📍 {r.area ?? 'Area not saved'}{showWork ? '' : ` · ${r.code}`}</span>
            </span>
            {near && <span role="cell" className="vl-km">{distanceText(r)}</span>}
            <span role="cell"><b>{payShort(r.salaryMinPaise, r.salaryMaxPaise, r.salaryPeriod)}</b></span>
            <span role="cell">{peopleLeft(r)}</span>
            <span role="cell"><StatusPill tone={CAN_BOOK[r.canBook].tone}>{CAN_BOOK[r.canBook].label}</StatusPill></span>
            <span role="cell" className="vl-act">{actions(r)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
