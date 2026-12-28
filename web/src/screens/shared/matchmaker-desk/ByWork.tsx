import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { useAuth } from '../../../auth/AuthProvider';
import { ManualHitButton } from '../../../hits/ManualHitButton';
import { formatDayMonthIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useByWork, useWorkPeople } from './api';
import { FIT_TAG, bestMatchOrder, byFit, businessBadges, distanceLine, payLine, personBadges, personPay, resultLine, topFits, vacancyPay } from './fit';
import { NoAnswerNote } from '../../../phone/NoAnswerNote';
import { ManualLinkButton } from '../manual-link/ManualLink';
import { filterPeople, type Filters } from './filters';
import { readPlace, writePlace } from './match-call';
import { Badges, Hints, ProfileLink, SeekerActions, Toggle, useDeskRole, useRecordLinks } from './parts';
import type { DeskPerson, WorkPeople, WorkVacancyInfo } from './types';

/** Tab 1: job seekers are called by WORK, so each person is called once and hears every job that fits. */
export function ByWork({ filters, refundBusinessIds, refundDays, tradeKey, onTradeKey }: {
  filters: Filters;
  refundBusinessIds: ReadonlySet<string>;
  refundDays: ReadonlyMap<string, number>;
  tradeKey: string | null;
  onTradeKey: (key: string) => void;
}) {
  const work = useByWork();
  const selected = tradeKey && work.data?.rows.some((r) => r.tradeKey === tradeKey) ? tradeKey : work.data?.rows[0]?.tradeKey ?? null;
  const people = useWorkPeople(selected);
  if (work.error) return <ErrorState error={work.error} onRetry={() => void work.refetch()} />;
  if (!work.data) return <SkeletonCard height={400} />;
  if (work.data.rows.length === 0) return <p className="sub">No open vacancies now.</p>;
  return (
    <div className="md-split">
      <div className="md-box md-list" role="list" aria-label="Kinds of work">
        {work.data.rows.map((r) => (
          <div role="listitem" key={r.tradeKey}>
            <button type="button" className={`md-wrow${selected === r.tradeKey ? ' on' : ''}${r.peopleWhoFit === 0 ? ' none' : ''}`} aria-pressed={selected === r.tradeKey} onClick={() => { writePlace({ tradeKey: r.tradeKey, calledId: null }); onTradeKey(r.tradeKey); }}>
              <span><b>{r.trade}</b> · needs {r.peopleNeeded}</span>
              <span className="sub">
                {r.businesses} {r.businesses === 1 ? 'business' : 'businesses'} · {r.peopleWhoFit > 0 ? `${r.peopleWhoFit} fit · ${r.toCall} to call · ${r.saidYes} said yes` : 'nobody of ours → tell field team'}
              </span>
            </button>
          </div>
        ))}
      </div>
      <div className="md-box">
        {people.error && <ErrorState error={people.error} onRetry={() => void people.refetch()} />}
        {!people.data && !people.error && <SkeletonCard height={400} />}
        {people.data && <Work data={people.data} filters={filters} refundBusinessIds={refundBusinessIds} refundDays={refundDays} />}
      </div>
    </div>
  );
}

function Work({ data, filters, refundBusinessIds, refundDays }: { data: WorkPeople; filters: Filters; refundBusinessIds: ReadonlySet<string>; refundDays: ReadonlyMap<string, number> }) {
  const me = useAuth().session?.staff.name ?? '';
  const shown = filterPeople(data.people, data.vacancies, filters, refundBusinessIds, me);
  const ordered = [...shown].sort(
    filters.sort === 'nearest' ? (a, b) => (a.bestKm ?? 9999) - (b.bestKm ?? 9999) : filters.sort === 'newest' ? (a, b) => b.registeredAt.localeCompare(a.registeredAt) : bestMatchOrder,
  );
  // Back from the call page: show the person after the one just called.
  const cards = useRef(new Map<string, HTMLElement>());
  const [called] = useState(() => readPlace().calledId ?? null);
  const at = called ? ordered.findIndex((p) => p.id === called) : -1;
  const nextId = at >= 0 ? (ordered[at + 1] ?? ordered[at])!.id : null;
  useEffect(() => {
    if (nextId) cards.current.get(nextId)?.scrollIntoView?.({ block: 'nearest' });
  }, [nextId]);
  return (
    <>
      <h3 className="md-h3">{data.trade} · {data.people.length} of ours · best match first</h3>
      {ordered.length === 0 && <p className="sub">{data.people.length === 0 ? 'Nobody of ours has this work yet. Tell the field team.' : 'Nobody matches these filters.'}</p>}
      <div className="md-people">
        {ordered.map((p) => (
          <div key={p.id} ref={(el) => { if (el) cards.current.set(p.id, el); else cards.current.delete(p.id); }}>
            <PersonCard p={p} vacancies={data.vacancies} tradeKey={data.tradeKey} twoPartFee={data.twoPartFee} refundDaysLeft={refundDays.get(p.id)} next={p.id === nextId} />
          </div>
        ))}
      </div>
      <h4 className="md-h4">Businesses hiring · {data.vacancies.length}</h4>
      <div className="md-vstrip">
        {data.vacancies.map((v) => (
          <VacancyBox key={v.id} v={v} />
        ))}
      </div>
    </>
  );
}

