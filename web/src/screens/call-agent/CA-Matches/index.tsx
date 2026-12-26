import { useState } from 'react';
import { ContactLines } from './ContactLines';
import type { LastContact } from '../../../lib/lastContact';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { TopBar } from '../../../components/TopBar';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { api } from '../../../lib/api/client';
import { formatINR } from '../../../lib/format/money';
import { hhmmTo12h } from '../../../lib/format/date';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import './matches.css';
import { TodaysMatches } from './TodaysMatches';
import { BookInterviewBox } from '../../shared/BookInterviewBox';
import { DisabledBook, PayGate, UnpaidChip, payBlocked } from '../../shared/payGate';
import { NeedsAction, useNeedsActionCount } from './NeedsAction';
import { BusinessPaymentBlock, type BusinessPayment } from './BusinessPayment';
import { cleanFit, FitLine, Grouped, NobodyYet, type Distance, type Fit, type MatchGroup } from './fitBits';

/**
 * Matches (owner, 19 Dec 2026): "the job profiles we have and the vacancies businesses have, in one place, so everyone
 * sees which job seeker can connect with which business". One tab, two views. Every saved job seeker and every saved
 * vacancy is in it; each side has a coloured label saying what is still needed and the next step. Only "Ready + Ready"
 * can be booked, through the usual booking. The server decides who sees which records (GET /matches/...).
 */
type View = 'vacancies' | 'job-seekers' | 'needs-action';
type Readiness = { key: string; label: string; next: string };
interface VacancyCard {
  id: string;
  code: string;
  trade: string;
  roleTitle: string | null;
  business: { id: string; code: string; name: string };
  area: string | null;
  pincode: string | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  shift: string | null;
  shiftStartTime?: string | null;
  shiftEndTime?: string | null;
  openings: number;
  readiness: Readiness;
  /** Ready only because the shop paid: its field visit is not done yet (owner, 21 Dec 2026). */
  notFieldChecked?: boolean;
  /** Owner, 23 Dec 2026: did the business pay, and each of its vacancies; older servers leave it out. */
  businessPayment?: BusinessPayment | null;
}
interface SeekerCard {
  /** Standard row (23 Dec 2026): last call and last chat line; older servers leave it out. */
  lastContact?: LastContact | null;
  id: string;
  code: string;
  firstName: string;
  age: number | null;
  trade: string | null;
  yearsExperience: number | null;
  area: string | null;
  pincode: string | null;
  minSalaryPaise: number;
  maxSalaryPaise: number;
  salaryPeriod: string | null;
  paid: boolean;
  /** Switch pay_before_interview: null while it is off. */
  payGate?: PayGate | null;
  idVerified: boolean;
  readiness: Readiness;
}
type Counts = { fitCount: number; readyCount: number; bookableCount: number; relatedCount?: number; nobody?: string[] };
interface Page<T> {
  page: number;
  pageSize: number;
  total: number;
  rows: Array<T & Counts>;
}

const TONE: Record<string, string> = {
  ready: 'mt-good',
  has_offer: 'mt-info',
  id_left: 'mt-warn',
  pay_and_id_left: 'mt-warn',
  business_499_left: 'mt-warn',
  owner_not_confirmed: 'mt-grey',
  consent_left: 'mt-grey',
  business_check_left: 'mt-warn',
  team_lead_check: 'mt-grey',
  business_paused: 'mt-bad',
  past: 'mt-grey',
};

function Pill({ r }: { r: Readiness }) {
  return <span className={`mt-pill ${TONE[r.key] ?? 'mt-grey'}`}>{r.label}</span>;
}

function money(min: number | null, max: number | null, period: string | null) {
  if (min === null) return '—';
  const per = period === 'daily' ? 'a day' : 'a month';
  return max !== null && max !== min ? `${formatINR(min)}–${formatINR(max)} ${per}` : `${formatINR(min)} ${per}`;
}

