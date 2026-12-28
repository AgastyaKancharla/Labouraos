import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDayMonthIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useBusinessDesk, useByBusiness, useWorkPeople } from './api';
import { byFit, businessBadges, gapWarnings, jobName, personBadges, vacancyPay } from './fit';
import { FitLines, PersonDetails, Trades, useWorkWords } from './details';
import { businessTypeWords } from '../../call-agent/_registration/businessTypes';
import { NoAnswerNote } from '../../../phone/NoAnswerNote';
import { ManualLinkButton } from '../manual-link/ManualLink';
import { matchesText, type Filters } from './filters';
import { FindBox } from './FindBox';
import { writePlace } from './match-call';
import { Badges, Chat, Hints, MatchCallButton, ProfileLink, SeekerActions, SendBusiness, SendFee, useDeskRole, useRecordLinks } from './parts';
import { VACANCY_COUNT_KEYS, type BusinessDesk, type BusinessRow, type BusinessVacancy, type DeskPerson, type PersonFit, type WaitingPerson, type WorkPeople } from './types';
import { SearchSelect } from '../../../components/fields/SearchSelect';

const COUNT_LABEL: Record<(typeof VACANCY_COUNT_KEYS)[number], string> = { saidYes: 'Said yes', ownerYes: 'Owner yes', booked: 'Booked', went: 'Went', result: 'Result', paid: 'Paid', joined: 'Joined' };

export function filterBusinesses(rows: BusinessRow[], f: Filters, refundIds: ReadonlySet<string>) {
  return rows.filter((b) =>
    matchesText(f.search, b.name, b.code) &&
    (f.areas.length === 0 || f.areas.some((a) => a.toLowerCase() === (b.area ?? '').toLowerCase())) &&
    (!f.business || b.id === f.business) &&
    (!f.closeToRefund || refundIds.has(b.id)) &&
    (!f.signed || (f.signed === 'yes') === b.signed) &&
    (!f.paid499 || (f.paid499 === 'yes') === b.paid499));
}

/** Tab 2: owners are called by BUSINESS, so one owner call covers every vacancy. */
export function ByBusiness({ filters, refundBusinessIds, businessId, onBusiness, onWork, tradeKey, trade }: {
  filters: Filters;
  refundBusinessIds: ReadonlySet<string>;
  businessId: string | null;
  onBusiness: (id: string) => void;
  onWork: (tradeKey: string) => void;
  /** The kind of work picked at the top; null = all. */
  tradeKey: string | null;
  trade: string | null;
}) {
  const list = useByBusiness();
  const { showPay } = useDeskRole();
  const [find, setFind] = useState('');
  const needing = (list.data?.rows ?? []).filter((r) => !tradeKey || r.vacancies.some((v) => v.tradeKey === tradeKey));
  const rows = filterBusinesses(needing, filters, refundBusinessIds);
  const selected = businessId && rows.some((r) => r.id === businessId) ? businessId : rows[0]?.id ?? null;
  const desk = useBusinessDesk(selected);
  if (list.error) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data) return <SkeletonCard height={400} />;
  if (tradeKey && needing.length === 0) return <p className="sub">No business needs {trade ?? 'this work'} right now.</p>;
  if (rows.length === 0) return <p className="sub">{trade ? `No business needing ${trade} matches these filters.` : 'No business with open work matches.'}</p>;
  return (
    <div className="md-split">
      <div className="md-box md-list" role="list" aria-label="Businesses with open work">
        <FindBox label="Find a business" placeholder="Business, BZ code or area" value={find} onChange={setFind} />
        {rows.filter((b) => matchesText(find, b.name, b.code, b.area)).map((b) => (
          <div role="listitem" key={b.id}>
            <button type="button" className={`md-wrow${selected === b.id ? ' on' : ''}`} aria-pressed={selected === b.id} onClick={() => { writePlace({ businessId: b.id }); onBusiness(b.id); }}>
              <span><b>{b.name}</b> · needs {b.peopleNeeded}</span>
              <span className="sub">{b.vacancies.map((v) => `${v.trade} ×${v.openings}`).join(' · ')} · {b.code}</span>
              <Badges list={businessBadges({ ...b, confirmed: b.notConfirmed === 0 }, showPay)} />
              <span className="sub">{b.waitingForOwner} waiting for the owner</span>
            </button>
          </div>
        ))}
      </div>
      <div className="md-box">
        {desk.error && <ErrorState error={desk.error} onRetry={() => void desk.refetch()} />}
        {!desk.data && !desk.error && <SkeletonCard height={400} />}
        {desk.data && <OwnerPanel key={desk.data.business.id} desk={desk.data} onWork={onWork} tradeKey={tradeKey} />}
      </div>
    </div>
  );
}

