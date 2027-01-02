import { useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { areasParam } from '../../../components/AreaPicker';
import { DeleteProfileMenu } from '../../../components/DeleteProfile/DeleteProfile';
import { ErrorState } from '../../../components/ErrorState';
import { FilterBox } from '../../../components/filter-box/FilterBox';
import { type FilterGroup, type FilterOption } from '../../../components/filter-box/suggest';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { formatDayMonthIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useScreenPath } from '../../../portals/PortalContext';
import { businessTypeWords } from '../../call-agent/_registration/businessTypes';
import { useDebounced } from '../../ceo/_kit/kit';
import { api, DateChips, DownloadMenu, Line, Pager, price, rangeParams, salary, Steps, Tile, TradeName, useOpenRow, usePage, useRange, useViewer } from './common';
import type { BizFacets, BizRow, BizRows, BizSummary, NowLine, Plan, VacancyMini } from './types';

const PAGE_SIZE = 60;
const PATH = '/lists/businesses';

const TAB = { needs: { tone: 'r', text: 'Needs us now' }, waiting: { tone: 'a', text: 'Waiting on a step' }, on_track: { tone: 'g', text: 'On track' } } as const;
const STEP_NAME: Record<string, string> = { agreement: 'Agreement', first_fee: 'First fee', vacancy: 'Vacancy', interview: 'Interview', selected: 'Selected', joined: 'Joined' };
const BUTTON: Record<string, string> = { resend_agreement: 'Resend agreement', add_vacancy: 'Add vacancy', confirm_vacancy: 'Confirm vacancy', send_499: 'Send payment link', resend_499: 'Resend payment link', find_people: 'Find people' };
const VACANCY_STATE: Record<string, string> = { ready: 'Ready', agreement_not_signed: 'agreement not signed', owner_not_confirmed: 'owner not confirmed', waiting_check: 'waiting for our check', on_hold: 'on hold' };
const STUCK: Record<string, string> = { suspended: 'suspended', paused: 'paused', agreement_not_signed: 'agreement not signed', draft: 'saved as draft, not finished', owner_not_confirmed: 'owner not confirmed', waiting_check: 'waiting for our check' };
const BLOCKER: Record<string, string> = { on_hold: 'On hold', no_vacancy: 'No vacancy saved', agreement_not_signed: 'Agreement not signed', vacancy_not_confirmed: 'Owner has not confirmed the vacancy', no_job_seekers: 'No job seekers of this work yet', nothing: 'Nothing — ready' };

/** The server sends codes; these are the words. `fee` is "₹499" for the CEO and "first fee" for everyone else. */
export function nowWords(n: NowLine, fee: string): string {
  const trade = n.trade ?? 'the vacancy';
  const words: Record<string, string> = {
    on_hold: 'On hold',
    paid_no_vacancy: `Paid the ${fee} but no vacancy saved`,
    paid_not_signed: `Paid the ${fee} but the agreement is not signed`,
    agreement_not_signed: 'Agreement not signed',
    vacancy_not_confirmed: `Owner has not confirmed the vacancy (${trade})`,
    no_vacancy: 'No vacancy yet',
    link499_not_paid: `${fee} link sent · not paid`,
    link499_not_sent: `Signed and ready · ${fee} link never sent`,
    find_people: `Find ${trade} job seekers`,
    ask_to_pay: `${n.count} of ours for ${trade} · ask them to pay, then book`,
    book_interviews: `Ready · book interviews for ${trade} (${n.count} paid)`,
    interviews_running: `${n.count} interview(s) booked`,
    all_filled: 'All places filled',
  };
  return words[n.code] ?? n.code;
}

const day = (iso: string | null) => (iso ? formatDayMonthIST(iso) : '');
const istDay = (d: string) => formatDayMonthIST(`${d}T00:00:00+05:30`);

function firstPayment(state: string, at: string | null, fee: string, percentWords: string): { tone: string; text: string } {
  if (state === 'paid') return { tone: 'g', text: `${fee} paid ${day(at)}`.trim() };
  if (state === 'link_sent') return { tone: 'a', text: `${fee} link sent ${day(at)}, not paid`.replace(' ,', ',') };
  if (state === 'at_selection') return { tone: 'bl', text: `${percentWords} at selection · nothing now` };
  return { tone: 'r', text: 'Not paid · no link sent' };
}

/** Businesses (owner, 28 Dec 2026, design Businesses): the CEO console and the call agent's own businesses. */
export function BusinessesList() {
  const { ceo, canDownload, agent } = useViewer();
  const to = useScreenPath();
  const open = useOpenRow();
  const [range, setRange] = useRange();
  const [filters, setFilters] = useState<Record<string, string[]>>({});
  const [areas, setAreas] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('needs');
  const [tab, setTab] = useState('');
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const q = useDebounced(search.trim());
  const get = (k: string) => filters[k] ?? [];
  const set = (k: string) => (v: string[]) => setFilters((f) => ({ ...f, [k]: v }));
  const toggle = (k: string, v: string) => set(k)(get(k).includes(v) ? [] : [v]);

  const fee = price(ceo, 499, 'first fee');
  const percent = '15%';
  const dates = rangeParams(range);
  const query: Record<string, string | undefined> = {
    ...dates,
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v.length).map(([k, v]) => [k, v.join(',')])),
    areas: areasParam(areas) || undefined,
    q: q || undefined,
    sort,
    tab: tab || undefined,
  };
  const [page, setPage] = usePage(query);
  const rows = useQuery({ queryKey: ['lists', 'businesses', query, page], queryFn: () => api.get<BizRows>(PATH, { query: { ...query, page, pageSize: PAGE_SIZE } }), placeholderData: keepPreviousData });
  const summary = useQuery({ queryKey: ['lists', 'businesses', 'summary', dates], queryFn: () => api.get<BizSummary>(`${PATH}/summary`, { query: dates }) });
  const facets = useQuery({ queryKey: ['lists', 'businesses', 'facets', dates], queryFn: () => api.get<BizFacets>(`${PATH}/facets`, { query: dates }) });

  const s = summary.data;
  const list = (k: string) => facets.data?.facets[k] ?? [];
  const count = (k: string, v: string) => list(k).find((o) => o.value === v)?.count;
  const fixed = (k: string, pairs: [string, string][]): FilterOption[] => pairs.map(([value, label]) => ({ value, label, count: count(k, value) }));
  const fromFacet = (k: string, name: (v: string) => string = (v) => v.replace(/_/g, ' ')): FilterOption[] => list(k).map((o) => ({ value: o.value, label: o.label ?? name(o.value), count: o.count }));

  const path = (b: { id: string; code: string }) => (agent ? to('PP-Business', { id: b.code }) : to('C-Business', { id: b.id }));
  const planWords = (p: Plan) => (p === 'starter' ? `${fee} first person` : p === 'guarantee' ? `${percent}, ${fee} now` : `${percent} at selection`);
  const wanted = (v: VacancyMini) => `${v.trade} × ${v.headcount}`;
  const data = rows.data;
  const clear = () => {
    setFilters({});
    setAreas([]);
    setSearch('');
    setSort('needs');
    setTab('');
  };
  const groups: FilterGroup[] = [
    { key: 'work', label: 'Work', words: 'trade trades kind of work job', options: fromFacet('work', (v) => v), value: get('work'), onChange: set('work') },
    { key: 'areas', label: 'Area', words: 'place location', options: list('areas').map((a) => ({ value: a.value, label: a.label ?? a.value, count: a.count })), value: areas, onChange: setAreas },
    { key: 'agreement', label: 'Agreement', words: 'signed', options: fixed('agreement', [['signed', 'Signed'], ['link_sent', 'Link sent, not signed'], ['not_sent', 'Not sent']]), value: get('agreement'), onChange: set('agreement') },
    { key: 'first499', label: ceo ? '₹499' : 'First fee', words: 'money fee payment refund', options: fixed('first499', [['paid', 'Paid'], ['link_sent', 'Link sent, not paid'], ['not_asked', 'Not asked yet (no link)'], ['at_selection', `Pays ${percent} at selection`], ['refund_7d', 'Refund date within 7 days']]), value: get('first499'), onChange: set('first499') },
    { key: 'send', label: 'Can we send people', words: 'stuck ready', options: fixed('send', [['ready', 'Ready'], ['stuck_agreement', 'Stuck: agreement not signed'], ['stuck_owner', 'Stuck: owner not confirmed'], ['stuck_check', 'Stuck: waiting for our check'], ['on_hold', 'On hold'], ['no_vacancy', 'No vacancy yet']]), value: get('send'), onChange: set('send') },
    { key: 'contact', label: 'Contact', options: fixed('contact', [['waiting', 'Waiting for our reply'], ['never_called', 'Never called'], ['quiet_3d', 'No contact for 3+ days']]), value: get('contact'), onChange: set('contact') },
    { key: 'openFor', label: 'Open for', options: fixed('openFor', [['d0_2', '0 – 2 days'], ['d3_4', '3 – 4 days'], ['d5_6', '5 – 6 days'], ['d7_13', '7 – 13 days'], ['d14', '14 days or more']]), value: get('openFor'), onChange: set('openFor') },
    { key: 'interviews', label: 'Interviews', options: fixed('interviews', [['none', 'No interview yet'], ['booked', 'Booked'], ['selected', 'Selected'], ['joined', 'Joined'], ['replacement', 'Worker left (replacement)']]), value: get('interviews'), onChange: set('interviews') },
    { key: 'region', label: 'Region', options: fixed('region', [['bengaluru', 'Bengaluru'], ['outside', 'Outside Bengaluru']]), value: get('region'), onChange: set('region') },
    ...(agent ? [] : [
      { key: 'handledBy', label: 'Account agent', options: fromFacet('handledBy', (v) => (v === 'none' ? 'No account agent' : v)), value: get('handledBy'), onChange: set('handledBy') },
      { key: 'addedBy', label: 'Added by', options: fromFacet('addedBy', (v) => (v === 'none' ? 'Nobody' : v)), value: get('addedBy'), onChange: set('addedBy') },
    ]),
    { key: 'type', label: 'Type', words: 'shop business', options: fromFacet('type', businessTypeWords), value: get('type'), onChange: set('type') },
    { key: 'size', label: 'Size', words: 'staff', options: fromFacet('size'), value: get('size'), onChange: set('size') },
    { key: 'papers', label: 'Papers', words: 'licence', options: fixed('papers', [['gst', 'Has GST'], ['fssai', 'Has FSSAI']]), value: get('papers'), onChange: set('papers') },
    { key: 'visit', label: 'Field visit', words: 'field team', options: fixed('visit', [['done', 'Done'], ['not_done', 'Not done']]), value: get('visit'), onChange: set('visit') },
    { key: 'heard', label: 'Heard from', options: fromFacet('heard'), value: get('heard'), onChange: set('heard') },
  ];
  const listRef = useRef<HTMLDivElement>(null);
  type Work = BizSummary['work'][number];
  const spellings = (w: Work) => w.names ?? [w.trade];
  const onlyWork = (w: Work) => get('work').length === spellings(w).length && spellings(w).every((n) => get('work').includes(n));
  /** The work table counts every business in the dates, so a tap drops the other filters: the cards then match the line tapped. */
  const showWork = (w: Work) => {
    const off = onlyWork(w);
    setFilters(off ? {} : { work: spellings(w) });
    setAreas([]);
    setSearch('');
    setTab('');
    if (!off) listRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  };
  const extras = (b: BizRow) => <DeleteProfileMenu kind="business" id={b.id} code={b.code} name={agent ? b.code : b.name} />;
  const typeName = (b: BizRow) => (b.type ? businessTypeWords(b.type) : (b.typeOther ?? 'Business'));
  const sum = s ? ['unsigned_no_vacancy', 'unsigned_has_vacancy', 'signed_link_not_sent', 'signed_link_not_paid', 'signed_pays_at_selection', 'paid'].map((k) => s.steps.stuck[k] ?? 0) : [];

  return (
    <div className="lb-page ll1">
      <TopBar
        title={agent ? 'My businesses' : 'Businesses'}
        subtitle="Every business that wants staff · tap a business to open everything about it"
        actions={
          <div className="row-btns">
            <button type="button" className="b" aria-pressed={get('send').includes('on_hold')} onClick={() => toggle('send', 'on_hold')}>
              Suspended · {s?.chips.suspended ?? 0}
            </button>
            <button type="button" className="b" aria-pressed={get('first499').includes('refund_7d')} onClick={() => toggle('first499', 'refund_7d')}>
              {fee} going back soon · {s?.chips.refundSoon ?? 0}
            </button>
            <Link className="b pr" to={to('CA13-BusinessLead')}>
              + Register business
            </Link>
          </div>
        }
      />
      <DateChips value={range} onChange={setRange} note="One choice for the whole page · counts, work table, cards and downloads follow it (by the day they registered)" />

      {summary.isError && !s && <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />}
      {summary.isPending && <SkeletonCard height={260} />}
      {s && (
        <>
          <div className="tiles two">
            <Tile testId="tile-steps" title="Businesses · step by step" big={s.steps.total} sub="registered with us" check={`${sum.join(' + ')} = ${s.steps.total}`}>
              <div className="s">How far they got (each step counts businesses)</div>
              <Line label="Added at least one vacancy" value={`${s.steps.reached.vacancyAdded} of ${s.steps.total}`} />
              <Line label="Signed the agreement" value={`${s.steps.reached.signed} of ${s.steps.total}`} />
              <Line tone="grn" label={`Paid the ${fee}`} value={`${s.steps.reached.paid499} of ${s.steps.total}`} />
              <Line label={`Chose “${percent} at selection” (nothing to pay now)`} value={s.steps.reached.atSelection} />
              <Line tone="grn" label="Ready: signed + vacancy confirmed, we can send people" value={s.steps.reached.ready} />
              <Line label="Interview booked · selected · joined" value={`${s.steps.reached.interviewBooked} · ${s.steps.reached.selected} · ${s.steps.reached.joined}`} />
              <div className="s">Where each business is stuck now (each business counted once)</div>
              <Line part="total" tone="red" label="Not signed, no vacancy yet" value={sum[0]} />
              <Line part="total" tone="red" label="Not signed, has a vacancy" value={sum[1]} />
              <Line part="total" label={`Signed, ${fee} link not sent yet`} value={sum[2]} />
              <Line part="total" label={`Signed, ${fee} link sent, not paid`} value={sum[3]} />
              <Line part="total" label="Signed, pays at selection" value={sum[4]} />
              <Line part="total" tone="grn" label={`Paid ${fee}`} value={sum[5]} />
            </Tile>
            <Tile
              testId="tile-money"
              title="Money from businesses"
              big={ceo && s.money.receivedPaise !== undefined ? formatINR(s.money.receivedPaise) : s.money.firstHire499.paid + s.money.firstHirePercent.paid}
              sub={ceo ? 'received so far' : 'businesses that paid for their first hire'}
              check={`${s.money.firstHire499.paid} + ${s.money.firstHire499.linkSentNotPaid} + ${s.money.firstHire499.notAsked} = ${s.money.firstHire499.total} · ${s.money.firstHire499.total} + ${s.money.firstHirePercent.total} = ${s.money.firstHire499.total + s.money.firstHirePercent.total} businesses`}
            >
              <div className="s">
                First hire · {fee} · {s.money.firstHire499.total} businesses
              </div>
              <Line tone="grn" label="Paid" value={s.money.firstHire499.paid} />
              <Line label="Link sent, not paid" value={s.money.firstHire499.linkSentNotPaid} />
              <Line tone="red" label="Not asked yet (no link sent)" value={s.money.firstHire499.notAsked} />
              <div className="s">
                First hire · {percent} · {s.money.firstHirePercent.total} businesses
              </div>
              <Line label="Paid" value={s.money.firstHirePercent.paid} />
              <Line label="Link sent, not paid" value={s.money.firstHirePercent.linkSentNotPaid} />
              <Line label="Not asked yet" value={s.money.firstHirePercent.notAsked} />
              <Line label="Nothing to pay until selection" value={s.money.firstHirePercent.nothingUntilSelection} />
              <div className="s">Every next hire · {percent}</div>
              <Line label="People needed" value={s.money.nextHires.peopleNeeded} />
              <Line label="Selected so far" value={s.money.nextHires.selected} />
              <Line label="Due · paid" value={`${s.money.nextHires.due} · ${s.money.nextHires.paid}`} />
              {ceo && s.money.duePaise !== undefined && <Line label="Money due" value={formatINR(s.money.duePaise)} />}
              <Line label="Refunds asked · paid back" value={`${s.money.refunds.asked} · ${s.money.refunds.paidBack}${ceo && s.money.refundedPaise !== undefined ? ` (${formatINR(s.money.refundedPaise)})` : ''}`} />
            </Tile>
          </div>

          <section className="c" aria-label="Who pays what">
            <div className="hd">
              <h2 className="t">Who pays what · business by business</h2>
              <span className="s">
                {s.whoPays.totals.businesses} businesses with a vacancy · {s.whoPays.totals.people} people
              </span>
            </div>
            <div className="sc tall">
              <table className="lt">
                <thead>
                  <tr>
                    {['Business', 'Agreement', 'Way to pay', 'Vacancies', 'People', 'First person', `${fee} status`, `At ${percent}`].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.whoPays.rows.map((b) => {
                    const paid = firstPayment(b.first499.state, b.first499.at, fee, percent);
                    return (
                      <tr key={b.id} className="click" {...open(path(b))}>
                        <td>
                          <Link to={path(b)}>
                            <b>{b.name}</b>
                          </Link>
                          <div className="s">
                            {b.code} · {b.area}
                          </div>
                        </td>
                        <td>
                          <span className={`p ${b.signed ? 'g' : 'r'}`}>{b.signed ? 'Signed' : 'Not signed'}</span>
                        </td>
                        <td>{planWords(b.plan)}</td>
                        <td>
                          {b.vacancies.length === 0 && 'no vacancy yet'}
                          {b.vacancies.map((v) => (
                            <div key={v.id}>
                              {wanted(v)} <span className="s">{salary(ceo, v.salaryMinPaise, v.salaryMaxPaise, v.salaryPeriod)}</span>
                            </div>
                          ))}
                        </td>
                        <td>{b.people}</td>
                        <td>{b.plan === 'starter' ? fee : percent}</td>
                        <td>
                          <span className={`p ${paid.tone}`}>{paid.text}</span>
                        </td>
                        <td>{b.laterPeople}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="c" aria-label="Vacancies">
            <div className="hd">
              <h2 className="t">Vacancies · one row each</h2>
              <span className="s">
                {s.vacancies.total} open vacancies · {s.vacancies.people} people · oldest first
              </span>
            </div>
            <div className="sc tall">
              <table className="lt">
                <thead>
                  <tr>
                    {['Vacancy', 'Business', 'People', 'Salary a month', 'Open for', 'Can we send people?', 'Paid for?', 'Our job seekers of this work'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.vacancyRows.map((v) => (
                    <tr key={v.id} className="click" {...open(path(v.business))}>
                      <td>
                        <b>{v.trade}</b>
                        <div className="s">{v.code}</div>
                      </td>
                      <td>
                        <Link to={path(v.business)}>{v.business.name}</Link>
                        <div className="s">{v.business.area}</div>
                      </td>
                      <td>{v.headcount}</td>
                      <td>{salary(ceo, v.salaryMinPaise, v.salaryMaxPaise, v.salaryPeriod)}</td>
                      <td>{v.openDays} days</td>
                      <td>
                        <span className={`p wrap ${v.state === 'ready' ? 'g' : 'r'}`}>{v.state === 'ready' ? 'Ready' : `Stuck: ${v.stuck.map((x) => STUCK[x] ?? x).join(' + ') || VACANCY_STATE[v.state]}`}</span>
                      </td>
                      <td>
                        {v.paidFor.state === 'covered_by_first_fee'
                          ? `1 of ${v.paidFor.openings} covered by ${fee}`
                          : v.paidFor.state === 'link_sent_not_paid'
                            ? `${fee} link sent, not paid`
                            : v.paidFor.state === 'paid_all' || v.paidFor.state === 'paid_some'
                              ? `${v.paidFor.covered} of ${v.paidFor.openings} paid`
                              : v.paidFor.state === 'paid_on_another_vacancy'
                                ? 'Paid on another vacancy'
                                : v.paidFor.state === 'at_selection'
                                  ? 'At selection'
                                  : 'Not paid'}
                      </td>
                      <td>
                        <b>{v.jobSeekers.total}</b> · {v.jobSeekers.paid} paid
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="c" aria-label="15-day promise">
            <div className="hd">
              <h2 className="t">{fee} 15-day promise · every business that paid</h2>
              <span className="s">
                {ceo && s.promise.paidPaise !== undefined ? `${formatINR(s.promise.paidPaise)} · ` : ''}goes back in full if nobody is selected in 15 days, unless the business says “not selected” to 2 people
              </span>
            </div>
            <div className="sc">
              <table className="lt">
                <thead>
                  <tr>
                    {['Business', 'Paid on', 'Money', `${fee} covers`, 'Goes back on', 'What is blocking', 'Our job seekers', '“Not selected” so far', 'Next step'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.promise.rows.map((r) => (
                    <tr key={r.id} className="click" {...open(path(r))}>
                      <td>
                        <Link to={path(r)}>
                          <b>{r.name}</b>
                        </Link>
                        <div className="s">{r.code}</div>
                      </td>
                      <td>{day(r.paidAt)}</td>
                      <td className="s">{r.recordedByHand ? 'entered by hand' : 'paid in the app'}</td>
                      <td>
                        {r.covers === 'first_person' ? 'first person only' : `part of the ${percent}`} · {r.vacancies} vacancies, {r.people} people
                      </td>
                      <td>
                        {r.state === 'running' ? (
                          <>
                            <b>{istDay(r.deadline)}</b>
                            <div className="s">{r.daysLeft} days left</div>
                          </>
                        ) : (
                          r.state.replace(/_/g, ' ')
                        )}
                      </td>
                      <td>
                        <span className={`p wrap ${r.blocker === 'nothing' ? 'g' : 'r'}`}>{BLOCKER[r.blocker] ?? r.blocker}</span>
                      </td>
                      <td>{r.jobSeekers ? `${r.jobSeekers.trade}: ${r.jobSeekers.total} · ${r.jobSeekers.paid} paid` : '—'}</td>
                      <td>
                        {r.turnDowns} of {r.turnDownLimit}
                      </td>
                      <td>
                        <b>{nowWords({ code: r.nextStep, trade: r.jobSeekers?.trade ?? null, count: r.jobSeekers?.total ?? 0 }, fee)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="c" aria-label="Kinds of work">
            <div className="hd">
              <h2 className="t">Kinds of work businesses want · and our job seekers for them</h2>
              <span className="s">{s.work.length} kinds of work · most people needed first · tap one to see only those businesses</span>
            </div>
            <div className="sc trades">
              <table className="lt">
                <thead>
                  <tr>
                    {['Work', 'Vacancies', 'People wanted', 'Our job seekers', 'Paid', 'What it means'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.work.map((w) => (
                    <tr key={w.trade} className="click" onClick={() => showWork(w)}>
                      <td>
                        <TradeName name={w.trade} on={onlyWork(w)} onPick={() => showWork(w)} />
                      </td>
                      <td>{w.vacancies}</td>
                      <td>{w.people}</td>
                      <td>{w.jobSeekers}</td>
                      <td>{w.paid}</td>
                      <td>
                        <span className={`p wrap ${w.hint === 'find_job_seekers' ? 'r' : w.hint === 'ask_to_pay' ? 'a' : 'g'}`}>
                          {w.hint === 'find_job_seekers' ? `Nobody of this work yet → find ${w.trade.toLowerCase()} job seekers` : w.hint === 'ask_to_pay' ? `${w.jobSeekers} of ours, none paid → ask them to pay, then book` : `${w.paid} paid → book interviews now`}
                        </span>
                      </td>
                    </tr>
                  ))}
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
          searchLabel="Search business, owner, phone or BZ- code"
          placeholder="Business, owner, phone, work, area…"
          sort={{ value: sort, onChange: setSort, options: [['needs', 'Needs us first'], ['paid_oldest', 'Paid first, then oldest'], ['refund_soonest', `${fee} refund date soonest`], ['people', 'Most people needed'], ['newest', 'Newest'], ['name', 'Name A–Z']] }}
          onClear={clear}
        />
      </div>

      <div className="hd">
        <div className="row-btns">
          {(['needs', 'waiting', 'on_track'] as const).map((t) => (
            <button key={t} type="button" className={`p ${TAB[t].tone}`} aria-pressed={tab === t} onClick={() => setTab(tab === t ? '' : t)}>
              {TAB[t].text} · {data?.tabs[t] ?? 0}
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
              name="businesses"
              all={dates}
              filtered={query}
              pdf={() => ({
                title: `Businesses · ${dates.from ? `${dates.from} to ${dates.to}` : 'all time'}${q ? ' · search' : ''}`,
                headers: ['Code', 'Business', 'Phone', 'Area', 'What is happening now'],
                rows: (data?.rows ?? []).map((b) => [b.code, b.name, b.phone, b.area ?? '', nowWords(b.now, fee)]),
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
              {data.rows.map((b) => {
                const paid = firstPayment(b.first499.state, b.first499.at, fee, percent);
                return (
                  <li key={b.id} className="pcard" data-testid={`row-${b.code}`} {...open(path(b))}>
                    <div className="top">
                      <span className="av" aria-hidden="true">
                        {b.name.charAt(0).toUpperCase()}
                      </span>
                      <div className="who">
                        <Link to={path(b)}>
                          <b>{b.name}</b>
                        </Link>
                        <div className="s">
                          {b.code} · {b.phone}
                        </div>
                      </div>
                      <div className="st">
                        <span className={`p ${b.signed ? 'g' : 'r'}`}>{b.suspended ? 'Suspended' : b.signed ? 'Signed' : 'Not signed'}</span>
                        <span className={`p ${TAB[b.tab].tone}`}>{TAB[b.tab].text}</span>
                      </div>
                    </div>
                    <div>
                      <b>{typeName(b)}</b> · {b.area}
                    </div>
                    <div className="s">
                      Registered <b>{day(b.registeredAt)}</b>
                    </div>
                    <Steps marks={b.steps.map((x) => ({ label: x.key === 'first_fee' ? fee : (STEP_NAME[x.key] ?? x.key), state: x.state }))} />
                    <div className={`now ${TAB[b.tab].tone}`}>{nowWords(b.now, fee)}</div>
                    <div className="row-btns">
                      <span className={`p ${paid.tone}`}>{paid.text}</span>
                      {b.refund?.state === 'running' && (
                        <span className="p a">
                          {b.refund.daysLeft} days left · back {istDay(b.refund.deadline)}
                        </span>
                      )}
                    </div>
                    <div className="lc">
                      {b.vacancies.length === 0 && 'No vacancy saved yet'}
                      {b.vacancies.map((v) => (
                        <div key={v.id}>
                          <b>{v.trade}</b> · needs {v.headcount} · {salary(ceo, v.salaryMinPaise, v.salaryMaxPaise, v.salaryPeriod)}
                          {v.jobSeekers && ` · ${v.jobSeekers.total} of ours, ${v.jobSeekers.paid} paid`}
                        </div>
                      ))}
                    </div>
                    <div className="ft">
                      <span className="s">{b.accountAgent?.name ?? b.addedBy?.name ?? 'Nobody yet'}</span>
                      <span className="row-btns">
                        {extras(b)}
                        {b.button && (
                          <Link className="b" to={path(b)}>
                            {BUTTON[b.button] ?? b.button}
                          </Link>
                        )}
                        <Link className="b pr" to={path(b)}>
                          Open →
                        </Link>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <table className="lt">
              <thead>
                <tr>
                  {['Business', 'Area · type', 'Registered', 'Steps', 'What is happening now', 'Vacancies', fee, 'Refund date', ''].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((b) => (
                  <tr key={b.id} className="click" data-testid={`row-${b.code}`} {...open(path(b))}>
                    <td>
                      <b>{b.name}</b>
                      <div className="s">
                        {b.code} · {b.phone}
                      </div>
                      <span className={`p ${b.signed ? 'g' : 'r'}`}>{b.signed ? 'Signed' : 'Not signed'}</span>
                    </td>
                    <td>
                      {b.area}
                      <div className="s">{typeName(b)}</div>
                    </td>
                    <td>{day(b.registeredAt)}</td>
                    <td className="stc">
                      <Steps marks={b.steps.map((x) => ({ label: x.key === 'first_fee' ? fee : (STEP_NAME[x.key] ?? x.key), state: x.state }))} />
                    </td>
                    <td>{nowWords(b.now, fee)}</td>
                    <td className="s">
                      {b.vacancies.length === 0 ? 'none' : b.vacancies.map((v) => <div key={v.id}>{wanted(v)}</div>)}
                    </td>
                    <td>{firstPayment(b.first499.state, b.first499.at, fee, percent).text}</td>
                    <td>{b.refund?.state === 'running' ? `${b.refund.daysLeft} days left · back ${istDay(b.refund.deadline)}` : '—'}</td>
                    <td>
                      <span className="row-btns">
                        {extras(b)}
                        <Link className="b pr" to={path(b)}>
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
      {data && <Pager page={page} pageSize={PAGE_SIZE} total={data.matched} onPage={setPage} />}
    </div>
  );
}
