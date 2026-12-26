import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { Modal } from '../../../components/Modal';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { CALL_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST, formatTimeIST, formatDateIST } from '../../../lib/format/date';
import { periodFor, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../_kit/actions';
import { initials, liveLabel } from '../_kit/format';
import { humanize } from '../_kit/kit';
import { FieldVisitPhotos } from '../_kit/photos';
import { fieldFlagWords, outcomeWords, purposeWords } from './visitWords';

/** Field operations — design C-FieldOps.dc.html. Location is saved only at login, at visits and on calls. */
interface Biz {
  id: string;
  code: string;
  name: string;
  locality: string | null;
}
interface AgentRow {
  /** `ended` is true for an agent whose login was switched off but who did work in the period. */
  staff: { id: string; name: string; team: string | null; ended?: boolean };
  now: { status: string; since: string | null } | null;
  lastVisit: { business: string; area: string | null; at: string } | null;
  visits: number;
  onboarded: number;
  vacancies: number;
  shown: number;
  interviews: number;
  geofenceMismatches: number;
  openFlags: string[];
  avgVisitSeconds: number | null;
}
/** One shop visit in the period (18 Dec): every BusinessVisit row, newest first. */
export interface VisitRow {
  id: string;
  at: string;
  /** Null for a shop that is not registered (yet). */
  business: Biz | null;
  shopName: string;
  area: string | null;
  agent: { id: string; name: string } | null;
  purpose: string | null;
  outcome: string | null;
  outcomeReason: string | null;
  durationSeconds: number | null;
  geofenceFlag: boolean;
  gpsSuspect: boolean;
  hasBoardPhoto: boolean;
  hasSelfie: boolean;
  revisitOn: string | null;
  revisitTime: string | null;
  flags: string[];
}
interface FieldOps {
  summary: { visits: number; onboarded: number; vacancies: number; visitToOnboardPercent: number; geofenceMismatches: number; openFlags: number };
  fieldFlagKinds?: string[];
  visits: VisitRow[];
  visitsTotal: number;
  visitsCut: boolean;
  proofTotal?: number;
  agentsNow: { staff: { id: string; name: string }; status: string; area: string | null; lastCheckInAt: string | null }[];
  proof: { id: string; at: string; business: Biz | null; shopName?: string; agent: { id: string; name: string } | null; hasSelfie: boolean; photoLive: boolean | null; geofenceFlag: boolean; flag: { id: string; code: string; kind: string } | null }[];
  rows: AgentRow[];
  requests: { id: string; business: Biz; purpose: string; createdAt: string; suggested: { id: string; name: string } | null; nearest: { id: string; name: string; distanceKm: number } | null }[];
  revisitsDue: { id: string; on: string; business: Biz | null; shopName: string; outcome: string | null; agent: { id: string; name: string } | null }[];
  revisits: { id: string; business: Biz; purpose: string; agent: { id: string; name: string } | null; since: string }[];
  agents: { id: string; name: string }[];
}

/** "12 min" for a visit length in seconds; "—" when no visit was timed. */
function minutesText(seconds: number | null): string {
  if (seconds === null) return '—';
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

/** "GPS at the shop" or "GPS away from the pin" (also when the GPS looked faked). */
function gpsWords(v: Pick<VisitRow, 'geofenceFlag' | 'gpsSuspect'>): string {
  if (v.gpsSuspect) return 'GPS looks faked';
  return v.geofenceFlag ? 'GPS away from the pin' : 'GPS at the shop';
}

function photoWords(v: Pick<VisitRow, 'hasBoardPhoto' | 'hasSelfie'>): string {
  return [v.hasBoardPhoto ? 'Shop photo' : 'No shop photo', v.hasSelfie ? 'selfie' : 'no selfie'].join(' · ');
}

/** "20 Dec" or "20 Dec, 4:30 PM" for the come-back date. */
function revisitWords(v: Pick<VisitRow, 'revisitOn' | 'revisitTime'>): string {
  if (!v.revisitOn) return '';
  const day = formatDateIST(`${v.revisitOn}T00:00:00+05:30`);
  if (!v.revisitTime) return day;
  return `${day}, ${formatTimeIST(`${v.revisitOn}T${v.revisitTime}:00+05:30`)}`;
}

/** The kinds of a flag list: "3 flags" with the kinds in its tooltip. */
function FlagCount({ kinds }: { kinds: string[] }) {
  if (!kinds.length) return <>—</>;
  const words = [...new Set(kinds)].map(fieldFlagWords);
  return (
    <span title={words.join(', ')} aria-label={`${kinds.length} open ${kinds.length === 1 ? 'flag' : 'flags'}: ${words.join(', ')}`}>
      <StatusPill tone="warn">{kinds.length === 1 ? '1 flag' : `${kinds.length} flags`}</StatusPill>
    </span>
  );
}

export default function FieldOpsScreen() {
  const to = useScreenPath();
  const now = useNow();
  const [period, setPeriod] = useState<Period>(() => periodFor('today', now));
  const range = periodToUtcRange(period);
  const fo = useQuery({ queryKey: ['ceo', 'field-ops', range], queryFn: () => api.get<FieldOps>('/ceo/field-ops', { query: range }), refetchInterval: 30_000 });
  const d = fo.data;
  const s = d?.summary;
  const today = period.preset === 'today';
  const week = period.preset === 'week';
  /** A tile narrows the Shop visits table: '' shows every visit, 'away' only GPS away from the pin. */
  const [visitFilter, setVisitFilter] = useState<'' | 'away' | 'onboarded'>('');
  const [photosOf, setPhotosOf] = useState<VisitRow | null>(null);
  const visitsRef = useRef<HTMLDivElement>(null);
  const showVisits = (filter: '' | 'away' | 'onboarded') => () => {
    setVisitFilter((current) => (filter && current === filter ? '' : filter));
    visitsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };
  const visitRows = (d?.visits ?? []).filter((v) => (visitFilter === 'away' ? v.geofenceFlag : visitFilter === 'onboarded' ? v.outcome === 'onboarded' : true));
  const bizLink = (b: Biz) => (
    <Link to={to('C-Business', { id: b.id })}>
      <strong>{b.name}</strong>
    </Link>
  );

  const nowText = (r: AgentRow) => {
    const l = liveLabel(r.now?.status ?? 'not_logged_in').label;
    return r.now?.status === 'on_visit' && r.lastVisit ? `${l} · ${r.lastVisit.business}` : l;
  };
  const columns: Column<AgentRow>[] = [
    { key: 'agent', header: 'Agent', cell: (r) => <strong>{r.staff.ended ? `${r.staff.name} (login switched off)` : r.staff.name}</strong>, filter: 'text', filterValue: (r) => r.staff.name, sortValue: (r) => r.staff.name, csv: (r) => r.staff.name },
    { key: 'now', header: 'Now', cell: (r) => <StatusPill tone={liveLabel(r.now?.status ?? 'not_logged_in').tone}>{nowText(r)}</StatusPill>, filter: 'select', filterValue: (r) => liveLabel(r.now?.status ?? 'not_logged_in').label, csv: nowText },
    { key: 'visits', header: 'Visits', cell: (r) => r.visits, sortValue: (r) => r.visits, csv: (r) => r.visits, align: 'right' },
    { key: 'avg', header: 'Avg visit', cell: (r) => minutesText(r.avgVisitSeconds), sortValue: (r) => r.avgVisitSeconds ?? -1, csv: (r) => (r.avgVisitSeconds === null ? '' : Math.round(r.avgVisitSeconds / 60)), align: 'right' },
    { key: 'onb', header: 'Registered', cell: (r) => r.onboarded, sortValue: (r) => r.onboarded, csv: (r) => r.onboarded, align: 'right' },
    { key: 'vac', header: 'Vacancies', cell: (r) => r.vacancies, sortValue: (r) => r.vacancies, csv: (r) => r.vacancies, align: 'right' },
    { key: 'shown', header: 'Shown', cell: (r) => r.shown, csv: (r) => r.shown, align: 'right', hideOnPhone: true },
    { key: 'int', header: 'Meetings fixed', cell: (r) => r.interviews, csv: (r) => r.interviews, align: 'right', hideOnPhone: true },
    { key: 'geo', header: 'GPS far from shop', cell: (r) => r.geofenceMismatches || '—', csv: (r) => r.geofenceMismatches, align: 'right', hideOnPhone: true },
    { key: 'flags', header: 'Flags', cell: (r) => <FlagCount kinds={r.openFlags} />, sortValue: (r) => r.openFlags.length, filter: 'select', filterValue: (r) => (r.openFlags.length ? 'Flagged' : 'None'), csv: (r) => [...new Set(r.openFlags)].map(fieldFlagWords).join(', ') },
  ];
  const visitColumns: Column<VisitRow>[] = [
    {
      key: 'shop',
      header: 'Shop',
      cell: (v) => (
        <div>
          {v.business ? bizLink(v.business) : <strong>{v.shopName}</strong>}
          <div className="sub">{[v.area, v.business ? null : 'Not registered'].filter(Boolean).join(' · ') || '—'}</div>
        </div>
      ),
      filter: 'text',
      filterValue: (v) => `${v.shopName} ${v.business?.code ?? ''} ${v.area ?? ''}`,
      sortValue: (v) => v.shopName,
      csv: (v) => v.shopName,
    },
    { key: 'code', header: 'Code', cell: (v) => (v.business ? <Link to={to('C-Business', { id: v.business.id })} className="code">{v.business.code}</Link> : '—'), csv: (v) => v.business?.code ?? '', hideOnPhone: true },
    { key: 'area', header: 'Area', cell: (v) => v.area ?? '—', csv: (v) => v.area ?? '', csvOnly: true },
    { key: 'agent', header: 'Agent', cell: (v) => v.agent?.name ?? '—', filter: 'select', filterValue: (v) => v.agent?.name ?? '—', sortValue: (v) => v.agent?.name ?? '', csv: (v) => v.agent?.name ?? '' },
    { key: 'at', header: 'Time (IST)', cell: (v) => (today ? formatTimeIST(v.at) : formatDateTimeIST(v.at)), sortValue: (v) => v.at, csv: (v) => formatDateTimeIST(v.at) },
    {
      key: 'what',
      header: 'Why · result',
      cell: (v) => (
        <div>
          {outcomeWords(v.outcome, v.outcomeReason)}
          <div className="sub">{purposeWords(v.purpose)}</div>
        </div>
      ),
      filter: 'select',
      filterValue: (v) => outcomeWords(v.outcome),
      csv: (v) => `${purposeWords(v.purpose)} · ${outcomeWords(v.outcome, v.outcomeReason)}`,
    },
    { key: 'len', header: 'Time in shop', cell: (v) => minutesText(v.durationSeconds), sortValue: (v) => v.durationSeconds ?? -1, csv: (v) => (v.durationSeconds === null ? '' : Math.max(1, Math.round(v.durationSeconds / 60))), align: 'right' },
    {
      key: 'gps',
      header: 'GPS',
      cell: (v) => <StatusPill tone={v.geofenceFlag || v.gpsSuspect ? 'warn' : 'good'}>{gpsWords(v)}</StatusPill>,
      filter: 'select',
      filterValue: gpsWords,
      csv: gpsWords,
    },
    {
      key: 'photo',
      header: 'Photo · selfie',
      cell: (v) =>
        v.hasBoardPhoto || v.hasSelfie ? (
          <button type="button" className="ceo-linkbtn" onClick={() => setPhotosOf(v)} aria-label={`See the photos of the visit to ${v.shopName}`}>
            {photoWords(v)}
          </button>
        ) : (
          photoWords(v)
        ),
      csv: photoWords,
      hideOnPhone: true,
    },
    { key: 'revisit', header: 'Revisit', cell: (v) => revisitWords(v) || '—', sortValue: (v) => v.revisitOn ?? '', csv: revisitWords, hideOnPhone: true },
    { key: 'vflags', header: 'Flags', cell: (v) => <FlagCount kinds={v.flags} />, csv: (v) => v.flags.map(fieldFlagWords).join(', '), hideOnPhone: true },
  ];
  const agentOptions = (d?.agents ?? []).map((a) => ({ value: a.id, label: a.name }));

  return (
    <div className="lb-page">
      <TopBar back={{ to: to('Main'), label: 'Command Center' }} title="Field operations" subtitle="Where field agents are, what they've done today, and visit proof to check." period={period} onPeriodChange={setPeriod} />
      <StatGrid>
        <StatTile label={today ? 'Shop visits today' : 'Shop visits'} value={s?.visits ?? '—'} tone="navy" loading={fo.isPending} onClick={showVisits('')} counts={CALL_COUNTS.visits} />
        {/* 27 Dec 2026: visits that ended with the result "signed up" (a business registered on the visit), whoever made them (even an agent whose login is switched off); tap to see those visits. */}
        <StatTile label={today ? 'Registered on a visit today' : 'Registered on a visit'} value={s?.onboarded ?? '—'} tone="good" loading={fo.isPending} onClick={showVisits('onboarded')} active={visitFilter === 'onboarded'} counts={CALL_COUNTS.registeredOnVisit} />
        <StatTile label={week ? 'Vacancies this week' : today ? 'Vacancies today' : 'Vacancies'} value={s?.vacancies ?? '—'} tone="cyan" loading={fo.isPending} to={`${to('C-Vacancies')}?from=${period.from}&to=${period.to}`} counts={CALL_COUNTS.fieldVacancies} />
        <StatTile label="Visits that ended in a registration" value={s ? `${s.visitToOnboardPercent}%` : '—'} tone="royal" loading={fo.isPending} counts={CALL_COUNTS.visitRate} />
        <StatTile label="GPS far from the shop" value={s?.geofenceMismatches ?? '—'} tone="orange" loading={fo.isPending} onClick={showVisits('away')} active={visitFilter === 'away'} counts={CALL_COUNTS.gpsFar} />
        <StatTile label="Open field flags" value={s?.openFlags ?? '—'} tone="red" loading={fo.isPending} to={to('C-Audit-Flags')} detail={d?.fieldFlagKinds ? <span title={d.fieldFlagKinds.map(fieldFlagWords).join(', ')}>Visit and GPS checks only</span> : undefined} counts={CALL_COUNTS.fieldFlags} />
      </StatGrid>
      <div className="two-col">
        <Card title="Agents now">
          {d && !d.agentsNow.length ? (
            <p className="ceo-sub">No field agents yet.</p>
          ) : (
            <div className="ceo-chips">
              {d?.agentsNow.map((a) => (
                <span key={a.staff.id} className="ceo-chip" title={a.lastCheckInAt ? `Last location ${formatTimeIST(a.lastCheckInAt)}` : undefined}>
                  <span className="avatar av-cyan">{initials(a.staff.name)}</span>
                  {a.staff.name.split(' ')[0]} · {a.area ?? liveLabel(a.status).label}
                </span>
              ))}
            </div>
          )}
          <p className="ceo-note">Location is saved only at login, at visits and on calls — never tracked all day.</p>
        </Card>
        <Card title="Visit proof to check">
          {d && !d.proof.length ? (
            <p className="ceo-sub">No visits to check in this period.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {d?.proof.map((p) => (
                <div key={p.id} className="ceo-rule-row">
                  <span>
                    {p.business ? bizLink(p.business) : <strong>{p.shopName ?? 'Unregistered shop'}</strong>} · {p.agent?.name ?? '—'} · {today ? formatTimeIST(p.at) : formatDateTimeIST(p.at)}
                    <div className="sub">
                      {p.hasSelfie ? 'Selfie' : 'No selfie'} · {p.photoLive === false ? 'photo not live' : 'live photo'}
                      {p.flag ? ` · ${fieldFlagWords(p.flag.kind)}` : ''}
                    </div>
                  </span>
                  <span>{p.geofenceFlag ? <StatusPill tone="warn">GPS away from pin</StatusPill> : <StatusPill tone="good">GPS at the shop</StatusPill>}</span>
                  <span className="ceo-actions">
                    {p.flag ? (
                      <>
                        <ActionButton label="Looks fine" variant="success" title="Close this flag" reason={{ label: 'What you checked', required: true }} run={({ reason }) => api.post(`/review-flags/${p.flag!.id}/resolve`, { status: 'dismissed', resolution: reason })} success="Flag closed" />
                        <span className="ceo-sub">Open on the Team Lead's flags</span>
                      </>
                    ) : (
                      <span className="ceo-sub">No flag</span>
                    )}
                  </span>
                </div>
              ))}
              {d && (d.proofTotal ?? 0) > d.proof.length ? (
                <p className="ceo-note">
                  Showing the newest {d.proof.length} of {d.proofTotal}.{' '}
                  <button type="button" className="ceo-linkbtn" onClick={showVisits('')}>
                    See every visit below
                  </button>
                </p>
              ) : null}
            </div>
          )}
        </Card>
      </div>
      <div className="panel" style={{ padding: '6px 18px 14px' }} ref={visitsRef} id="shop-visits">
        <DataTable
          columns={visitColumns}
          rows={d ? visitRows : undefined}
          rowKey={(v) => v.id}
          caption="Shop visits"
          loading={fo.isPending}
          error={fo.error}
          onRetry={() => void fo.refetch()}
          download={`shop-visits-${period.from}-${period.to}`}
          emptyTitle={visitFilter === 'away' ? 'No visit with GPS away from the pin in this period.' : visitFilter === 'onboarded' ? 'No visit ended with a registration in this period.' : 'No shop visits in this period.'}
          toolbar={
            visitFilter ? (
              <span className="ceo-actions">
                <StatusPill tone="warn">{visitFilter === 'away' ? 'GPS away from the pin only' : 'Visits that ended with a registration only'}</StatusPill>
                <button type="button" className="ceo-linkbtn" onClick={() => setVisitFilter('')}>
                  Show every visit
                </button>
              </span>
            ) : undefined
          }
        />
        <div className="ceo-note">
          Shop visits · {d ? (d.visitsCut ? `the newest ${d.visits.length} of ${d.visitsTotal} — pick a shorter period to see the rest` : `${d.visitsTotal} in this period`) : '…'}
        </div>
      </div>
      <Modal open={Boolean(photosOf)} onClose={() => setPhotosOf(null)} title={photosOf ? `Visit to ${photosOf.shopName}` : 'Visit photos'} width={320}>
        {photosOf ? (
          <>
            <FieldVisitPhotos visitId={photosOf.id} shopName={photosOf.shopName} by={photosOf.agent?.name ?? null} at={photosOf.at} />
            <p className="sub">
              {photosOf.agent?.name ?? '—'} · {formatDateTimeIST(photosOf.at)} · {gpsWords(photosOf)}
            </p>
          </>
        ) : null}
      </Modal>
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable columns={columns} rows={d?.rows} rowKey={(r) => r.staff.id} caption="Field agents" loading={fo.isPending} error={fo.error} onRetry={() => void fo.refetch()} download={`field-ops-${period.from}-${period.to}`} emptyTitle="No field agents yet." />
        <div className="ceo-note">A visit counts only with a live shop photo and GPS</div>
      </div>
      <div className="two-col">
        <Card title="Visit requests to assign">
          {d && !d.requests.length ? (
            <p className="ceo-sub">No visit requests waiting.</p>
          ) : (
            <div className="scrollx">
              <table>
                <thead><tr><th>Business lead</th><th>Why</th><th>Nearest agent</th><th /></tr></thead>
                <tbody>
                  {d?.requests.map((r) => (
                    <tr key={r.id}>
                      <td>{r.business.name}{r.business.locality ? ` · ${r.business.locality}` : ''}</td>
                      <td>{humanize(r.purpose)} · {formatDateTimeIST(r.createdAt)}</td>
                      <td>
                        {r.nearest ? `${r.nearest.name} · ${r.nearest.distanceKm} km` : (r.suggested?.name ?? '—')}
                        {r.nearest && r.suggested && r.suggested.id !== r.nearest.id ? <div className="ceo-cell-sub">Suggested: {r.suggested.name}</div> : null}
                      </td>
                      <td>
                        <ActionButton label="Assign" title={`Assign the visit to ${r.business.name}`} choice={{ label: 'Field agent', options: agentOptions, initial: r.nearest?.id ?? r.suggested?.id }} run={({ choice }) => api.post(`/businesses/${r.business.id}/visit-assignments/${r.id}/assign`, { assignedStaffId: choice })} success="Visit assigned" disabled={!agentOptions.length} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Revisits due this week">
          {d && !d.revisitsDue.length ? (
            <p className="ceo-sub">No revisits due in the next 7 days.</p>
          ) : (
            <div className="scrollx">
              <table>
                <caption className="sr-only">Revisits due this week</caption>
                <thead><tr><th>Shop</th><th>Due</th><th>Agent</th></tr></thead>
                <tbody>
                  {d?.revisitsDue.map((r) => (
                    <tr key={r.id} style={{ color: 'var(--text)' }}>
                      <td>
                        {r.business ? bizLink(r.business) : <strong>{r.shopName}</strong>}
                        {r.business?.locality ? ` · ${r.business.locality}` : ''}
                        <div className="sub">{outcomeWords(r.outcome)}</div>
                      </td>
                      <td>{formatDateIST(`${r.on}T00:00:00+05:30`)}</td>
                      <td>{r.agent?.name ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Visits assigned, not done yet">
          {d && !d.revisits.length ? (
            <p className="ceo-sub">Nothing waiting.</p>
          ) : (
            <div className="scrollx">
              <table>
                <thead><tr><th>Business</th><th>Agent</th><th>Since</th></tr></thead>
                <tbody>
                  {d?.revisits.map((r) => (
                    <tr key={r.id}>
                      <td>{r.business.name}</td>
                      <td>{r.agent?.name ?? '—'}</td>
                      <td>{formatDateTimeIST(r.since)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
