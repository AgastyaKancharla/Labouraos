import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDayMonthIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useBusinessDesk, useByBusiness } from './api';
import { businessBadges, personPay } from './fit';
import { matchesText, type Filters } from './filters';
import { writePlace } from './match-call';
import { Badges, Chat, Hints, MatchCallButton, ProfileLink, SendBusiness, SendFee, useDeskRole, useRecordLinks } from './parts';
import { VACANCY_COUNT_KEYS, type BusinessDesk, type BusinessRow, type BusinessVacancy, type WaitingPerson } from './types';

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
export function ByBusiness({ filters, refundBusinessIds, businessId, onBusiness, onWork }: {
  filters: Filters;
  refundBusinessIds: ReadonlySet<string>;
  businessId: string | null;
  onBusiness: (id: string) => void;
  onWork: (tradeKey: string) => void;
}) {
  const list = useByBusiness();
  const { showPay } = useDeskRole();
  const rows = filterBusinesses(list.data?.rows ?? [], filters, refundBusinessIds);
  const selected = businessId && rows.some((r) => r.id === businessId) ? businessId : rows[0]?.id ?? null;
  const desk = useBusinessDesk(selected);
  if (list.error) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data) return <SkeletonCard height={400} />;
  if (rows.length === 0) return <p className="sub">No business with open work matches.</p>;
  return (
    <div className="md-split">
      <div className="md-box md-list" role="list" aria-label="Businesses with open work">
        {rows.map((b) => (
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
        {desk.data && <OwnerPanel desk={desk.data} onWork={onWork} />}
      </div>
    </div>
  );
}

function OwnerPanel({ desk, onWork }: { desk: BusinessDesk; onWork: (tradeKey: string) => void }) {
  const { showPay } = useDeskRole();
  const links = useRecordLinks();
  const b = desk.business;
  const badges = businessBadges({ ...b, confirmed: desk.vacancies.every((v) => v.confirmed) }, showPay);
  return (
    <>
      <div className="md-head">
        <h3 className="md-h3">{b.name}</h3>
        <span className="sub">{b.code}{b.area ? ` · ${b.area}` : ''}{b.ownerName ? ` · owner ${b.ownerName}` : ''}</span>
      </div>
      <Badges list={badges} />
      <Hints list={badges} />
      <div className="md-actions">
        <MatchCallButton subjectType="business" subjectId={b.id} relatedId={b.id} label="Call owner" place={{ tab: 'owners', businessId: b.id }} />
        <Chat kind="business" id={b.id} />
        <SendBusiness businessId={b.id} signed={b.signed} paid499={b.paid499} planKey={b.planKey} />
        <ProfileLink to={links.business(b.code)} label="Open business →" />
      </div>
      {desk.vacancies.map((v) => (
        <VacancySection key={v.id} v={v} signed={b.signed} onWork={onWork} />
      ))}
    </>
  );
}

function VacancySection({ v, signed, onWork }: { v: BusinessVacancy; signed: boolean; onWork: (tradeKey: string) => void }) {
  return (
    <section className="md-card" aria-label={v.roleTitle || v.trade}>
      <b>{v.roleTitle || v.trade} ×{v.openings} · {v.code}</b>
      <dl className="md-steps">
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
      {v.waitingForOwner.map((p) => (
        <Waiting key={p.matchInterestId} p={p} />
      ))}
      {v.bothSaidYes.map((p) => (
        <BothYes key={p.matchInterestId} p={p} vacancyId={v.id} signed={signed} />
      ))}
    </section>
  );
}

function PersonLine({ p }: { p: WaitingPerson }) {
  const { showPay } = useDeskRole();
  return (
    <span>
      <b>{p.jobSeeker.name}</b> <span className="sub">{p.jobSeeker.code}{p.jobSeeker.area ? ` · 📍 ${p.jobSeeker.area}` : ''}{showPay ? ` · wants ${personPay(p.jobSeeker.minSalaryPaise, p.jobSeeker.maxSalaryPaise)}` : ''}{p.canStartOn ? ` · can start ${formatDayMonthIST(p.canStartOn)}` : ''}</span>
    </span>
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
function Book({ p, vacancyId, signed }: { p: WaitingPerson; vacancyId: string; signed: boolean }) {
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
          <select value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">Pick an agent…</option>
            {(agents.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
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
      {error && <p className="vno" role="alert">{error}</p>}
      <Button disabled={!ready} loading={book.isPending} onClick={() => { setError(null); book.mutate(); }}>Book and send to both</Button>
    </div>
  );
}
