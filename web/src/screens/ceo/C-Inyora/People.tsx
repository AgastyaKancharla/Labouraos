import { useEffect, useState } from 'react';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { inyoraEn, inyoraTab } from '../../../i18n/inyora';
import { formatDateTimeIST } from '../../../lib/format/date';
import type { Period } from '../../../lib/period';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
import { SearchField, SelectFilter } from '../_kit/kit';
import { ContactedButton, LastCallLine } from './Contacted';
import { fill, fmt, PEOPLE_LINES, usePeople, type InyoraPersonRow, type InyoraPlace, type PeopleLine, type StoppedKey } from './data';
import { whyText } from './Overview';

const w = inyoraTab.people;
const PAGE = 30;
const PLACE_TONE: Record<InyoraPlace, StatusTone> = { paid: 'good', free_done: 'good', link_open: 'info', talking: 'blue', quiet: 'muted', with_team: 'warn', said_no: 'muted' };

/** The people behind any number of the page: one list, one filter, a card each (a wide table does not fit a phone). */
export function People({ line, stop, period, onLine }: { line: PeopleLine; stop: StoppedKey | null; period: Period; onLine: (line: PeopleLine) => void }) {
  const q = usePeople(line, period);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [line, stop, search, period.from, period.to]);
  const loaded = q.data?.people ?? [];
  const words = search.trim().toLowerCase();
  const rows = loaded.filter((p) => (!stop || p.stoppedAt === stop) && (!words || `${p.name ?? ''} ${p.code ?? ''}`.toLowerCase().includes(words)));
  const narrowed = Boolean(stop || words);
  const count = q.data?.count ?? 0;
  return (
    <Card title={w.title} aside={line === 'needs_team' ? w.allDays : undefined}>
      <div className="iny-filters">
        <SelectFilter label={w.show} value={line} onChange={(v) => onLine(v as PeopleLine)} options={PEOPLE_LINES.map((l) => ({ value: l, label: w.lines[l] }))} />
        <SearchField label={w.search} value={search} onChange={setSearch} placeholder={w.searchHint} />
      </div>
      {stop && (
        <p className="iny-only">
          <span>{fill(w.onlyStopped, { what: (inyoraTab.stopped[stop] ?? stop).toLowerCase() })}</span>
          <button type="button" className="ceo-linkbtn" onClick={() => onLine(line)}>
            {w.clear}
          </button>
        </p>
      )}
      {q.isPending ? (
        <SkeletonCard height={200} />
      ) : !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} compact />
      ) : (
        <div data-testid="inyora-people">
          <p className="iny-text" aria-live="polite">
            {rows.length === 0 ? (narrowed ? w.noMatch : w.none) : fill(w.showing, { shown: fmt(Math.min(shown, rows.length)), count: fmt(narrowed ? rows.length : count) })}
          </p>
          {count > loaded.length && <p className="iny-text">{fill(w.loadedOnly, { n: fmt(loaded.length) })}</p>}
          <ul className="iny-people">
            {rows.slice(0, shown).map((p) => (
              <Person key={p.conversationId} p={p} />
            ))}
          </ul>
          {rows.length > shown && <Button onClick={() => setShown(shown + PAGE)}>{fill(w.more, { n: fmt(Math.min(PAGE, rows.length - shown)) })}</Button>}
        </div>
      )}
      <CountsLine>{w.counts}</CountsLine>
    </Card>
  );
}

function Person({ p }: { p: InyoraPersonRow }) {
  const to = useScreenPath();
  const name = p.name ?? inyoraEn.noName;
  return (
    <li className="iny-person">
      <div className="iny-person__head">
        <div>
          <strong>{name}</strong> {p.code && <span className="ceo-sub">{p.code}</span>}
        </div>
        <StatusPill tone={PLACE_TONE[p.place] ?? 'muted'}>{inyoraEn[p.place] ?? p.place}</StatusPill>
      </div>
      {p.link && <div>{`${inyoraEn.link[p.link] ?? p.link}: ${p.linkDone ? inyoraEn.done : inyoraEn.notDone}`}</div>}
      {p.stoppedAt && <div>{fill(w.stoppedAt, { what: (inyoraTab.stopped[p.stoppedAt] ?? p.stoppedAt).toLowerCase() })}</div>}
      {p.place === 'with_team' && <div>{whyText(p.handoverReason)}</div>}
      {p.waitingForTeam && <div className="iny-waits">{w.waitsForTeam}</div>}
      <LastCallLine p={p} />
      <div className="iny-person__foot">
        <span className="ceo-sub">{p.lastAt ? fill(w.last, { when: formatDateTimeIST(p.lastAt) }) : ''}</span>
        <div className="iny-rows__do">
          {p.waitingForTeam && <ContactedButton p={p} />}
          <ButtonLink to={`${to('CA18-WhatsApp')}?c=${p.conversationId}`} aria-label={`${inyoraEn.open}: ${name}`}>
            {inyoraEn.open}
          </ButtonLink>
        </div>
      </div>
    </li>
  );
}
