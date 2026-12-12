import { Link } from 'react-router-dom';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useScreenPath } from '../../../portals/PortalContext';
import {
  ROW_SCREEN,
  ROW_SEARCH,
  ROW_TEXT,
  TODAY_PEOPLE_PER_ROW,
  TONE_LABEL,
  buttonText,
  personNote,
  type TodayRow,
  type TodayTone,
} from '../_kit/today';
import './today.css';

const TONE_PILL: Record<TodayTone, StatusTone> = { late: 'crit', due: 'warn', info: 'muted' };

/** A row with nothing to do is never drawn, whatever the server sent. */
export function visibleRows(rows: TodayRow[]): TodayRow[] {
  return rows.filter((r) => r.count > 0 && Object.hasOwn(ROW_TEXT, r.key));
}

/**
 * Plan 4.1 A: "Needs you today". One row per kind of work in the order the server gives (late, then due soon, then
 * information), each with a plain sentence, up to five names with their date and a button to the right screen.
 * When nothing is waiting it is a green card, never a blank space.
 */
export function TodayInbox({ rows }: { rows: TodayRow[] }) {
  const to = useScreenPath();
  const shown = visibleRows(rows);
  if (shown.length === 0) {
    return (
      <Card title="Needs you today">
        <div className="hr-today-empty" role="status">
          <strong>Nothing is waiting for you.</strong>
          <span>Next: add a joiner or check the papers.</span>
          <div className="hr-today-actions">
            <ButtonLink variant="primary" size="regular" to={to('HR-Joiners')}>
              Add a joiner
            </ButtonLink>
            <ButtonLink size="regular" to={to('HR-People')}>
              People
            </ButtonLink>
          </div>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Needs you today" aside="Late first">
      <ul className="hr-today-list" aria-label="Needs you today">
        {shown.map((row) => {
          const screenId = ROW_SCREEN[row.key];
          const people = row.people.slice(0, TODAY_PEOPLE_PER_ROW);
          const more = people.length > 0 ? row.count - people.length : 0;
          return (
            <li key={row.key} className={`hr-today-row hr-today-row--${row.tone}`} data-row={row.key}>
              <div className="hr-today-row__head">
                <StatusPill tone={TONE_PILL[row.tone]}>{TONE_LABEL[row.tone]}</StatusPill>
                <span className="hr-today-row__text">{ROW_TEXT[row.key](row.count, row.detail ?? null)}</span>
              </div>
              {people.length > 0 ? (
                <ul className="hr-today-names" aria-label="Names">
                  {people.map((p) => (
                    <li key={p.id}>
                      <Link to={to('HR-Person', { id: p.id })} title={p.code}>
                        {p.name}
                      </Link>
                      <span>{personNote(row.key, p)}</span>
                    </li>
                  ))}
                  {more > 0 ? <li className="hr-today-more">and {more} more</li> : null}
                </ul>
              ) : null}
              {screenId ? (
                <ButtonLink size="regular" to={`${to(screenId)}${ROW_SEARCH[row.key] ?? ''}`}>
                  {buttonText(screenId)}
                </ButtonLink>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
