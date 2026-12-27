import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { NavIcon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import type { NavIconName } from '../../../portals/navIcons';
import { CountsLine } from './CountsLine';

/**
 * A small icon tile (owner, 18 Dec 2026: "make them small icons"): icon, number and a short label on one small
 * card, in a row (`<div className="ceo-minis">`), two to a row on a phone. The whole tile opens the screen behind
 * the number. The longer lines that used to sit under the number go in `detail`: shown when the pointer rests on
 * the tile (title) and read out with the link's name.
 */
export function MiniTile({ to, icon, tone, value, label, detail, counts, chip, testId, loading }: { to: string; icon: NavIconName; tone: string; value: ReactNode; label: string; detail?: string[]; counts?: string; chip?: ReactNode; testId?: string; loading?: boolean }) {
  const lines = (detail ?? []).filter(Boolean);
  return (
    <Link to={to} className="ceo-mini" title={lines.length ? `${label}\n${lines.join('\n')}` : label} aria-busy={loading || undefined}>
      <span className={`tile ${tone} ceo-mini__icon`}>
        <NavIcon name={icon} size={15} />
      </span>
      <span className="ceo-mini__body">
        {loading ? (
          <Skeleton width={56} height={18} />
        ) : (
          <span className="ceo-mini__value" data-testid={testId}>
            {value}
          </span>
        )}
        <span className="ceo-mini__label">{label}</span>
        <CountsLine>{counts}</CountsLine>
      </span>
      {chip && <span className="ceo-mini__chip">{chip}</span>}
      {lines.length > 0 && <span className="sr-only"> · {lines.join(' · ')}</span>}
    </Link>
  );
}
