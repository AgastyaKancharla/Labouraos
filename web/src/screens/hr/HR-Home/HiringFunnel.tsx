import { ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useScreenPath } from '../../../portals/PortalContext';
import { HBar } from '../../ceo/_kit/kit';
import { STAGE_NAME } from '../_kit/hiring';
import { FUNNEL_STAGES, type HrToday } from '../_kit/today';
import './today.css';

/** Plan 4.1 D: one bar per hiring stage, Applied to Joined, and the seats still open. Counts only, no candidate names. */
export function HiringFunnel({ hiring }: { hiring: HrToday['hiring'] }) {
  const to = useScreenPath();
  const stages = FUNNEL_STAGES.map((key) => ({ key, label: STAGE_NAME[key] ?? key, n: hiring.byStage?.[key] ?? 0 }));
  const max = Math.max(0, ...stages.map((s) => s.n));
  const seats = hiring.openSeats > 0 ? `Open seats: ${hiring.openSeats} in ${hiring.openings} ${hiring.openings === 1 ? 'opening' : 'openings'}` : null;
  return (
    <Card title="Hiring" aside={max > 0 ? <ButtonLink to={to('HR-Candidates')}>Open candidates</ButtonLink> : undefined}>
      {seats ? <p className="hr-today-note">{seats}</p> : null}
      {max === 0 ? (
        <div className="hr-today-empty" role="status">
          <span>No candidates yet. Add an opening, then add candidates.</span>
          <div className="hr-today-actions">
            <ButtonLink variant="primary" size="regular" to={to('HR-Openings')}>
              Add an opening
            </ButtonLink>
          </div>
        </div>
      ) : (
        <div role="group" aria-label="Hiring stages">
          {stages.map((s) => (
            <HBar key={s.key} label={s.label} value={s.n} max={max} right={s.n} name="Candidates" meaning="Candidates at this stage of hiring right now." />
          ))}
        </div>
      )}
    </Card>
  );
}