function OwnerPanel({ desk, onWork, tradeKey }: { desk: BusinessDesk; onWork: (tradeKey: string) => void; tradeKey: string | null }) {
  const { showPay } = useDeskRole();
  const links = useRecordLinks();
  const [find, setFind] = useState('');
  const b = desk.business;
  const badges = businessBadges({ ...b, confirmed: desk.vacancies.every((v) => v.confirmed) }, showPay);
  // The picked work's vacancy comes first; the rest keep their order.
  const vacancies = [...desk.vacancies].sort((x, y) => Number(y.tradeKey === tradeKey) - Number(x.tradeKey === tradeKey));
  return (
    <>
      <section className="md-card md-bizhead" aria-label="Business details">
        <div className="md-head">
          <h3 className="md-h3">{b.name}</h3>
          <FindBox label="Find a person" placeholder="Find a person — name or JS code" value={find} onChange={setFind} />
          <span className="sub">{b.code}</span>
        </div>
        <div className="md-facts sub">
          <span>📍 {b.address || b.area || 'address not set'}{b.address && b.area && !b.address.includes(b.area) ? ` · ${b.area}` : ''}</span>
          <span>👤 {b.ownerName ? `Owner ${b.ownerName}` : 'Owner name not set'}{b.businessType ? ` · ${businessTypeWords(b.businessType, b.businessTypeOther)}` : ''}</span>
        </div>
        <Badges list={badges} />
        <VacancyTable vacancies={vacancies} business={b.name} />
      </section>
      <Hints list={badges} />
      <div className="md-actions md-ownerbar">
        <MatchCallButton subjectType="business" subjectId={b.id} relatedId={b.id} label="Call owner" place={{ tab: 'owners', businessId: b.id }} />
        <Chat kind="business" id={b.id} />
        <SendBusiness businessId={b.id} signed={b.signed} paid499={b.paid499} planKey={b.planKey} />
        <ProfileLink to={links.business(b.code)} label="Open business →" />
      </div>
      {vacancies.map((v) => (
        <VacancySection key={v.id} v={v} business={b.name} find={matchesText(find, b.name, v.code) ? '' : find} businessId={b.id} signed={b.signed} onWork={onWork} />
      ))}
    </>
  );
}

