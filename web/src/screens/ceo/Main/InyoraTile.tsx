import type { MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { inyoraEn as w } from '../../../i18n/inyora';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { LIVE_REFRESH } from '../../../lib/liveRefresh';
import type { Period } from '../../../lib/period';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
import { HOME_QUERY_KEY } from './home/useHomeQuery';

/** The same names as the server's lines (src/modules/sales-bot/sales-bot-tile.rules.ts): a number and its list use one rule. */
export type InyoraLine =
  | 'registered' | 'consent' | 'consent_done' | 'consent_not_done' | 'payment' | 'payment_done' | 'payment_not_done' | 'agreement' | 'agreement_done' | 'agreement_not_done'
  | 'paid' | 'free_done' | 'link_open' | 'talking' | 'quiet' | 'with_team' | 'said_no';
type Place = 'paid' | 'free_done' | 'link_open' | 'talking' | 'quiet' | 'with_team' | 'said_no';
/** What is open under the grid: everyone, or one line. */
export type InyoraOpen = 'all' | InyoraLine;

export interface InyoraData {
  talkedTo: number;
  lines: Record<InyoraLine, number>;
  receivedPaise: number;
  backlog: { canAnswer: number; tooOld: number };
  spentUsd: number;
  stopsAtUsd: number;
  switches: { mode: string; answersWaiting: boolean; reminds: boolean };
}
interface InyoraPerson {
  conversationId: string;
  name: string | null;
  code: string | null;
  place: Place;
  link: string | null;
  linkDone: boolean;
  lastAt: string | null;
}

const PLACES: Place[] = ['paid', 'free_done', 'link_open', 'talking', 'quiet', 'with_team', 'said_no'];
const fmt = (n: number) => n.toLocaleString('en-IN');
const days = (period: Period) => ({ from: period.from, to: period.to });

/**
 * The eighth tile of section 1 (owner, 29 Dec 2026): everything the WhatsApp sales bot is doing. It follows the days chosen at the top
 * and refreshes by itself; the two waiting numbers and the Claude money are always all days. Every number opens its people under the grid.
 */
export function InyoraTile({ period, open, onOpen }: { period: Period; open: InyoraOpen | null; onOpen: (line: InyoraOpen) => void }) {
  const to = useScreenPath();
  const q = useQuery({ queryKey: [HOME_QUERY_KEY, 'inyora', period.from, period.to], queryFn: () => api.get<InyoraData>('/sales-bot/tile', { query: days(period) }), ...LIVE_REFRESH });
  const d = q.data;
  const row = (line: InyoraLine, className = '') => (
    <button type="button" className={`s1-row ${className}`} data-testid={`h8-inyora-${line}`} aria-pressed={open === line} onClick={() => onOpen(line)}>
      <span>{w[line]}</span>
      <strong>{d ? fmt(d.lines[line]) : '—'}</strong>
    </button>
  );
  const tap = (e: MouseEvent<HTMLElement>) => {
    if (!(e.target as HTMLElement).closest('a, button')) onOpen('all');
  };
  return (
    <section className="stage s1-tile" data-testid="h8-inyora-box" aria-label={w.title} onClick={tap}>
      <button type="button" className="s1-lab" aria-expanded={open !== null} aria-controls="h8-inyora-list" onClick={() => onOpen('all')}>
        {w.title}
      </button>
      <Link to={to('C-Inyora')} className="s1-sub s1-open" data-testid="h8-inyora-open">
        {w.openTab} →
      </Link>
      <button type="button" className="s1-big" data-testid="h8-inyora-total" aria-label={`${w.everyone} ${d ? fmt(d.talkedTo) : '—'}`} onClick={() => onOpen('all')}>
        {d ? fmt(d.talkedTo) : '—'}
      </button>
      <div className="s1-sub">{w.talkedTo}</div>
      {q.isError && !d && <div className="s1-sub s1-bad" role="alert">{w.error}</div>}
      {d && (
        <>
          {d.switches.mode !== 'on' && <div className="s1-sub s1-sub--strong s1-bad">{d.switches.mode === 'test' ? w.test : w.off}</div>}
          {row('registered', 's1-row--head s1-row--top')}
          {row('consent', 's1-row--head s1-row--top')}
          {row('consent_done', 's1-in s1-good')}
          {row('consent_not_done', 's1-in s1-bad')}
          {row('payment', 's1-row--head s1-row--top')}
          {row('payment_done', 's1-in s1-good')}
          {row('payment_not_done', 's1-in s1-bad')}
          {d.lines.agreement > 0 && (
            <>
              {row('agreement', 's1-row--head s1-row--top')}
              {row('agreement_done', 's1-in s1-good')}
              {row('agreement_not_done', 's1-in s1-bad')}
            </>
          )}
          <Link to={to('C-Payments')} className="s1-row s1-row--head s1-row--top" data-testid="h8-inyora-received">
            <span>{w.received}</span>
            <strong>{formatINR(d.receivedPaise)}</strong>
          </Link>
          <div className="s1-split">
            <div className="s1-sub s1-sub--strong">{w.placesHead}</div>
            {PLACES.map((place) => (
              <div key={place}>{row(place, place === 'paid' ? 's1-good' : '')}</div>
            ))}
            <div className="s1-check" data-testid="h8-inyora-check">{`${PLACES.map((place) => fmt(d.lines[place])).join(' + ')} = ${fmt(d.talkedTo)}`}</div>
          </div>
          <div className="s1-split">
            <div className="s1-sub s1-sub--strong">{w.backlogHead}</div>
            <Link to={`${to('CA18-WhatsApp')}?f=waiting`} className="s1-row" data-testid="h8-inyora-can-answer">
              <span>{w.canAnswer}</span>
              <strong>{fmt(d.backlog.canAnswer)}</strong>
            </Link>
            <Link to={`${to('CA18-WhatsApp')}?f=waiting`} className="s1-row s1-bad" data-testid="h8-inyora-too-old">
              <span>{w.tooOld}</span>
              <strong>{fmt(d.backlog.tooOld)}</strong>
            </Link>
          </div>
          <Link to={to('C-Inyora')} className="s1-row s1-row--top" data-testid="h8-inyora-money">
            <span>{w.money}</span>
            <strong>{w.moneyOf.replace('{spent}', d.spentUsd.toFixed(2)).replace('{limit}', String(d.stopsAtUsd))}</strong>
          </Link>
        </>
      )}
    </section>
  );
}

/** The people behind the number that was tapped, newest first; each row opens the chat. */
export function InyoraList({ period, line }: { period: Period; line: InyoraOpen }) {
  const to = useScreenPath();
  const q = useQuery({
    queryKey: [HOME_QUERY_KEY, 'inyora-people', period.from, period.to, line],
    queryFn: () => api.get<{ count: number; people: InyoraPerson[] }>('/sales-bot/people', { query: { ...days(period), ...(line === 'all' ? {} : { line }) } }),
  });
  const people = q.data?.people ?? [];
  return (
    <div className="s1-box" id="h8-inyora-list" data-testid="h8-inyora-list">
      <strong>{`${w.title} · ${line === 'all' ? w.everyone : w[line]}`}</strong>
      {q.isError && <p role="alert">{w.listError}</p>}
      {q.data && people.length === 0 && <p className="s1-sub">{w.none}</p>}
      {people.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="s1-people">
            <thead>
              <tr>
                <th>{w.colName}</th>
                <th>{w.colPlace}</th>
                <th>{w.colLink}</th>
                <th>{w.colLast}</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.conversationId}>
                  <td>
                    <Link to={`${to('CA18-WhatsApp')}?c=${p.conversationId}`} aria-label={`${w.open}: ${p.name ?? w.noName}`}>
                      {p.name ?? w.noName}
                    </Link>
                    {p.code && <span className="s1-sub"> {p.code}</span>}
                  </td>
                  <td>{w[p.place]}</td>
                  <td>{p.link ? `${w.link[p.link] ?? p.link} · ${p.linkDone ? w.done : w.notDone}` : '—'}</td>
                  <td>{p.lastAt ? formatDateTimeIST(p.lastAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {q.data && q.data.count > people.length && <p className="s1-sub">{w.first.replace('{shown}', fmt(people.length)).replace('{count}', fmt(q.data.count))}</p>}
      {w.counts.map((c) => (
        <CountsLine key={c}>{c}</CountsLine>
      ))}
    </div>
  );
}