function qs(params: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

export default function Matches() {
  const portal = usePortal();
  const [view, setView] = useState<View>('vacancies');
  const [trade, setTrade] = useState('');
  const [area, setArea] = useState('');
  const [readyOnly, setReadyOnly] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const filters = { trade: trade.trim() || undefined, area: area.trim() || undefined, readiness: readyOnly ? 'ready' : undefined, showPast: showPast ? 'true' : undefined };
  const needsCount = useNeedsActionCount();
  const listView = view === 'needs-action' ? 'vacancies' : view;
  const list = useQuery({
    queryKey: ['matches', listView, filters, page],
    queryFn: () => api.get<Page<VacancyCard | SeekerCard>>(`/matches/${listView}${qs({ ...filters, page: String(page) })}`),
    enabled: view !== 'needs-action',
  });
  const switchTo = (next: View) => {
    setView(next);
    setPage(1);
    setOpen(null);
  };
  const d = list.data;
  return (
    <div className="lb-page lb-ca">
      <TopBar icon="vacancies" iconTone="royal" title="Matches" subtitle="Which job seeker fits which vacancy. Green = ready to book. The label says what is still needed." />
      {/* Owner, 20 Dec 2026: the automatic list on top; the lookup lists below stay as they were. */}
      <TodaysMatches portalKey={portal.key} />
      <h2 className="mt-all-title">All matches</h2>
      <p className="sub mt-legend">Fits = the rules pass. Ready = paid, ID checked, owner confirmed. Only Ready + Ready can be booked. Related work and gaps: ask the question first.</p>
      <div className="card mt-bar">
        <div className="mt-switch" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view === 'vacancies'} className={view === 'vacancies' ? 'on' : ''} onClick={() => switchTo('vacancies')}>
            By vacancy
          </button>
          <button type="button" role="tab" aria-selected={view === 'job-seekers'} className={view === 'job-seekers' ? 'on' : ''} onClick={() => switchTo('job-seekers')}>
            By job seeker
          </button>
          <button type="button" role="tab" aria-selected={view === 'needs-action'} className={view === 'needs-action' ? 'on' : ''} onClick={() => switchTo('needs-action')}>
            Paid, needs action{needsCount > 0 ? ` (${needsCount})` : ''}
          </button>
        </div>
        <input className="mt-input" aria-label="Trade" placeholder="Trade (e.g. Cook)" value={trade} onChange={(e) => { setTrade(e.target.value); setPage(1); }} />
        <input className="mt-input" aria-label="Area or PIN code" placeholder="Area or PIN code" value={area} onChange={(e) => { setArea(e.target.value); setPage(1); }} />
        <label className="mt-check">
          <input type="checkbox" checked={readyOnly} onChange={(e) => { setReadyOnly(e.target.checked); setPage(1); }} /> Ready only
        </label>
        <label className="mt-check">
          <input type="checkbox" checked={showPast} onChange={(e) => { setShowPast(e.target.checked); setPage(1); }} /> Show past job seekers
        </label>
      </div>
      {view === 'needs-action' && <NeedsAction portalKey={portal.key} />}
      {view !== 'needs-action' && list.error && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {view !== 'needs-action' && !d && !list.error && <SkeletonCard height={240} />}
      {view !== 'needs-action' && d && d.rows.length === 0 && (
        <div className="card">
          <p className="sub">{trade || area ? 'Nothing matches these filters. Clear the trade or area.' : 'No matches yet. As soon as a job seeker and a vacancy do the same or related work and the salary is close, they show here.'}</p>
        </div>
      )}
      {view !== 'needs-action' && d && d.rows.length > 0 && (
        <>
          <p className="sub" style={{ margin: '4px 2px 8px' }}>
            {d.total} {view === 'vacancies' ? 'vacancies' : 'job seekers with a match'} · ready-to-book first
          </p>
          <ul className="mt-grid" aria-label={view === 'vacancies' ? 'Vacancies' : 'Job seekers'}>
            {d.rows.map((row) => (
              <li key={row.id} className={`card mt-card${open === row.id ? ' mt-card--open' : ''}`} data-testid="match-card">
                {view === 'vacancies' ? <VacancyFace v={row as VacancyCard} /> : <SeekerFace s={row as SeekerCard} />}
                <div className="mt-card__foot">
                  <span className="mt-chips">
                    <span className="mt-chip"><b>{row.fitCount}</b> fit</span>
                    {(row.relatedCount ?? 0) > 0 && <span className="mt-pill mt-info">{row.relatedCount} related, ask first</span>}
                    {row.bookableCount > 0 && <span className="mt-pill mt-good">{row.bookableCount} ready to book</span>}
                  </span>
                  <button type="button" className="btn bs" aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? null : row.id)}>
                    {view === 'vacancies' ? `See people (${row.fitCount})` : `See jobs (${row.fitCount})`}
                  </button>
                </div>
                {view === 'vacancies' && row.fitCount === 0 && <NobodyYet why={row.nobody} />}
                {open === row.id && (view === 'vacancies' ? <PeopleFor vacancyId={row.id} showPast={showPast} portalKey={portal.key} /> : <JobsFor seekerId={row.id} portalKey={portal.key} />)}
              </li>
            ))}
          </ul>
          {d.total > d.pageSize && (
            <div className="mt-pages">
              <button type="button" className="btn bs" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="sub">Page {page} of {Math.ceil(d.total / d.pageSize)}</span>
              <button type="button" className="btn bs" disabled={page * d.pageSize >= d.total} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function shiftText(v: Pick<VacancyCard, 'shift' | 'shiftStartTime' | 'shiftEndTime'>) {
  const times = v.shiftStartTime && v.shiftEndTime ? ` ${hhmmTo12h(v.shiftStartTime)} – ${hhmmTo12h(v.shiftEndTime)}` : '';
  return v.shift ? `${v.shift} shift${times}` : times.trim() || null;
}

function VacancyFace({ v }: { v: VacancyCard }) {
  const shift = shiftText(v);
  return (
    <div className="mt-card__top">
      <BusinessPaymentBlock pay={v.businessPayment} currentId={v.id} />
      <h3 className="mt-card__title">{v.roleTitle || v.trade}{v.openings > 1 ? ` × ${v.openings}` : ''}</h3>
      <p className="mt-card__biz">{v.business.name} <span className="sub">· {v.code}</span></p>
      <p className="mt-card__line">📍 {[v.area, v.pincode].filter(Boolean).join(' ') || 'Area not set'}</p>
      <p className="mt-card__line">₹ {money(v.salaryMinPaise, v.salaryMaxPaise, v.salaryPeriod)}</p>
      {shift && <p className="mt-card__line">🕒 {shift}</p>}
      <Pill r={v.readiness} />
      {v.notFieldChecked && <span className="mt-pill mt-warn" data-testid="not-field-checked">Not field-checked yet</span>}
    </div>
  );
}

function SeekerFace({ s }: { s: SeekerCard }) {
  return (
    <div className="mt-card__top">
      <h3 className="mt-card__title">{s.firstName}{s.age !== null ? `, ${s.age}` : ''}</h3>
      <p className="mt-card__biz">{s.trade ?? '—'}{s.yearsExperience !== null ? ` · ${s.yearsExperience} yrs` : ''} <span className="sub">· {s.code}</span></p>
      <p className="mt-card__line">📍 {[s.area, s.pincode].filter(Boolean).join(' ') || 'Area not set'}</p>
      <p className="mt-card__line">₹ wants {money(s.minSalaryPaise, s.maxSalaryPaise, s.salaryPeriod)}</p>
      <PersonChips p={s} />
      <Pill r={s.readiness} />
      <ContactLines c={s.lastContact} />
    </div>
  );
}

/** Paid / ID checked / Ready, so nobody has to open the record to know what is left (owner, 20 Dec 2026). */
function PersonChips({ p, fit }: { p: Pick<SeekerCard, 'paid' | 'idVerified' | 'readiness' | 'payGate'>; fit?: Fit }) {
  return (
    <span className="mt-chips">
      {payBlocked(p.payGate)
        ? <UnpaidChip gate={p.payGate} />
        : <span className={`mt-pill ${p.paid ? 'mt-good' : 'mt-warn'}`}>{p.paid ? 'Paid' : 'Not paid yet'}</span>}
      <span className={`mt-pill ${p.idVerified ? 'mt-good' : 'mt-warn'}`}>{p.idVerified ? 'ID ✓' : 'ID left'}</span>
      {p.readiness.key === 'ready' && (!fit || cleanFit(fit)) && <span className="mt-pill mt-good">Ready</span>}
    </span>
  );
}

/** Where a job seeker's or vacancy's own page is in this portal. */
function useRecordLinks(portalKey: string) {
  const to = useScreenPath();
  const callAgent = portalKey === 'call-agent';
  return {
    seeker: (code: string) => to('PP-Person', { id: code }),
    vacancy: (code: string, businessCode: string) => (callAgent ? to('PP-Business', { id: businessCode }) : to('C-Vacancy', { id: code })),
    // A call agent keeps the full booking screen. A senior, and any booking at a shop that is not field-checked yet (it needs
    // the warning and the tick), uses the Book interview box.
    book: callAgent ? (seekerCode: string, vacancyId: string) => `${to('CA06-BookInterview')}?person=${encodeURIComponent(seekerCode)}&vacancy=${encodeURIComponent(vacancyId)}` : null,
    boxOnly: (notFieldChecked: boolean) => !callAgent || notFieldChecked,
  };
}

function PeopleFor({ vacancyId, showPast, portalKey }: { vacancyId: string; showPast: boolean; portalKey: string }) {
  const links = useRecordLinks(portalKey);
  const [booking, setBooking] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['matches', 'vacancy', vacancyId, showPast],
    queryFn: () => api.get<{ vacancy: VacancyCard; total: number; people: Array<SeekerCard & { fit: Fit; distance?: Distance; bookable: boolean; group?: MatchGroup }>; nobody?: string[] }>(`/matches/vacancies/${encodeURIComponent(vacancyId)}/job-seekers${showPast ? '?showPast=true' : ''}`),
  });
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <p className="sub mt-pad">Loading…</p>;
  const v = q.data.vacancy;
  return (
    <div className="mt-pairs">
      {v.readiness.key !== 'ready' && <p className="mt-note">This vacancy: {v.readiness.label}. Next: {v.readiness.next}.</p>}
      {q.data.people.length === 0 && <NobodyYet why={q.data.nobody} />}
      <Grouped people={q.data.people}>
        {(p) => (
        <div className="mt-pair" data-testid="match-person">
          <div className="mt-pair__main">
            <Link to={links.seeker(p.code)}><b>{p.firstName}</b></Link>
            {p.age !== null ? ` ${p.age} yrs old · ` : ' '}{p.trade ?? '—'}{p.yearsExperience !== null ? ` (${p.yearsExperience} yrs)` : ''} · wants {money(p.minSalaryPaise, p.maxSalaryPaise, p.salaryPeriod)}
            <PersonChips p={p} fit={p.fit} />
            {(p.readiness.key !== 'ready' || cleanFit(p.fit)) && <Pill r={p.readiness} />}
            <FitLine fit={p.fit} distance={p.distance} />
            <ContactLines c={p.lastContact} />
          </div>
          <div className="mt-act">
            <DisabledBook gate={p.payGate} />
            {p.bookable && links.boxOnly(Boolean(v.notFieldChecked)) ? (
              <button type="button" className="btn bp" aria-expanded={booking === p.id} onClick={() => setBooking(booking === p.id ? null : p.id)}>Book interview</button>
            ) : p.bookable && links.book ? (
              <Link className="btn bp" to={links.book(p.code, v.id)}>Book interview</Link>
            ) : (
              <Link className="btn bs" to={links.seeker(p.code)}>{p.readiness.key === 'ready' ? 'Open' : p.readiness.next}</Link>
            )}
          </div>
          {booking === p.id && <BookInterviewBox vacancyId={v.id} jobSeekerId={p.code} onClose={() => setBooking(null)} />}
        </div>
        )}
      </Grouped>
    </div>
  );
}

function JobsFor({ seekerId, portalKey }: { seekerId: string; portalKey: string }) {
  const links = useRecordLinks(portalKey);
  const [booking, setBooking] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['matches', 'seeker', seekerId],
    queryFn: () => api.get<{ jobSeeker: SeekerCard; total: number; jobs: Array<VacancyCard & { fit: Fit; distance?: Distance; bookable: boolean }> }>(`/matches/job-seekers/${encodeURIComponent(seekerId)}/vacancies`),
  });
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <p className="sub mt-pad">Loading…</p>;
  const s = q.data.jobSeeker;
  return (
    <div className="mt-pairs">
      <PersonChips p={s} />
      {s.readiness.key !== 'ready' && <p className="mt-note">This job seeker: {s.readiness.label}. Next: {s.readiness.next}.</p>}
      {q.data.jobs.length === 0 && <p className="sub">No vacancy fits him yet.</p>}
      {q.data.jobs.map((j) => (
        <div key={j.id} className="mt-pair" data-testid="match-job">
          <div className="mt-pair__main">
            <Link to={links.vacancy(j.code, j.business.code)}><b>{j.roleTitle || j.trade}</b></Link> · {j.business.name} · 📍 {[j.area, j.pincode].filter(Boolean).join(' ') || 'Area not set'} · {money(j.salaryMinPaise, j.salaryMaxPaise, j.salaryPeriod)} {(j.readiness.key !== 'ready' || cleanFit(j.fit)) && <Pill r={j.readiness} />}
            <FitLine fit={j.fit} distance={j.distance} />
          </div>
          <div className="mt-act">
            <DisabledBook gate={s.payGate} />
            {j.bookable && links.boxOnly(Boolean(j.notFieldChecked)) ? (
              <button type="button" className="btn bp" aria-expanded={booking === j.id} onClick={() => setBooking(booking === j.id ? null : j.id)}>Book interview</button>
            ) : j.bookable && links.book ? (
              <Link className="btn bp" to={links.book(s.code, j.id)}>Book interview</Link>
            ) : (
              <Link className="btn bs" to={links.vacancy(j.code, j.business.code)}>{j.readiness.key === 'ready' ? 'Open' : j.readiness.next}</Link>
            )}
          </div>
          {booking === j.id && <BookInterviewBox vacancyId={j.id} jobSeekerId={s.code} onClose={() => setBooking(null)} />}
        </div>
      ))}
    </div>
  );
}