/** Every open vacancy of the business in one look. */
function VacancyTable({ vacancies, business }: { vacancies: BusinessVacancy[]; business: string }) {
  const { showPay } = useDeskRole();
  const words = useWorkWords();
  return (
    <table className="md-vtable" aria-label="Open vacancies">
      <thead>
        <tr><th>Work</th>{showPay && <th>Pay</th>}<th>Hours</th><th>Weekly off</th><th>Food / stay</th><th>Said yes / owner yes / booked</th></tr>
      </thead>
      <tbody>
        {vacancies.map((v) => {
          const w = words(v);
          return (
            <tr key={v.id}>
              <td><b>{jobName(v)} ×{v.openings}</b><br /><span className="sub">{v.code}</span> <ManualLinkButton vacancy={{ id: v.id, label: `${business} · ${jobName(v)}` }} className="linkbtn" /></td>
              {showPay && <td>{vacancyPay(v) ?? '—'}</td>}
              <td>{w.hours ?? '—'}</td>
              <td>{w.weeklyOff ?? '—'}</td>
              <td>{w.foodStay ?? '—'}</td>
              <td>{v.counts.saidYes} / {v.counts.ownerYes} / {v.counts.booked}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function VacancySection({ v, business, find, businessId, signed, onWork }: { find: string; v: BusinessVacancy; business: string; businessId: string; signed: boolean; onWork: (tradeKey: string) => void }) {
  return (
    <section className="md-card" aria-label={v.roleTitle || v.trade}>
      <div className="ml-vsec">
        <b>{v.roleTitle || v.trade} ×{v.openings} · {v.code}</b>
        <ManualLinkButton vacancy={{ id: v.id, label: `${business} · ${v.roleTitle || v.trade}` }} />
      </div>
      <dl className="md-steps md-vsteps">
        {VACANCY_COUNT_KEYS.map((k) => (
          <div key={k}>
            <dd>{v.counts[k]}</dd>
            <dt>{COUNT_LABEL[k]}</dt>
          </div>
        ))}
      </dl>
      {v.counts.saidYes === 0 && (
        <p className="md-nobody">
          {v.counts.fit === 0 ? 'Nobody of ours has this work → tell the field team' : <>Nobody said yes yet → <button type="button" className="linkbtn" onClick={() => onWork(v.tradeKey)}>{v.counts.toCall} to call in {v.trade}</button></>}
        </p>
      )}
      {v.waitingForOwner.length > 0 && (
        <>
          <h4 className="md-h4">Said yes — ask the owner ({v.waitingForOwner.length})</h4>
          <div className="md-people md-scrollbox" role="group" aria-label="Said yes — ask the owner">
            {v.waitingForOwner.filter((p) => matchesText(find, p.jobSeeker.name, p.jobSeeker.code)).map((p) => (
              <Waiting key={p.matchInterestId} p={p} />
            ))}
          </div>
        </>
      )}
      {v.bothSaidYes.filter((p) => matchesText(find, p.jobSeeker.name, p.jobSeeker.code)).map((p) => (
        <BothYes key={p.matchInterestId} p={p} vacancyId={v.id} signed={signed} />
      ))}
      <FitNotAsked v={v} business={business} find={find} businessId={businessId} />
    </section>
  );
}

/** People who fit this job and have not answered for it yet, best match first. The same rows tab 1 calls from. */
export function notAsked(data: WorkPeople, v: Pick<BusinessVacancy, 'id' | 'waitingForOwner' | 'bothSaidYes'>): Array<{ p: DeskPerson; fit: PersonFit }> {
  const saidYes = new Set([...v.waitingForOwner, ...v.bothSaidYes].map((w) => w.jobSeeker.id));
  return data.people
    .flatMap((p) => {
      const fit = p.fits.find((f) => f.vacancyId === v.id);
      return fit && !saidYes.has(p.id) && !p.answers.some((a) => a.vacancyId === v.id && a.answer) ? [{ p, fit }] : [];
    })
    .sort((a, b) => byFit(a.fit, b.fit) || a.p.name.localeCompare(b.p.name));
}

function FitNotAsked({ v, business, find, businessId }: { find: string; v: BusinessVacancy; business: string; businessId: string }) {
  const people = useWorkPeople(v.counts.fit > 0 ? v.tradeKey : null);
  if (v.counts.fit === 0) return null;
  if (people.error) return <ErrorState error={people.error} onRetry={() => void people.refetch()} />;
  if (!people.data) return <SkeletonCard height={120} />;
  const rows = notAsked(people.data, v);
  if (rows.length === 0) return null;
  return (
    <>
      <h4 className="md-h4">Fit, not asked yet ({rows.length})</h4>
      <div className="md-people md-scrollbox" role="group" aria-label="Fit, not asked yet">
        {rows.filter(({ p }) => matchesText(find, p.name, p.code)).map(({ p, fit }) => (
          <FitCard key={p.id} p={p} vacancyLabel={`${business} · ${v.roleTitle || v.trade}`} vacancyId={fit.vacancyId} tradeKey={v.tradeKey} businessId={businessId} twoPartFee={people.data.twoPartFee} />
        ))}
      </div>
    </>
  );
}

function FitCard({ p, vacancyId, vacancyLabel, tradeKey, businessId, twoPartFee }: { p: DeskPerson; vacancyId: string; vacancyLabel: string; tradeKey: string; businessId: string; twoPartFee?: boolean }) {
  const { showPay } = useDeskRole();
  const now = useNow();
  const links = useRecordLinks();
  const badges = personBadges(p, showPay, now);
  return (
    <article className={`md-card md-fit${p.call.calledToday ? ' md-card--done' : ''}`} aria-label={p.name}>
      <div className="md-head"><b>{p.name}</b><span className="sub">{p.code} · <Link to={links.seeker(p.code)}>Profile →</Link></span></div>
      <div className="md-body">
        <Trades list={p.trades} />
        <PersonDetails p={{ ...p, lastCallAt: p.call.lastAt, lastCallBy: p.call.by }} />
        <Badges list={badges} />
        <FitLines fits={p.fits} travelKm={p.travelKm} first={vacancyId} />
        <Hints list={badges.filter((b) => b.key === 'consent')} />
        <div className="md-actions">
          <ManualLinkButton jobSeeker={{ id: p.id, label: p.name }} vacancy={{ id: vacancyId, label: vacancyLabel }} />
        </div>
      </div>
      <NoAnswerNote subjectId={p.id} />
      <div className="md-actions md-foot">
        <SeekerActions p={p} tradeKey={tradeKey} twoPartFee={twoPartFee} place={{ tab: 'owners', businessId }} />
      </div>
    </article>
  );
}

/** A person who said yes: the same main facts as every card. */
function PersonLine({ p }: { p: WaitingPerson }) {
  const links = useRecordLinks();
  const s = p.jobSeeker;
  return (
    <>
      <span><b>{s.name}</b> <span className="sub">{s.code} · <Link to={links.seeker(s.code)}>Profile →</Link></span></span>
      <Trades list={s.trades} />
      <PersonDetails p={{ ...s, lastCallAt: p.lastCallAt, lastCallBy: p.lastCallBy }}>
        {p.canStartOn && <span>Can start {formatDayMonthIST(p.canStartOn)}</span>}
      </PersonDetails>
      <div className="md-badges">
        <span className={`md-pill md-${s.paid99 ? 'g' : 'a'}`}>{s.paid99 ? 'Paid ₹99' : '₹99 not paid'}</span>
        {p.hits && <span className="md-pill md-r">Hit {p.hits.count} of {p.hits.of}</span>}
      </div>
    </>
  );
}

function Waiting({ p }: { p: WaitingPerson }) {
  return (
    <div className="md-person" data-testid="waiting-owner">
      <PersonLine p={p} />
      <span className="md-pill md-g">Said yes{p.saidYesAt ? ` ${formatDayMonthIST(p.saidYesAt)} ${formatTimeIST(p.saidYesAt)}` : ''}</span>
      <span className="sub">Ask the owner: press Call owner, then answer Yes or No after the call.</span>
    </div>
  );
}

function BothYes({ p, vacancyId, signed }: { p: WaitingPerson; vacancyId: string; signed: boolean }) {
  return (
    <div className="md-person" data-testid="both-yes">
      <PersonLine p={p} />
      <span className="md-pill md-g">Owner said yes{p.ownerSaidYesAt ? ` ${formatDayMonthIST(p.ownerSaidYesAt)} ${formatTimeIST(p.ownerSaidYesAt)}` : ''}</span>
      {p.booked ? <span className="md-pill md-bl">Interview booked</span> : <Book p={p} vacancyId={vacancyId} signed={signed} />}
    </div>
  );
}

/** Inline booking once both said yes: in person or by phone, a date and a time. ₹99 is asked, never required. */
export function Book({ p, vacancyId, signed, onBooked }: {
  p: { matchInterestId: string; gap?: WaitingPerson['gap']; jobSeeker: Pick<WaitingPerson['jobSeeker'], 'id' | 'name' | 'paid99'> };
  vacancyId: string;
  signed: boolean;
  onBooked?: () => void;
}) {
  const { showPay, senior } = useDeskRole();
  const now = useNow();
  const toast = useToast();
  const qc = useQueryClient();
  const [mode, setMode] = useState<'in_person' | 'phone'>('in_person');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [agent, setAgent] = useState('');
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agents = useQuery({ queryKey: ['matches', 'follow-up-agents'], queryFn: () => api.get<Array<{ id: string; name: string }>>('/matches/follow-up-agents'), enabled: senior });
  const unpaid = !p.jobSeeker.paid99;
  const notChecked = /field.?checked/i.test(error ?? '') || sure;
  const book = useMutation({
    mutationFn: () =>
      api.post('/matchmaking/book', {
        vacancyId,
        jobSeekerId: p.jobSeeker.id,
        mode,
        startsAt: new Date(`${date}T${time}:00+05:30`).toISOString(),
        ...(unpaid ? { unpaidBookingReason: reason.trim() } : {}),
        ...(sure ? { acknowledgeNotFieldChecked: true } : {}),
        ...(senior ? { onBehalfOfStaffId: agent } : {}),
      }),
    onSuccess: () => {
      toast.success('Interview booked. Both are told.');
      void qc.invalidateQueries({ queryKey: ['matches'] });
      onBooked?.();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : String(e)),
  });
  if (!signed) return <span className="sub">Book opens after the business signs the agreement.</span>;
  const ready = date && time && (!unpaid || reason.trim().length >= 3) && (!senior || agent);
  return (
    <div className="md-book" role="group" aria-label={`Book interview for ${p.jobSeeker.name}`}>
      <div className="md-actions" role="radiogroup" aria-label="Interview type">
        {(['in_person', 'phone'] as const).map((m) => (
          <label key={m} className={`md-chip${mode === m ? ' on' : ''}`}>
            <input type="radio" name={`mode-${p.matchInterestId}`} checked={mode === m} onChange={() => setMode(m)} />
            {m === 'in_person' ? 'In person at the shop' : 'Phone call'}
          </label>
        ))}
      </div>
      <div className="md-actions">
        <label>Date <input type="date" min={istDateKey(now)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Time <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>
      {senior && (
        <label>Agent who follows up{' '}
          <SearchSelect value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">Pick an agent…</option>
            {(agents.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </SearchSelect>
        </label>
      )}
      {unpaid && (
        <>
          <SendFee jobSeekerId={p.jobSeeker.id} />
          <label>{showPay ? 'Book without ₹99, reason' : 'Book without the fee, reason'} <input maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        </>
      )}
      <p className="sub">{mode === 'in_person' ? 'In person: the job seeker gets the shop, address, map, owner’s name and number; the owner gets name, photo and number.' : 'Phone: no numbers are shared. Laboura joins both.'}</p>
      {notChecked && <label><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> Not field-checked yet. I understand, book anyway</label>}
      {gapWarnings(p.gap, showPay).map((text) => <p key={text} className="md-gap" role="note">⚠ {text}. Both said yes, so you can still book.</p>)}
      {error && <p className="vno" role="alert">{error}</p>}
      <Button disabled={!ready} loading={book.isPending} onClick={() => { setError(null); book.mutate(); }}>Book and send to both</Button>
    </div>
  );
}
