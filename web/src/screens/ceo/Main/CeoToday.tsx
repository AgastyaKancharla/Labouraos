import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useScreenPath } from '../../../portals/PortalContext';
import type { HrToday } from '../../hr/_kit/today';
import { MiniTile } from '../_kit/MiniTile';
import { complaintsSummaryQuery, hrTodayQuery } from '../_kit/needsYou';
import type { CcPipeline, CcVerticals } from './useCommandCenter';

/**
 * C-1: the "Today" row on top of the CEO Command Center: four small icon tiles (owner, 18 Dec 2026: "staff today,
 * jobs, calls today, field, make them small icons"). Read-only: every number comes from a route the CEO already
 * uses and every tile opens the screen behind it. The "Needs you" list that sat here moved into the bell (owner,
 * 18 Dec 2026: "remove it and keep it in the bell"): see `_kit/needsYou.ts` and `portals/notifications.ts`.
 *
 * GET /hr/today and GET /complaints/summary are asked with the same keys as the HR page, the Complaints page and
 * the CEO's bell, so on the real page each is asked once.
 */

// Kept for older imports: the keys now live with the "Needs you" rows.
export { buildNeedsYou, ceoTodayKeys, type NeedRow } from '../_kit/needsYou';

/** The two requests the Command Center shares with the bell. A failed one is never retried: its tile stays out. */
export function useCeoToday() {
  const hr = useQuery(hrTodayQuery);
  const complaints = useQuery(complaintsSummaryQuery);
  return { hr, complaints };
}
export type CeoTodayData = ReturnType<typeof useCeoToday>;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

type Q<T> = Pick<UseQueryResult<T>, 'data' | 'isPending' | 'isError'>;

/** "Today" at the top of the Command Center: four small tiles for today. */
export function CeoToday({ verticals, pipeline, today, filledWhen }: { verticals: Q<CcVerticals>; pipeline: Q<CcPipeline>; today: { hr: Q<HrToday> }; filledWhen: string }) {
  const to = useScreenPath();
  const v = verticals.data;
  const p = pipeline.data;
  const attendance = today.hr.data?.attendance ?? null;
  if (!v && !attendance) return null;

  return (
    <section className="lb-section ceo-today" aria-labelledby="cc-today" data-testid="ceo-today">
      <div className="eyebrow" id="cc-today">
        Today
      </div>
      <div className="ceo-minis" aria-label="Today in numbers">
        {attendance && <MiniTile to={to('C-Att-Live')} icon="attendance" tone="t-royal" label="Staff today" value={attendance.signedIn} detail={[`${attendance.signedIn} signed in`, `${attendance.onLeave} on leave`, `${attendance.notIn} not in yet`]} testId="cc-staff-today" />}
        {v && (
          <MiniTile
            to={to('C-Vacancies')}
            icon="vacancies"
            tone="t-gold"
            label="Jobs open"
            value={v.vacancies.open}
            detail={[`${v.vacancies.positions} ${plural(v.vacancies.positions, 'position', 'positions')}`, p ? `${p.businesses.filled} filled ${filledWhen}` : '']}
            testId="cc-jobs-open"
          />
        )}
        {v && <MiniTile to={to('C-CallCenter')} icon="callCenter" tone="t-cyan" label="Calls we made" value={v.callCenter.callsMade} detail={[`${v.callCenter.madePickedUp} picked up · ${v.callCenter.connectPercent}%`, `${v.callCenter.missedWaiting} missed calls waiting`]} testId="cc-calls-today" />}
        {v && (
          <MiniTile
            to={to('C-FieldOps')}
            icon="fieldOps"
            tone="t-orange"
            label="Field visits today"
            value={v.fieldOps.visitsToday}
            detail={[`${v.fieldOps.agentsInField} ${plural(v.fieldOps.agentsInField, 'agent', 'agents')} in the field`]}
            testId="cc-field-today"
          />
        )}
      </div>
    </section>
  );
}
