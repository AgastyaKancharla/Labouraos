import { Fragment, type ReactNode } from 'react';

/**
 * How one person fits one job (owner, 22 Dec 2026): same or related work, the gaps, and the questions to ask. The
 * server decides all of it (GET /matches/...); this only shows it. Used by the Matches tab and the CEO vacancy page.
 */
export interface Fit {
  why: string[];
  missing: string[];
  salaryNearMiss: boolean;
  distanceKm: number | null;
  tier?: 'same' | 'related';
  ask?: string[];
  farAway?: boolean;
  salaryGap?: boolean;
}

/** How far he lives from the shop, already worded by the server (owner, 26 Dec 2026): never a number the server did not work out. */
export interface Distance {
  kind: 'exact' | 'area' | 'unknown';
  km: number | null;
  text: string;
}

export type MatchGroup = 'ready' | 'not_paid' | 'related' | 'short' | 'hard_to_reach';
const GROUPS: Array<[MatchGroup, string]> = [
  ['ready', 'Ready'],
  ['not_paid', 'Would fit but not paid'],
  ['related', 'Related work: ask first'],
  ['short', 'Close but something is short'],
  // Owner, 26 Dec 2026: three tries on three days: last, so the agent starts with people who answer.
  ['hard_to_reach', 'Hard to reach'],
];

/** Same work with nothing to ask first: only then is a person "Ready" for this job. */
export function cleanFit(fit: Fit): boolean {
  return fit.tier !== 'related' && !fit.ask?.length;
}

/** The server already sorts people by group; this puts a heading over each group that has someone. */
export function Grouped<T extends { id: string; group?: MatchGroup }>({ people, children }: { people: T[]; children: (p: T, index: number) => ReactNode }) {
  return (
    <>
      {GROUPS.map(([group, title]) => {
        const rows = people.filter((p) => (p.group ?? 'ready') === group);
        if (!rows.length) return null;
        return (
          <section key={group} className="mt-group" aria-label={title}>
            <h4 className="mt-group__title">{title}</h4>
            {rows.map((p) => (
              <Fragment key={p.id}>{children(p, people.indexOf(p))}</Fragment>
            ))}
          </section>
        );
      })}
    </>
  );
}

/** The distance, big on each person row: "6.2 km straight line" / "about 6 km (his area to the shop)" / "Distance not known, ask his area". */
export function DistanceBig({ distance }: { distance: Distance }) {
  return (
    <span className={`mt-distance mt-distance--${distance.kind}`} data-testid="distance" data-kind={distance.kind}>
      <span aria-hidden="true">📍</span> {distance.text}
    </span>
  );
}

/** The engine's own km fact ("3.2 km", "3.2 km from X (work place)"): the big distance line replaces it. */
const KM_FACT = /^\d+(\.\d+)? km\b/;

/** Chips, the facts that fit, and each question on its own line. */
export function FitLine({ fit, distance }: { fit: Fit; distance?: Distance }) {
  const gap = fit.ask?.find((a) => a.startsWith('Salary gap'));
  const questions = (fit.ask ?? []).filter((a) => a !== gap);
  // The first "why" is the same / related line, shown as the chip.
  const withTier = fit.tier ? fit.why.slice(1) : fit.why;
  const facts = distance ? withTier.filter((w) => !KM_FACT.test(w)) : withTier;
  return (
    <span className="mt-fit">
      {distance && <DistanceBig distance={distance} />}
      <span className="mt-chips">
        {fit.tier && <span className={`mt-pill ${fit.tier === 'same' ? 'mt-good' : 'mt-info'}`}>{fit.tier === 'same' ? 'Same work' : 'Related work: ask “will you do this job?”'}</span>}
        {gap && <span className="mt-pill mt-warn">{gap}</span>}
        {fit.farAway && <span className="mt-pill mt-warn">A bit far</span>}
      </span>
      <span className="mt-why">
        {facts.join(' · ')}
        {fit.missing.length > 0 && <span className="mt-missing"> · Missing: {fit.missing.join(', ')}</span>}
      </span>
      {questions.map((q) => (
        <span key={q} className="mt-ask">Ask: {q}</span>
      ))}
      {fit.salaryGap && <span className="mt-ask">Ask the business to raise the pay</span>}
    </span>
  );
}

export function NobodyYet({ why }: { why?: string[] }) {
  return (
    <span className="mt-nobody">
      <b>Nobody yet</b>
      {why?.length ? ` · ${why.join(' · ')}` : ''}
    </span>
  );
}
