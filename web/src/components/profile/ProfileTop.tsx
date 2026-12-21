import type { ReactNode } from 'react';
import './profile.css';

/**
 * The top of every job seeker and business profile (owner, 20 Dec 2026: "one clean layout everywhere"):
 * the person (photo or initials, name, code, status), a grid of the facts that matter, the step tracker,
 * the "next action" line and the button row. Used by the call agent's CA04 and by the CEO, Manager and
 * Team Lead pages, so all four portals read the same. Presentation only: the pages pass in what to show.
 */
export interface ProfileFact {
  label: string;
  value: ReactNode;
  testId?: string;
}

/** A fact with nothing to say is left out, so the grid has no empty cells. */
export function hasFactValue(v: ReactNode): boolean {
  if (v === null || v === undefined || v === false) return false;
  if (typeof v === 'string') return v.trim() !== '' && v.trim() !== '—';
  return true;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

export interface ProfileTopProps {
  name: string;
  code?: string;
  /** Next to the name (the "app sign-up" badge). */
  badge?: ReactNode;
  /** The status pill on the right of the name row. */
  status?: ReactNode;
  /** Replaces the initials avatar, name and code block (the CEO pages show the photo block here). */
  lead?: ReactNode;
  facts: ProfileFact[];
  /** The step tracker (JobSeekerSteps or BusinessSteps). */
  tracker?: ReactNode;
  /** The "next action" lines: why he is on the list, StuckBox, warnings. */
  next?: ReactNode;
  /** The action button row. */
  actions?: ReactNode;
  testId?: string;
}

export function ProfileTop({ name, code, badge, status, lead, facts, tracker, next, actions, testId = 'profile-top' }: ProfileTopProps) {
  const shown = facts.filter((f) => hasFactValue(f.value));
  return (
    <section className="pf-top card" data-testid={testId} aria-label={name}>
      <div className="pf-top__who">
        {lead ?? (
          <>
            <div className="av lb-ca-avatar pf-top__avatar" aria-hidden="true">
              {initials(name)}
            </div>
            <div className="pf-top__name">
              <h2 className="h1">
                {name}
                {badge}
              </h2>
              {code && <div className="code pf-top__code">{code}</div>}
            </div>
          </>
        )}
        {status && <div className="pf-top__status">{status}</div>}
      </div>
      {shown.length > 0 && (
        <dl className="pf-facts" data-testid="profile-facts">
          {shown.map((f) => (
            <div className="pf-fact" key={f.label} data-testid={f.testId}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {next && <div className="pf-top__next">{next}</div>}
      {tracker && <div className="pf-top__tracker">{tracker}</div>}
      {actions && <div className="pf-top__actions">{actions}</div>}
    </section>
  );
}
