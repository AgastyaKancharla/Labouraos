import { TradeResolver } from '../trade/related-trades';
import { PreviewSeeker, PreviewVacancy, assessFit } from '../matches/match-preview.rules';
import { DEFAULT_MATCH_KM, anywhereApplies, matchKm, originsInMatchRange, travelOrigins, travelReach } from '../vacancy/travel-distance';
import { FitLabel } from './matchmaking.types';

/**
 * How well a person fits a vacancy on the matchmaker desk (owner, 28 Dec 2026). Rules only: no score, no AI. Work, age,
 * gender, language, licence, shift and "this business already said no" keep a person out, as on the Matches tab. Distance and
 * pay only label the fit, so the agent can ask; but nobody further than 20 km is listed unless he said he can travel more or will move (owner, 1 Jan 2027, travel-distance.ts). The distance is the ONE helper (travel-distance.ts).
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
  /** Owner, 28 Dec 2026: the work place the distance is measured from ("3.2 km from Koramangala (work place)"); null = home. */
  fromArea?: string | null;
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
  // His own limit and pay are lifted for the engine's other rules (the 20 km rule stays), then worked out here.
  const travelKm = seeker.travelDistanceKm ?? DEFAULT_MATCH_KM;
  const lifted = (seeker.preferredAreas ?? []).map((a) => ({ ...a, km: matchKm(a.km ?? travelKm) }));
  const assessed = assessFit({ ...seeker, preferredAreas: lifted, travelDistanceKm: matchKm(travelKm), guaranteeFloorPaise: 0 }, vacancy, policy, now, resolver);
  if (!assessed || !('fit' in assessed)) return null;
  // Each place against its own km; "anywhere in the city" counts every job in his city as within.
  const anywhere = anywhereApplies(seeker, vacancy.city);
  const places = travelOrigins(seeker, seeker.preferredAreas);
  const pinned = vacancy.latitude !== null && vacancy.longitude !== null;
  const range = originsInMatchRange(places, vacancy.latitude ?? 0, vacancy.longitude ?? 0, travelKm, anywhere);
  // Too far for everybody but the person who will move: then the real distance is shown.
  const reach = pinned ? travelReach(range.tooFar ? places : range.near, vacancy.latitude!, vacancy.longitude!, travelKm, anywhere) : null;
  const distanceKm = reach ? Math.round(reach.distanceKm * 10) / 10 : null;
  const days = policy.salaryDaysPerMonth;
  return {
    ...fitLabel({
      distanceKm,
      limitKm: anywhere && distanceKm !== null ? Math.max(distanceKm, reach?.limitKm ?? 0) : reach?.limitKm ?? travelKm,
      floorPaise: seeker.guaranteeFloorPaise ?? monthly(seeker.minSalary, seeker.salaryPeriod, days),
      topPaise: monthly(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, days),
    }),
    related: assessed.fit.tier === 'related',
    fromArea: reach?.origin.area ?? null,
  };
}

/**
 * What the booking form warns about once both said yes: nothing here blocks. The same rules as the booking itself
 * (matching.service.ts). Null when distance and pay both fit. limitKm is set only when he is over it.
 */
export function bothYesGap(
  seeker: Parameters<typeof travelOrigins>[0] & Parameters<typeof anywhereApplies>[0] & Pick<PreviewSeeker, 'preferredAreas' | 'travelDistanceKm' | 'guaranteeFloorPaise' | 'minSalary' | 'salaryPeriod'>,
  vacancy: Pick<PreviewVacancy, 'city' | 'latitude' | 'longitude' | 'salaryMinPaise' | 'salaryMaxPaise' | 'salaryPeriod'>,
  policy: Pick<Policy, 'salaryDaysPerMonth'>,
) {
  const anywhere = anywhereApplies(seeker, vacancy.city);
  const reach = vacancy.latitude !== null && vacancy.longitude !== null
    ? travelReach(travelOrigins(seeker, seeker.preferredAreas), vacancy.latitude, vacancy.longitude, seeker.travelDistanceKm ?? DEFAULT_MATCH_KM, anywhere)
    : null;
  const days = policy.salaryDaysPerMonth;
  const payNotSet = vacancy.salaryMinPaise === null;
  const floorPaise = seeker.guaranteeFloorPaise ?? monthly(seeker.minSalary, seeker.salaryPeriod, days);
  const payGapPaise = payNotSet ? 0 : Math.max(0, floorPaise - monthly(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise!, vacancy.salaryPeriod, days));
  const distanceUnknown = reach === null ? 'place' as const : !reach.within && reach.limitKm === null ? 'limit' as const : null;
  const over = reach && !reach.within && reach.limitKm !== null ? { km: Math.round((reach.distanceKm - reach.limitKm) * 10) / 10, limit: reach.limitKm } : null;
  const kmOverLimit = over && over.km > 0 ? over.km : 0;
  if (!kmOverLimit && !payGapPaise && !distanceUnknown && !payNotSet) return null;
  return { kmOverLimit, limitKm: kmOverLimit ? over!.limit : null, payGapPaise, distanceUnknown, payNotSet };
}

export const LABEL_ORDER: readonly FitLabel[] = ['full', 'close', 'weak'];

/**
 * The name of a kind of work on tab 1. Tab 2 shows each vacancy's own words ("Salesman"), tab 1 groups them under the
 * listed trade ("Retail staff"), so the owner could not find Salesman there: both names are shown.
 */
export function workLabel(listed: string, typed: readonly string[]): string {
  const seen = new Set([listed.trim().toLowerCase()]);
  const others = typed.map((t) => t.trim()).filter((t) => !seen.has(t.toLowerCase()) && Boolean(seen.add(t.toLowerCase())));
  return others.length ? `${listed} (${others.join(', ')})` : listed;
}