/** One business on one line: what it needs and where it stands. Owners are called from tab 2, so no send buttons here. */
export function VacancyBox({ v }: { v: WorkVacancyInfo }) {
  const { showPay } = useDeskRole();
  const links = useRecordLinks();
  const badges = businessBadges(v, showPay);
  const pay = vacancyPay(v);
  return (
    <article className="md-card md-vac" aria-label={v.business.name}>
      <b>{v.business.name}</b>
      <span className="sub">📍 {v.area ?? 'area not set'} · needs {v.openings}{showPay && pay ? ` · ${pay}` : ''}</span>
      <Badges list={badges} />
      <ProfileLink to={links.business(v.business.code)} label="Business →" />
    </article>
  );
}

export function PersonCard({ p, vacancies, tradeKey, twoPartFee, refundDaysLeft, next }: { p: DeskPerson; vacancies: WorkVacancyInfo[]; tradeKey: string; twoPartFee?: boolean; refundDaysLeft?: number; next?: boolean }) {
  const now = useNow();
  const { showPay, canCall } = useDeskRole();
  const links = useRecordLinks();
  const badges = personBadges(p, showPay, now, refundDaysLeft);
  const line = resultLine(p, vacancies);
  const [allFits, setAllFits] = useState(false);
  const top = topFits(p.fits);
  const more = p.fits.length - top.length;
  return (
    <article className={`md-card md-seeker${p.call.calledToday ? ' md-card--done' : ''}${next ? ' md-card--next' : ''}`} aria-label={p.name}>
      <div className="md-head"><b>{p.name}</b><span className="sub">{p.code} · <Link to={links.seeker(p.code)}>Profile →</Link></span></div>
      <div className="md-body">
      <p className="sub">
        🏠 {p.area ?? 'area not set'}{p.travelKm !== null ? ` · goes up to ${p.travelKm} km` : ''}
        {showPay && p.minSalaryPaise ? <><br />💰 wants {personPay(p.minSalaryPaise, p.maxSalaryPaise)}</> : null}
        <br />👤 {p.registeredBy ? `Registered by ${p.registeredBy}` : 'Registered'} on {formatDayMonthIST(p.registeredAt)}
      </p>
      <Badges list={badges} />
      {line && <p className="md-result" data-testid="result-line">{line}</p>}
      <ul className="md-fits" aria-label="Jobs that fit">
        {(allFits ? [...p.fits].sort(byFit) : top).map((f) => {
          const d = distanceLine(f, p.travelKm);
          const pay = payLine(f, showPay);
          return (
            <li key={f.vacancyId}>
              <span><b>{f.business.name}</b>{f.area ? ` · ${f.area}` : ''} <span className={`md-pill md-${FIT_TAG[f.label].tone}`}>{FIT_TAG[f.label].text}</span></span>
              <span><span className={`md-t-${d.tone}`}>{d.text}</span> · <span className={`md-t-${pay.tone}`}>{pay.text}</span></span>
            </li>
          );
        })}
      </ul>
      {more > 0 && <button type="button" className="linkbtn md-more" aria-expanded={allFits} onClick={() => setAllFits((v) => !v)}>{allFits ? 'Show fewer' : `+${more} more`}</button>}
      <Hints list={badges} />
      <div className="md-actions">
        <ManualLinkButton jobSeeker={{ id: p.id, label: p.name }} />
        <Toggle label="Add hit"><ManualHitButton jobSeekerId={p.id} code={p.code} /></Toggle>
      </div>
      {canCall || <span className="sub">Calls are made from the call agent console.</span>}
      </div>
      <NoAnswerNote subjectId={p.id} />
      <div className="md-actions md-foot">
        <SeekerActions p={p} tradeKey={tradeKey} twoPartFee={twoPartFee} place={{ tab: 'work', tradeKey, calledId: p.id }} />
      </div>
    </article>
  );
}
