import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AreaPicker } from '../../../components/AreaPicker';
import { StatusPill } from '../../../components/Badge';
import { Button, ButtonLink } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { downloadTextFile, toCsv } from '../../../lib/csv';
import { addDaysToKey, formatDateTimeIST, istDateKey } from '../../../lib/format/date';
import { periodFor } from '../../../lib/period';
import { useClock } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { CopyLinkButton } from '../../call-agent/_lib/CopyLinkButton';
import { CAN_BOOK, STEPS, jobsText, payShort, peopleLeft, peopleText, stepInfo } from '../../shared/vacancies/format';
import type { VacancyListResponse, VacancyRow, VacancyStep, VacancySummary } from '../../shared/vacancies/types';
import { VacancyJobsList } from '../../shared/vacancies/VacancyJobsList';
import '../../shared/vacancies/vacancies-list.css';
import { SearchSelect } from '../../../components/fields/SearchSelect';

type DateChip = 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';
const DATE_CHIPS: ReadonlyArray<[DateChip, string]> = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']];
type View = 'group' | 'cards' | 'table';
const VIEWS: ReadonlyArray<[View, string]> = [['group', 'By kind of work'], ['cards', 'Cards'], ['table', 'Table']];

/** One tick-several filter: the words of each job, and the choices always listed (a choice with 0 stays). */
interface FilterDef {
  key: string;
  label: string;
  of: (r: VacancyRow) => string;
  fixed?: string[];
}
const STATUS_WORDS: Record<string, string> = { draft: 'Draft', awaiting_confirmation: 'Waiting for owner', pending_tl_check: 'Team Lead check', open: 'Open' };
const PLAN_WORDS: Record<string, string> = { starter: '① ₹499 first hire', guarantee: '② 15% · ₹499 now', full_at_selection: '③ 15% at selection' };
const MONEY_WORDS: Record<VacancyRow['money']['kind'], string> = {
  covered: 'Covered by ₹499', paid: 'Paid', partly_paid: 'Partly paid', paid_on_other: 'Paid on another job',
  business_paid: 'Business paid', at_selection: '15% at selection', not_paid: 'Not paid',
};
const oursWords = (r: VacancyRow) => (r.ourPeople === 0 ? 'Nobody of ours' : r.ourPeoplePaid > 0 ? 'Some paid ₹99' : 'Fit, none paid');
const openWords = (r: VacancyRow) => (r.daysOpen <= 2 ? '0 – 2 days' : r.daysOpen <= 4 ? '3 – 4 days' : r.daysOpen <= 6 ? '5 – 6 days' : r.daysOpen <= 13 ? '7 – 13 days' : '14+ days');
const sizeWords = (r: VacancyRow) => (r.headcount <= 1 ? '1 person' : r.headcount <= 5 ? '2 – 5 people' : '6+ people');
const FILTERS: FilterDef[] = [
  { key: 'status', label: 'Status', of: (r) => STATUS_WORDS[r.status] ?? r.status, fixed: Object.values(STATUS_WORDS) },
  { key: 'step', label: 'Stuck at', of: (r) => stepInfo(r.step).short, fixed: STEPS.map((s) => s.short) },
  { key: 'plan', label: 'Plan', of: (r) => PLAN_WORDS[r.plan] ?? r.plan, fixed: Object.values(PLAN_WORDS) },
  { key: 'money', label: 'Money', of: (r) => MONEY_WORDS[r.money.kind], fixed: Object.values(MONEY_WORDS) },
  { key: 'ours', label: 'People of ours', of: oursWords, fixed: ['Some paid ₹99', 'Fit, none paid', 'Nobody of ours'] },
  { key: 'open', label: 'Open for', of: openWords, fixed: ['0 – 2 days', '3 – 4 days', '5 – 6 days', '7 – 13 days', '14+ days'] },
  { key: 'area', label: 'Area', of: (r) => r.area ?? 'Area not saved' },
  { key: 'trade', label: 'Kind of work', of: (r) => r.trade },
  { key: 'size', label: 'People needed', of: sizeWords, fixed: ['1 person', '2 – 5 people', '6+ people'] },
  { key: 'by', label: 'Added by', of: (r) => r.addedBy ?? 'Not recorded' },
];

