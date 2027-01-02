import { useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { areasParam } from '../../../components/AreaPicker';
import { DeleteProfileMenu } from '../../../components/DeleteProfile/DeleteProfile';
import { ErrorState } from '../../../components/ErrorState';
import { FilterBox } from '../../../components/filter-box/FilterBox';
import { SALARY_BANDS, type FilterGroup, type FilterOption } from '../../../components/filter-box/suggest';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { formatDateTimeIST, formatDayMonthIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useScreenPath } from '../../../portals/PortalContext';
import { RemoveProfileButton } from '../../ceo/JobSeekers/BannedRemove';
import { useDebounced } from '../../ceo/_kit/kit';
import { api, DateChips, DownloadMenu, Line, Pager, price, rangeParams, salary, Steps, Tile, TradeName, useOpenRow, usePage, useRange, useViewer } from './common';
import type { Attention, SeekerFacet, SeekerFacets, SeekerRow, SeekerRows, SeekerSummary, Touch } from './types';

const PAGE_SIZE = 60;
const PATH = '/lists/job-seekers';

type Filters = Record<string, string[]>;

const HINT = {
  no_business: (trade: string) => ({ tone: 'r', text: `No business hiring this trade → field team: find shops for ${trade}` }),
  ask_to_pay: () => ({ tone: 'a', text: 'People wanted, none of ours paid yet → ask them to pay, then book' }),
  book_now: () => ({ tone: 'g', text: 'Paid people ready → book interviews now' }),
};

const ATTENTION: Record<Attention, { tone: string; text: string }> = {
  needs_us: { tone: 'r', text: 'Needs us now' },
  waiting: { tone: 'a', text: 'Waiting on a step' },
  on_track: { tone: 'g', text: 'On track' },
  ended: { tone: 'gy', text: 'Ended' },
};

function steps(ceo: boolean, r: SeekerRow) {
  return [
    { label: 'Consent', state: r.steps.consent },
    { label: price(ceo, 99, 'Paid'), state: r.steps.pay },
    { label: 'Match', state: r.steps.match },
    { label: 'Interview', state: r.steps.interview },
    { label: 'Joined', state: r.steps.joined },
  ];
}

function touch(t: Touch | null): string {
  if (!t) return 'none yet';
  const how = t.how === 'call' ? 'call' : t.how === 'whatsapp' ? 'WhatsApp' : 'link';
  return [`${how} ${formatDateTimeIST(t.at)}`, t.how === 'call' ? (t.answered ? 'answered' : 'not answered') : null, t.by].filter(Boolean).join(' · ');
}

const daysText = (d: number | null) => (d === null ? '—' : d <= 0 ? 'Window over' : `${d} days left`);

/** Job Seekers (owner, 28 Dec 2026, design JobSeekers): the CEO console and the call agent's own people. */
export function JobSeekersList() {
  const { ceo, canDownload, agent } = useViewer();
  const to = useScreenPath();
  const open = useOpenRow();
  const [range, setRange] = useRange();
  const [filters, setFilters] = useState<Filters>({});
  const [areas, setAreas] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('needs_us');
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const q = useDebounced(search.trim());
  const get = (k: string) => filters[k] ?? [];
  const set = (k: string) => (v: string[]) => setFilters((f) => ({ ...f, [k]: v }));

  const dates = rangeParams(range);
  const query: Record<string, string | undefined> = {
    ...dates,
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v.length).map(([k, v]) => [k, v.join(',')])),
    areas: areasParam(areas) || undefined,
    q: q || undefined,
    sort,
  };
  const [page, setPage] = usePage(query);
  const rows = useQuery({ queryKey: ['lists', 'job-seekers', query, page], queryFn: () => api.get<SeekerRows>(PATH, { query: { ...query, page, pageSize: PAGE_SIZE } }), placeholderData: keepPreviousData });
  const summary = useQuery({ queryKey: ['lists', 'job-seekers', 'summary', dates], queryFn: () => api.get<SeekerSummary>(`${PATH}/summary`, { query: dates }) });
  const facets = useQuery({ queryKey: ['lists', 'job-seekers', 'facets', dates], queryFn: () => api.get<SeekerFacets>(`${PATH}/facets`, { query: dates }) });

  const s = summary.data;
  const f = facets.data;
  const list = (k: string): SeekerFacet[] => (f?.[k] as SeekerFacet[] | undefined) ?? [];
  const count = (k: string, key: string) => list(k).find((o) => o.key === key)?.count;
  const fixed = (k: string, pairs: [string, string, string?][]): FilterOption[] => pairs.map(([value, label, group]) => ({ value, label, group, count: count(k, value) }));
  const fromFacet = (k: string): FilterOption[] => list(k).map((o) => ({ value: o.key, label: o.name ?? o.key.replace(/_/g, ' '), count: o.count }));

  const banned = count('step', 'banned');
  const closeDays = count('days', '0_5') ?? 0;
  const stepOptions = fixed('step', [
    ['consent_not_sent', 'Consent link not sent', 'Not done yet'],
    ['consent_not_opened', 'Consent link not opened', 'Not done yet'],
    ['consent_opened', 'Consent link opened, not finished', 'Not done yet'],
    ['pay_link_not_sent', `Consent done, ${price(ceo, 99, 'payment')} link not sent`, 'Not done yet'],
    ['pay_link_not_paid', `${price(ceo, 99, 'Payment')} link sent, not paid`, 'Not done yet'],
    ['paid_waiting_id', 'Paid, ID check left', 'Paid'],
    ['pool_no_vacancy', 'In pool, no vacancy of their work', 'Paid'],
    ['pool_with_vacancy', 'In pool, has a vacancy', 'Paid'],
    ['interview_booked', 'Interview booked', 'Paid'],
    ['selected', 'Selected', 'Paid'],
    ['joined', 'Joined', 'Paid'],
    ['paused', 'Paused', 'Ended'],
    ['closed', 'Closed', 'Ended'],
    ['forfeited', 'Forfeited (3 hits)', 'Ended'],
    ['refunded', 'Refunded', 'Ended'],
    ...(banned !== undefined ? ([['banned', 'Banned', 'Ended']] as [string, string, string][]) : []),
  ]);

  const path = (r: SeekerRow) => (agent ? to('PP-Person', { id: r.code }) : to('C-JobSeeker', { id: r.id }));
  const data = rows.data;
  const extras = (r: SeekerRow) => (
    <>
      <DeleteProfileMenu kind="job_seeker" id={r.id} code={r.code} name={agent ? r.code : r.name} />
      {ceo && r.step === 'banned' && <RemoveProfileButton code={r.code} id={r.id} />}
    </>
  );
  const clear = () => {
    setFilters({});
    setAreas([]);
    setSearch('');
    setSort('needs_us');
  };
  const salaryOptions = SALARY_BANDS.map((o) => ({ ...o, count: count('salary', o.value) }));
  const named = (k: string) => fromFacet(k).map((o) => ({ ...o, label: o.label.charAt(0).toUpperCase() + o.label.slice(1) }));
  const groups: FilterGroup[] = [
    { key: 'trade', label: 'Trade', words: 'trades kind of work job', options: fromFacet('trade'), value: get('trade'), onChange: set('trade') },
    { key: 'areas', label: 'Area', words: 'place location', options: (f?.areas ?? []).map((a) => ({ value: a.name, label: a.name, count: a.count })), value: areas, onChange: setAreas },
    { key: 'salary', label: 'Salary wanted', words: 'pay', options: salaryOptions, value: get('salary'), onChange: set('salary') },
    { key: 'language', label: 'Language', words: 'speaks', options: named('language'), value: get('language'), onChange: set('language') },
    { key: 'paid', label: 'Paid', options: fixed('paid', [['paid_99', `Paid ${price(ceo, 99, 'first part')}`], ['paid_499', ceo ? 'Paid full ₹499' : 'Paid in full'], ['paid_400', `Paid ${ceo ? '₹400 ' : ''}balance`], ['not_paid', 'Not paid'], ['says_paid', 'Says they paid, bank not seen yet']]), value: get('paid'), onChange: set('paid') },
    { key: 'step', label: 'Where they are', words: 'stuck at step', options: stepOptions, value: get('step'), onChange: set('step') },
    { key: 'contact', label: 'Contact', options: fixed('contact', [['waiting_reply', 'Waiting for our reply'], ['never_called', 'Never called'], ['last_call_not_answered', 'Last call not answered'], ['no_contact_3d', 'No contact for 3+ days'], ['called_today', 'Called today']]), value: get('contact'), onChange: set('contact') },
    { key: 'days', label: 'Days left', words: 'refund', options: fixed('days', [['over', 'Window over'], ['0_5', 'Ends in 0 – 5 days'], ['6_15', '6 – 15 days'], ['16_30', '16 – 30 days']]), value: get('days'), onChange: set('days') },
    { key: 'hits', label: 'Hits', options: fixed('hits', [['0', '0 hits'], ['1', '1 hit'], ['2', '2 hits (one more forfeits)'], ['forfeited', 'Forfeited']]), value: get('hits'), onChange: set('hits') },
    ...(agent ? [] : [{ key: 'handledBy', label: 'Handled by', words: 'agent', options: fromFacet('handledBy'), value: get('handledBy'), onChange: set('handledBy') }]),
    { key: 'gender', label: 'Gender', options: named('gender'), value: get('gender'), onChange: set('gender') },
    { key: 'age', label: 'Age', options: fixed('age', [['18_24', '18 – 24'], ['25_34', '25 – 34'], ['35_44', '35 – 44'], ['45_plus', '45 and above'], ['unknown', 'Not known']]), value: get('age'), onChange: set('age') },
    { key: 'travel', label: 'Will travel', words: 'distance km', options: fixed('travel', [['upto_5', 'Up to 5 km'], ['upto_10', 'Up to 10 km'], ['upto_20', 'Up to 20 km'], ['above_20', 'Above 20 km'], ['unknown', 'Not known']]), value: get('travel'), onChange: set('travel') },
    { key: 'heardFrom', label: 'Heard from', options: fromFacet('heardFrom'), value: get('heardFrom'), onChange: set('heardFrom') },
    { key: 'has', label: 'Also', words: 'app cv do not call', options: fixed('has', [['app', 'Has the Laboura app'], ['do_not_call', 'Do not call'], ['has_cv', 'Has CV']]), value: get('has'), onChange: set('has') },
  ];
  const listRef = useRef<HTMLDivElement>(null);
  const tradeKey = (name: string) => list('trade').find((o) => o.name === name)?.key ?? name.toLowerCase();
  const onlyTrade = (name: string) => get('trade').length === 1 && get('trade')[0] === tradeKey(name);
  /** The trade table counts everyone in the dates, so a tap drops the other filters: the cards then match the number tapped. */
  const showTrade = (name: string) => {
    const off = onlyTrade(name);
    setFilters(off ? {} : { trade: [tradeKey(name)] });
    setAreas([]);
    setSearch('');
    if (!off) listRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  };
  const max = Math.max(1, ...(s?.trades ?? []).map((t) => t.jobSeekers));

  return (
    <div className="lb-page ll1">
      <TopBar
        title={agent ? 'My job seekers' : 'Job Seekers'}
        subtitle={agent ? 'Your people · tap a person to open everything about them' : 'Everyone who registered with us · tap a person to open everything about them'}
        actions={
          <div className="row-btns">
            {banned ? (
              <button type="button" className="b danger" aria-pressed={get('step').includes('banned')} onClick={() => set('step')(get('step').includes('banned') ? [] : ['banned'])}>
                Banned · {banned}
              </button>
            ) : null}
            <button type="button" className="b" aria-pressed={get('days').includes('0_5')} onClick={() => set('days')(get('days').includes('0_5') ? [] : ['0_5'])}>
              Close to a refund · {closeDays}
            </button>
            <Link className="b pr" to={to('CA08-Register')}>
              + Register job seeker
            </Link>
          </div>
        }
      />
      <DateChips value={range} onChange={setRange} note="One choice for the whole page · counts, trades, cards and downloads follow it (by the day they registered)" />

      {summary.isError && !s && <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />}
      {summary.isPending && <SkeletonCard height={260} />}
      {s && (
        <>
          <div className="tiles">
            <Tile testId="tile-seekers" title="Job seekers" big={s.jobSeekers.total} sub="registered" check={`${s.jobSeekers.paid.total} + ${s.jobSeekers.consentNotDone} + ${s.jobSeekers.paymentNotPaid.total} + ${s.jobSeekers.banned} = ${s.jobSeekers.total}`}>
              <Line tone="grn" part="total" label="Paid" value={s.jobSeekers.paid.total} />
              <Line indent label={`Paid ${price(ceo, 99, 'first part')}${ceo ? ' (first part)' : ''}`} value={s.jobSeekers.paid.firstPart} />
              <Line indent label={ceo ? 'Paid full ₹499 at once' : 'Paid in full at once'} value={s.jobSeekers.paid.fullAtOnce} />
              <Line indent label={`Of the first part, ${ceo ? '₹400 ' : ''}rest paid after job`} value={s.jobSeekers.paid.balancePaid} />
              <div className="s">Stuck at</div>
              <Line part="total" label="Consent link not done" value={s.jobSeekers.consentNotDone} />
              <Line part="total" label="Payment link not paid" value={s.jobSeekers.paymentNotPaid.total} />
              <Line part="total" label="Banned" value={s.jobSeekers.banned} />
            </Tile>
            <Tile testId="tile-paid" title="Paid people now" big={s.paidNow.total} sub="paid and in the pool, free to match" check={`${s.paidNow.withVacancy} + ${s.paidNow.withoutVacancy} = ${s.paidNow.total}`}>
              <Line tone="grn" part="total" label="With a vacancy of their work" value={s.paidNow.withVacancy} />
              <Line tone="red" part="total" label="No vacancy of their work" value={s.paidNow.withoutVacancy} />
              <Line label="Interview booked" value={s.paidNow.interviewBooked} />
              <Line label="Selected" value={s.paidNow.selected} />
              <Line label="Joined" value={s.paidNow.joined} />
              <Line label="ID check left" value={s.paidNow.waitingForId} />
            </Tile>
            <Tile
              testId="tile-promise"
              title="30-day promise"
              big={ceo && s.promise.refundablePaise !== undefined ? formatINR(s.promise.refundablePaise) : s.promise.refundable}
              sub={ceo ? 'can go back if no interview' : 'people who can get the money back if no interview'}
              check={`${s.promise.over} + ${s.promise.ends0to5} + ${s.promise.ends6to15} + ${s.promise.ends16to30} = ${s.promise.running}`}
            >
              <Line label="Days counting now" value={s.promise.running} />
              <Line part="total" label="Window over" value={s.promise.over} />
              <Line part="total" label="Ends in 0 – 5 days" value={s.promise.ends0to5} />
              <Line part="total" label="Ends in 6 – 15 days" value={s.promise.ends6to15} />
              <Line part="total" label="Ends in 16 – 30 days" value={s.promise.ends16to30} />
              <Line label="When the money can go back" value={s.promise.moneyBackFrom ? `${formatDayMonthIST(`${s.promise.moneyBackFrom}T00:00:00+05:30`)} – ${formatDayMonthIST(`${s.promise.moneyBackTo}T00:00:00+05:30`)}` : '—'} />
              <Line label="Refunds asked · paid" value={`${s.promise.refunds.asked} · ${s.promise.refunds.paid}${ceo && s.promise.refunds.paidPaise !== undefined ? ` (${formatINR(s.promise.refunds.paidPaise)})` : ''}`} />
            </Tile>
          </div>

          <section className="c" aria-label="Job seekers by trade">
            <div className="hd">
              <h2 className="t">Job seekers by trade · and the jobs businesses have for them</h2>
              <span className="s">{s.tradeCount} trades · biggest first · tap one to see only those people</span>
            </div>
            <div className="sc trades">
              <table className="lt">
                <thead>
                  <tr>
                    <th>Trade</th>
                    <th>Job seekers</th>
                    <th>Paid</th>
                    <th>Vacancies</th>
                    <th>People wanted</th>
                    <th>What it means</th>
                  </tr>
                </thead>
                <tbody>
                  {s.trades.map((t) => {
                    const hint = HINT[t.hint](t.trade.toLowerCase());
                    return (
                      <tr key={t.trade} className="click" onClick={() => showTrade(t.trade)}>
                        <td>
                          <TradeName name={t.trade} on={onlyTrade(t.trade)} onPick={() => showTrade(t.trade)} />
                        </td>
                        <td>
                          <div className="barw">
                            <div className="bar" style={{ width: `${Math.round((t.jobSeekers / max) * 100)}%` }}>
                              <span style={{ width: `${t.jobSeekers ? Math.round((t.paid / t.jobSeekers) * 100) : 0}%` }} />
                            </div>
                            <b>{t.jobSeekers}</b>
                          </div>
                        </td>
                        <td>{t.paid}</td>
                        <td>{t.vacancies}</td>
                        <td>{t.peopleWanted}</td>
                        <td>
                          <span className={`p wrap ${hint.tone}`}>{hint.text}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <div className="c" ref={listRef}>
        <FilterBox
          groups={groups}
          search={search}
          onSearch={setSearch}
          searchLabel="Search name, phone or JS- code"
          placeholder="Name, phone, trade, salary, area, language…"
          sort={{ value: sort, onChange: setSort, options: [['needs_us', 'Needs us first'], ['refund_soonest', 'Refund date soonest'], ['newest', 'Newest registered'], ['oldest', 'Oldest registered'], ['name', 'Name A–Z']] }}
          onClear={clear}
        />
      </div>

      <div className="hd">
        <div className="row-btns">
          {(['needs_us', 'waiting', 'on_track', 'ended'] as const).map((a) => (
            <button key={a} type="button" className={`p ${ATTENTION[a].tone}`} aria-pressed={get('attention').includes(a)} onClick={() => set('attention')(get('attention').includes(a) ? [] : [a])}>
              {ATTENTION[a].text} · {data?.tabs[a] ?? 0}
            </button>
          ))}
          <span className="s">
            · {data?.rows.length ?? 0} shown of {data?.total ?? 0}
          </span>
        </div>
        <div className="row-btns">
          {canDownload && (
            <DownloadMenu
              path={`${PATH}/export`}
              name="job-seekers"
              all={dates}
              filtered={query}
              pdf={() => ({
                title: `Job seekers · ${dates.from ? `${dates.from} to ${dates.to}` : 'all time'}${q ? ' · search' : ''}`,
                headers: ['Code', 'Name', 'Phone', 'Trade', 'Area', 'What is happening now'],
                rows: (data?.rows ?? []).map((r) => [r.code, r.name, r.phone, r.trade ?? '', r.area ?? '', r.now]),
              })}
            />
          )}
          <button type="button" className={view === 'cards' ? 'dc on' : 'dc'} aria-pressed={view === 'cards'} onClick={() => setView('cards')}>
            Cards
          </button>
          <button type="button" className={view === 'table' ? 'dc on' : 'dc'} aria-pressed={view === 'table'} onClick={() => setView('table')}>
            Table
          </button>
        </div>
      </div>

      {rows.isError && <ErrorState error={rows.error} onRetry={() => void rows.refetch()} />}
      {rows.isPending && <SkeletonCard height={400} />}
      {data && data.rows.length === 0 && <p className="s">No rows match these filters. Change a filter to see more.</p>}
      {data && data.rows.length > 0 && (
        <div className="rowsbox" data-testid="rows-box">
          {view === 'cards' ? (
            <ul className="cards">
              {data.rows.map((r) => (
                <li key={r.id} className="pcard" data-testid={`row-${r.code}`} {...open(path(r))}>
                  <div className="top">
                    <span className="av" aria-hidden="true">
                      {r.name.charAt(0).toUpperCase()}
                    </span>
                    <div className="who">
                      <Link to={path(r)}>
                        <b>{r.name}</b>
                      </Link>
                      <div className="s">
                        {r.code} · {r.phone}
                      </div>
                    </div>
                    <div className="st">
                      <span className="p gy">{r.statusLabel}</span>
                      <span className={`p ${ATTENTION[r.attention].tone}`}>{ATTENTION[r.attention].text}</span>
                    </div>
                  </div>
                  <div>
                    <b>{r.trade ?? 'No trade yet'}</b> · wants {salary(ceo, r.salaryMinPaise, r.salaryMaxPaise, r.salaryPeriod)}
                    <div className="s">{[r.area, r.pincode].filter(Boolean).join(' · ') || 'No area yet'}</div>
                  </div>
                  <div className="s">
                    Registered <b>{formatDayMonthIST(r.registeredAt)}</b>
                    {r.activeSince && (
                      <>
                        {' '}
                        · Active since <b>{formatDayMonthIST(r.activeSince)}</b>
                      </>
                    )}
                  </div>
                  <Steps marks={steps(ceo, r)} />
                  <div className={`now ${ATTENTION[r.attention].tone}`}>{r.now}</div>
                  <div className="row-btns">
                    {r.daysLeft !== null && <span className={`p ${r.daysLeft <= 5 ? 'r' : 'g'}`}>{daysText(r.daysLeft)}</span>}
                    <span className={`p ${r.vacancies.count ? 'g' : 'r'}`}>{r.vacancies.count} vacancies of this work</span>
                    {r.hits > 0 && <span className="p a">{`${r.hits}/${r.maxHits} hits`}</span>}
                  </div>
                  <div className="lc">
                    <b>We:</b> {touch(r.lastWe)}
                    <br />
                    <b>They:</b> {touch(r.lastThem)}
                  </div>
                  <div className="ft">
                    <span className="s">{r.handledBy?.name ?? 'Nobody yet'}</span>
                    <span className="row-btns">
                      {extras(r)}
                      <Link className="b pr" to={path(r)}>
                        Open →
                      </Link>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <table className="lt">
              <thead>
                <tr>
                  {['Person', 'Trade · wants', 'Area', 'Registered · active', 'Steps', 'What is happening now', 'Days left', 'Hits', 'We last', 'They last', 'Handled by', ''].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="click" data-testid={`row-${r.code}`} {...open(path(r))}>
                    <td>
                      <b>{r.name}</b>
                      <div className="s">
                        {r.code} · {r.phone}
                      </div>
                      <span className="p gy">{r.statusLabel}</span>
                    </td>
                    <td>
                      {r.trade ?? '—'}
                      <div className="s">{salary(ceo, r.salaryMinPaise, r.salaryMaxPaise, r.salaryPeriod)}</div>
                    </td>
                    <td>{[r.area, r.pincode].filter(Boolean).join(' · ')}</td>
                    <td>
                      {formatDayMonthIST(r.registeredAt)}
                      {r.activeSince && <div className="s">active {formatDayMonthIST(r.activeSince)}</div>}
                    </td>
                    <td className="stc">
                      <Steps marks={steps(ceo, r)} />
                    </td>
                    <td>{r.now}</td>
                    <td>{daysText(r.daysLeft)}</td>
                    <td>
                      {r.hits}/{r.maxHits}
                    </td>
                    <td className="s">{touch(r.lastWe)}</td>
                    <td className="s">{touch(r.lastThem)}</td>
                    <td>{r.handledBy?.name ?? 'Nobody yet'}</td>
                    <td>
                      <span className="row-btns">
                        {extras(r)}
                        <Link className="b pr" to={path(r)}>
                          Open
                        </Link>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {data && <Pager page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />}
    </div>
  );
}
