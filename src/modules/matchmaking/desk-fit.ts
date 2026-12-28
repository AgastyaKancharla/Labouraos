import { TradeResolver } from '../trade/related-trades';
import { PreviewSeeker, PreviewVacancy, assessFit } from '../matches/match-preview.rules';
import { nearestTravelOrigin, travelOrigins } from '../vacancy/travel-distance';
import { FitLabel } from './matchmaking.types';

/**
 * How well a person fits a vacancy on the matchmaker desk (owner, 28 Dec 2026). Rules only: no score, no AI. Work, age,
 * gender, language, licence, shift and "this business already said no" keep a person out, as on the Matches tab. Distance and
 * pay never do: they only label the fit, so the agent can ask. The distance is the ONE helper (travel-distance.ts).
 */
export interface DeskFit {
  label: FitLabel;
  /** Related work, not the same trade: ask first. */
  related: boolean;
  distanceKm: number | null;
  /** null when his travel distance or one of the two places is not known. */
  withinTravel: boolean | null;
  kmOverLimit: number;
  /** His minimum less the vacancy's top pay, a month; 0 when it fits. */
  payGapPaise: number;
}

/** Over the limit but still worth asking: 1.5 times it, or 3 km more (the Matches tab's "a bit far"). */
const FAR_TIMES = 1.5;
const FAR_EXTRA_KM = 3;
/** Pay within 10% of his ask is a small gap; under 70% of it is weak. */
const SMALL_GAP = 0.9;
const HUGE_GAP = 0.7;

type Policy = { salaryDaysPerMonth: number; adultMinimumAge: number };
const monthly = (amount: number, period: string | null, days: number) => (period === 'daily' ? amount * days : amount);

export function fitLabel(input: { distanceKm: number | null; limitKm: number | null; floorPaise: number; topPaise: number }): Omit<DeskFit, 'related'> {
  const { distanceKm, limitKm, floorPaise, topPaise } = input;
  const known = distanceKm !== null && limitKm !== null;
  const withinTravel = known ? distanceKm <= limitKm : null;
  const kmOverLimit = known && !withinTravel ? Math.round((distanceKm - limitKm) * 10) / 10 : 0;
  const payGapPaise = Math.max(0, floorPaise - topPaise);
  const far = known && distanceKm > Math.max(limitKm * FAR_TIMES, limitKm + FAR_EXTRA_KM);
  const huge = topPaise < floorPaise * HUGE_GAP;
  const bigGap = topPaise < floorPaise * SMALL_GAP;
  const label: FitLabel = far || huge || (withinTravel === false && bigGap) ? 'weak' : withinTravel === true && payGapPaise === 0 ? 'full' : 'close';
  return { label, distanceKm, withinTravel, kmOverLimit, payGapPaise };
}

export function deskFit(seeker: PreviewSeeker, vacancy: PreviewVacancy, policy: Policy, now: Date, resolver: TradeResolver): DeskFit | null {
  // Distance and pay are lifted for the engine's other rules, then worked out here.
  const assessed = assessFit({ ...seeker, travelDistanceKm: null, guaranteeFloorPaise: 0 }, vacancy, policy, now, resolver);
  if (!assessed || !('fit' in assessed)) return null;
  const nearest = vacancy.latitude !== null && vacancy.longitude !== null
    ? nearestTravelOrigin(travelOrigins(seeker, seeker.preferredAreas), vacancy.latitude, vacancy.longitude)
    : null;
  const days = policy.salaryDaysPerMonth;
  return {
    ...fitLabel({
      distanceKm: nearest ? Math.round(nearest.distanceKm * 10) / 10 : null,
      limitKm: seeker.travelDistanceKm,
      floorPaise: seeker.guaranteeFloorPaise ?? monthly(seeker.minSalary, seeker.salaryPeriod, days),
      topPaise: monthly(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, days),
    }),
    related: assessed.fit.tier === 'related',
  };
}

export const LABEL_ORDER: readonly FitLabel[] = ['full', 'close', 'weak'];