const isPaid = (r: VacancyRow) => !['not_paid', 'at_selection'].includes(r.money.kind);
const SORTS: Record<string, { label: string; by: (a: VacancyRow, b: VacancyRow) => number }> = {
  paid: { label: 'Paid first, then oldest', by: (a, b) => Number(isPaid(b)) - Number(isPaid(a)) || a.addedAt.localeCompare(b.addedAt) },
  oldest: { label: 'Oldest', by: (a, b) => a.addedAt.localeCompare(b.addedAt) },
  newest: { label: 'Newest', by: (a, b) => b.addedAt.localeCompare(a.addedAt) },
  people: { label: 'Most people needed', by: (a, b) => peopleLeft(b) - peopleLeft(a) },
  business: { label: 'Business A–Z', by: (a, b) => a.business.name.localeCompare(b.business.name) },
};

/**
 * The CEO's Vacancies page (owner, locked 28 Dec 2026): three tiles (jobs right now · what to do to fill them · ₹499 going
 * back soon), filters, then one list of all jobs in three views. The dates pick jobs by the day they were added.
 * Data: GET /lists/vacancies/summary and GET /lists/vacancies.
 */
export default function CeoVacancies() {
  const to = useScreenPath();
  const clock = useClock();
  const summary = useQuery({ queryKey: ['lists', 'vacancies', 'summary'], queryFn: () => api.get<VacancySummary>('/lists/vacancies/summary') });
  const list = useQuery({ queryKey: ['lists', 'vacancies', 'all'], queryFn: () => api.get<VacancyListResponse>('/lists/vacancies') });
  const [chip, setChip] = useState<DateChip>('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [sort, setSort] = useState('paid');
  const [view, setView] = useState<View>('group');
  const [sending, setSending] = useState<VacancyRow | null>(null);
  const listRef = useRef<HTMLElement>(null);

  const range = useMemo(() => {
    const today = istDateKey(clock());
    if (chip === 'all') return null;
    if (chip === 'today') return { from: today, to: today };
    if (chip === 'yesterday') return { from: addDaysToKey(today, -1), to: addDaysToKey(today, -1) };
    if (chip === 'custom') return { from: custom.from || '0000-00-00', to: custom.to || '9999-99-99' };
    return periodFor(chip, clock());
  }, [chip, custom, clock]);

  const all = list.data?.items ?? [];
  const dated = range
    ? all.filter((r) => {
        const day = istDateKey(new Date(r.addedAt));
        return day >= range.from && day <= range.to;
      })
    : all;
  const text = search.trim().toLowerCase();
  const rows = dated
    .filter((r) => !text || [r.code, r.trade, r.business.name, r.business.code, r.area ?? ''].some((v) => v.toLowerCase().includes(text)))
    .filter((r) => FILTERS.every((f) => !picked[f.key]?.length || picked[f.key]!.includes(f.of(r))))
    .sort(SORTS[sort]!.by);

  const filtered = Boolean(text) || Object.values(picked).some((v) => v.length);
  const clear = () => {
    setSearch('');
    setPicked({});
  };
  const showStep = (step: VacancyStep) => {
    setPicked({ step: [stepInfo(step).short] });
    setSearch('');
    listRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  };

  const download = () => {
    const csv = toCsv(rows, [
      { header: 'Code', value: (r) => r.code },
      { header: 'Work', value: (r) => r.trade },
      { header: 'Business', value: (r) => r.business.name },
      { header: 'Area', value: (r) => r.area },
      { header: 'Pay', value: (r) => payShort(r.salaryMinPaise, r.salaryMaxPaise, r.salaryPeriod) },
      { header: 'People needed', value: (r) => r.headcount },
      { header: 'Filled', value: (r) => r.filled },
      { header: 'Can we book', value: (r) => CAN_BOOK[r.canBook].label },
      { header: 'Stuck at', value: (r) => stepInfo(r.step).short },
      { header: 'Paid for', value: (r) => r.money.words },
      { header: 'Our people', value: (r) => r.ourPeople },
      { header: 'Our people paid', value: (r) => r.ourPeoplePaid },
      { header: 'Days open', value: (r) => r.daysOpen },
      { header: 'Added', value: (r) => formatDateTimeIST(r.addedAt) },
      { header: 'Added by', value: (r) => r.addedBy },
    ]);
    downloadTextFile('vacancies.csv', csv, undefined, { list: '/lists/vacancies', filters: { ...picked, dates: chip } });
  };

  /** The one next step of a job, as a button. */
  const action = (r: VacancyRow): ReactNode => {
    const info = stepInfo(r.step);
    const open = <ButtonLink variant="secondary" to={to('C-Vacancy', { id: r.id })}>Open</ButtonLink>;
    if (r.step === 'not_signed' || r.step === 'fee_needed' || r.step === 'owner_not_confirmed') {
      return (
        <>
          <Button variant="primary" onClick={() => setSending(r)}>{info.action}</Button>
          {open}
        </>
      );
    }
    const target = r.step === 'call_people' ? to('CA-Matches') : r.step === 'business_stopped' ? to('PP-Business', { id: r.business.id }) : to('C-Vacancy', { id: r.id });
    return (
      <>
        {r.step !== 'nobody_of_ours' && <ButtonLink variant="primary" to={target}>{info.action}</ButtonLink>}
        {open}
      </>
    );
  };

  return (
    <div className="lb-page">
      <TopBar
        icon="vacancies"
        iconTone="royal"
        title="Vacancies"
        subtitle="Every job a business wants filled · open one to see everything about it"
        actions={<ButtonLink variant="primary" to={to('CA09-AddVacancy')}>+ Add vacancy</ButtonLink>}
      />

      <div className="vx-chips" role="group" aria-label="Added on">
        {DATE_CHIPS.map(([key, label]) => (
          <button key={key} type="button" className="vx-chip" aria-pressed={chip === key} onClick={() => setChip(key)}>{label}</button>
        ))}
        {chip === 'custom' && (
          <>
            <label className="sub">From <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></label>
            <label className="sub">To <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></label>
          </>
        )}
        <span className="sub">Everything here is “right now”; the dates pick jobs by the day they were added.</span>
      </div>

      {(summary.error || list.error) && <ErrorState error={summary.error ?? list.error} onRetry={() => { void summary.refetch(); void list.refetch(); }} />}
      {(!summary.data || !list.data) && !summary.error && !list.error && <SkeletonCard height={340} />}
      {summary.data && list.data && (
        <>
          <Tiles summary={summary.data} dated={range ? dated : null} onStep={showStep} />

          <section className="card vx-filter" aria-label="Filters" ref={listRef}>
            <div className="vx-row">
              <label className="field">
                <span>Search</span>
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cook, waiter… or business, VC- code" />
              </label>
              {FILTERS.map((f) => {
                const counts = new Map<string, number>((f.fixed ?? []).map((v) => [v, 0]));
                for (const r of dated) counts.set(f.of(r), (counts.get(f.of(r)) ?? 0) + 1);
                return (
                  <AreaPicker
                    key={f.key}
                    areas={[...counts].map(([name, count]) => ({ name, count }))}
                    value={picked[f.key] ?? []}
                    onChange={(v) => setPicked((p) => ({ ...p, [f.key]: v }))}
                    labels={{ label: f.label, all: 'All', find: `Find in ${f.label.toLowerCase()}`, clear: 'Clear', none: 'None', more: (n) => `+${n} more` }}
                  />
                );
              })}
              <label className="field">
                <span>Sort</span>
                <SearchSelect value={sort} onChange={(e) => setSort(e.target.value)}>
                  {Object.entries(SORTS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
                </SearchSelect>
              </label>
              {filtered && <button type="button" className="lb-ca-link" onClick={clear}>Clear all</button>}
            </div>
            <p className="sub" role="status" data-testid="vx-count">
              Showing {rows.length} of {jobsText(all.length)} · {peopleText(rows.reduce((s, r) => s + peopleLeft(r), 0))} wanted
            </p>
          </section>

          <section className="card vx-filter">
            <div className="vx-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="h3">All {jobsText(all.length)}</h2>
              <div className="vx-chips">
                <Button variant="secondary" onClick={download} disabled={!rows.length}>Download (Excel)</Button>
                <div className="vx-chips" role="group" aria-label="View">
                  {VIEWS.map(([key, label]) => (
                    <button key={key} type="button" className="vx-chip" aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
                  ))}
                </div>
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="sub">No job matches these filters.</p>
            ) : view === 'group' ? (
              <ByWork rows={rows} facets={list.data.facets.trades} actions={action} />
            ) : view === 'cards' ? (
              <Cards rows={rows} actions={action} />
            ) : (
              <Table rows={rows} actions={action} />
            )}
          </section>
        </>
      )}
      {sending && <SendModal row={sending} onClose={() => setSending(null)} />}
    </div>
  );
}

/** With dates picked, jobs and steps are counted from those jobs; "our job seekers" is a count of people, known for all time only. */
function Tiles({ summary, dated, onStep }: { summary: VacancySummary; dated: VacancyRow[] | null; onStep: (step: VacancyStep) => void }) {
  const wanted = dated ? dated.reduce((s, r) => s + r.headcount, 0) : summary.now.peopleWanted;
  const filled = dated ? dated.reduce((s, r) => s + Math.min(r.filled, r.headcount), 0) : summary.now.filled;
  const jobs = dated ? dated.length : summary.now.jobs;
  const businesses = dated ? new Set(dated.map((r) => r.business.id)).size : summary.now.businesses;
  // Server steps with nothing in them are left out, so the lines add up as printed.
  const lines = STEPS.map((s) => ({ ...s, count: dated ? dated.filter((r) => r.step === s.step).length : summary.toDo.steps.find((x) => x.step === s.step)?.count ?? 0 })).filter((l) => l.count > 0);
  const refunds = summary.refundSoon.items;
  return (
    <div className="vx-tiles">
      <section className="card vx-tile" aria-label="Jobs right now">
        <h2 className="h3">Jobs right now</h2>
        <div className="vx-tile__big">{jobs}</div>
        <p className="sub">open jobs at {businesses} {businesses === 1 ? 'business' : 'businesses'}</p>
        <div className="vx-tile__body">
          <div className="vx-line"><span>People wanted</span><b>{wanted}</b></div>
          <div className="vx-line"><span>Filled so far</span><b>{filled}</b></div>
          <div className="vx-line"><span>Our job seekers who do this work</span><b>{dated ? '—' : summary.now.ourSeekers}</b></div>
          <div className="vx-line"><span>Of them paid the ₹99</span><b>{dated ? '—' : summary.now.ourSeekersPaid}</b></div>
        </div>
        <p className="sub">wanted {wanted} = filled {filled} + still to fill {wanted - filled}</p>
      </section>
      <section className="card vx-tile" aria-label="What to do to fill them">
        <h2 className="h3">What to do to fill them</h2>
        <div className="vx-tile__big">{jobs}</div>
        <p className="sub">jobs · each in one line only, the first thing missing</p>
        <div className="vx-tile__body">
          {lines.map((l) => (
            <div key={l.step} className="vx-line">
              <button type="button" className="vx-link" onClick={() => onStep(l.step)}>{l.todo}</button>
              <span className="vx-line__end">
                <b>{jobsText(l.count)}</b>
                <Button variant="secondary" onClick={() => onStep(l.step)}>{l.action}</Button>
              </span>
            </div>
          ))}
        </div>
        <p className="sub" data-testid="vx-sum">
          {lines.length ? `${lines.map((l) => l.count).join('+')} = ${lines.reduce((s, l) => s + l.count, 0)} · tap a line to see those jobs` : 'No open job.'}
        </p>
      </section>
      <section className="card vx-tile" aria-label="₹499 going back soon">
        <h2 className="h3">₹499 going back soon</h2>
        <div className="vx-tile__big">{refunds.length}</div>
        <p className="sub">{refunds.length === 1 ? 'business' : 'businesses'} paid · refund if nobody selected in {summary.refundSoon.refundDays} days</p>
        <div className="vx-tile__body">
          {refunds.map((r) => (
            <div key={r.businessId} className="vx-line">
              <span>
                <b>{r.businessName}</b> · {r.vacancies.length ? r.vacancies.map((v) => v.trade).join(', ') : 'no vacancy saved'}
              </span>
              <span className="vx-line__end">
                <b>{r.refundRaised ? 'refund waiting' : `${r.daysLeft} ${r.daysLeft === 1 ? 'day' : 'days'} · ${shortDay(r.refundDate)}`}</b>
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;

type Actions = (r: VacancyRow) => ReactNode;

function ByWork({ rows, facets, actions }: { rows: VacancyRow[]; facets: VacancyListResponse['facets']['trades']; actions: Actions }) {
  const groups = new Map<string, VacancyRow[]>();
  for (const r of rows) groups.set(r.trade, [...(groups.get(r.trade) ?? []), r]);
  const need = (jobs: VacancyRow[]) => jobs.reduce((s, r) => s + peopleLeft(r), 0);
  const ordered = [...groups].sort((a, b) => need(b[1]) - need(a[1]) || a[0].localeCompare(b[0]));
  return (
    <div className="vx-scroll" data-testid="view-group">
      {ordered.map(([trade, jobs]) => {
        const facet = facets.find((f) => f.trade.toLowerCase() === trade.toLowerCase());
        const ours = facet?.ourPeople ?? Math.max(...jobs.map((j) => j.ourPeople));
        const ask = facet?.ourPeopleAskPaise ?? null;
        const monthly = jobs.filter((j) => j.salaryPeriod !== 'daily');
        const lows = monthly.map((j) => j.salaryMinPaise ?? j.salaryMaxPaise).filter((v): v is number => v !== null);
        const highs = monthly.map((j) => j.salaryMaxPaise ?? j.salaryMinPaise).filter((v): v is number => v !== null);
        const top = highs.length ? Math.max(...highs) : null;
        return (
          <section key={trade} className="vx-group" aria-label={trade}>
            <div className="vx-group__head">
              <div>
                <h3>{trade}</h3> <span className="sub">· {jobsText(jobs.length)} · <b>{peopleText(need(jobs))}</b>{top !== null ? ` · pay ${payShort(Math.min(...lows), top)}` : ''}</span>
              </div>
              <div className="sub">
                {ours ? <b>{ours} of ours do this work</b> : <b className="vx-short">nobody of ours</b>}
                {ask !== null && top !== null && (ask <= top
                  ? <span className="vx-fits"> · our people ask about {payShort(ask, ask)} ✓ fits</span>
                  : <span className="vx-short"> · our people ask about {payShort(ask, ask)}, jobs pay up to {payShort(top, top)}</span>)}
              </div>
            </div>
            <VacancyJobsList label={`${trade} jobs`} rows={jobs} near={false} showWork={false} boxed={false} actions={actions} />
          </section>
        );
      })}
    </div>
  );
}

function Cards({ rows, actions }: { rows: VacancyRow[]; actions: Actions }) {
  return (
    <div className="vx-scroll" data-testid="view-cards">
      <div className="vx-cards">
        {rows.map((r) => (
          <article key={r.id} className="card vx-card" aria-label={`${r.trade}, ${r.business.name}, ${r.code}`}>
            <div className="vx-group__head">
              <b>{r.trade} × {r.headcount}</b>
              <StatusPill tone={r.status === 'open' ? 'good' : 'muted'}>{STATUS_WORDS[r.status] ?? r.status}</StatusPill>
            </div>
            <span className="sub">{r.code} · {r.business.name}</span>
            <span>📍 {r.area ?? 'Area not saved'} · <b>{payShort(r.salaryMinPaise, r.salaryMaxPaise, r.salaryPeriod)}</b></span>
            <span className="sub">{r.filled} of {r.headcount} filled · open {r.daysOpen} days · added by {r.addedBy ?? 'not recorded'}</span>
            <span><StatusPill tone={stepInfo(r.step).tone}>{stepInfo(r.step).short}</StatusPill> <StatusPill tone={CAN_BOOK[r.canBook].tone}>{CAN_BOOK[r.canBook].label}</StatusPill></span>
            <span className="sub">{r.money.words}</span>
            <span className="sub">{r.signed ? 'Signed' : 'Not signed'} · our people: {r.ourPeople} fit · {r.ourPeoplePaid} paid ₹99</span>
            <div className="vl-act">{actions(r)}</div>
          </article>
        ))}
      </div>
    </div>
  );
}

function Table({ rows, actions }: { rows: VacancyRow[]; actions: Actions }) {
  return (
    <div className="vx-scroll" data-testid="view-table">
      <table className="vx-table">
        <thead>
          <tr>{['Vacancy', 'Business', 'People', 'Salary', 'Open for', 'Can we book?', 'Stuck at', 'Paid for?', 'Our people', 'Added by', 'Next step'].map((h) => <th key={h} scope="col">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><b>{r.trade}</b><br /><span className="code">{r.code}</span><br /><span className="sub">{STATUS_WORDS[r.status] ?? r.status}</span></td>
              <td>{r.business.name}<br /><span className="sub">{r.area ?? '—'} · {r.signed ? 'Signed' : 'Not signed'}</span></td>
              <td>{r.headcount} · {r.filled} filled</td>
              <td>{payShort(r.salaryMinPaise, r.salaryMaxPaise, r.salaryPeriod)}</td>
              <td>{r.daysOpen} days</td>
              <td><StatusPill tone={CAN_BOOK[r.canBook].tone}>{CAN_BOOK[r.canBook].label}</StatusPill></td>
              <td>{stepInfo(r.step).short}</td>
              <td>{r.money.words}</td>
              <td>{r.ourPeople} fit · {r.ourPeoplePaid} paid</td>
              <td>{r.addedBy ?? '—'}<br /><span className="sub">{formatDateTimeIST(r.addedAt)}</span></td>
              <td><div className="vl-act">{actions(r)}</div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The link the owner needs next, sent by the existing routes. */
function SendModal({ row, onClose }: { row: VacancyRow; onClose: () => void }) {
  const qc = useQueryClient();
  const biz = encodeURIComponent(row.business.id);
  const vac = encodeURIComponent(row.id);
  const kind = row.step === 'not_signed'
    ? { title: 'Send agreement link', run: `/businesses/${biz}/journey/resend`, copy: <CopyLinkButton copyPath={`/businesses/${biz}/journey/copy`} testId="vx-copy" /> }
    : row.step === 'fee_needed'
      ? { title: 'Send ₹499 link', run: `/businesses/${biz}/first-hire/payment-request`, copy: <CopyLinkButton copyPath={`/businesses/${biz}/first-hire/payment-request/copy`} testId="vx-copy" /> }
      : { title: 'Send confirm link', run: `/vacancies/${vac}/confirmation-link`, copy: <CopyLinkButton copyPath={`/vacancies/${vac}/confirmation-link/copy`} testId="vx-copy" /> };
  return (
    <Modal open onClose={onClose} width={440} title={kind.title}>
      <p className="sub">{row.trade} · {row.business.name} · {row.code}</p>
      <SendLinkButtons
        testId="vx-send"
        memoryKey={`vacancies:${kind.run}`}
        run={(channel) => api.post(kind.run, { channel })}
        onSent={() => void qc.invalidateQueries({ queryKey: ['lists', 'vacancies'] })}
      />
      {kind.copy}
    </Modal>
  );
}
