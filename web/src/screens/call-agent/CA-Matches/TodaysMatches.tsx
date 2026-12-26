import { ContactLines } from './ContactLines';
import type { LastContact } from '../../../lib/lastContact';
import { useState } from 'react';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ErrorState } from '../../../components/ErrorState';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { SkeletonCard } from '../../../components/Skeleton';
import { api } from '../../../lib/api/client';
import { formatINR } from '../../../lib/format/money';
import { formatTimeIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { useCallActions } from '../_lib/useCallActions';
import { BookInterviewBox } from '../../shared/BookInterviewBox';
import { DisabledBook, PayGate, UnpaidChip, payBlocked } from '../../shared/payGate';
import { useNumberChoice } from '../../shared/NumberPicker';
import { BusinessPaymentBlock, type BusinessPayment } from './BusinessPayment';
import { cleanFit, FitLine, Grouped, NobodyYet, type Distance, type Fit, type MatchGroup } from './fitBits';

/**
 * Today's matches (owner, 20 Dec 2026): for every Ready job in the viewer's scope, the people who fit it, paid or not,
 * with a clear Paid / Not paid label. Call agents get Call and Book interview (only Ready + Ready can be booked, as
 * everywhere); a person who has not paid gets "Send payment link" instead. The CEO, a Manager and a Team Lead see the
 * same list and open the record. Live: worked out when the page opens and every minute (GET /matches/today).
 */
type Readiness = { key: string; label: string; next: string };
export interface TodayPerson {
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
  readiness: Readiness;
  fit: Fit;
  /** Owner, 26 Dec 2026: the distance in words; older servers leave it out. */
  distance?: Distance;
  group?: MatchGroup;
  paid: boolean;
  /** Switch pay_before_interview: null while it is off. */
  payGate?: PayGate | null;
  idVerified?: boolean;
  bookable: boolean;
}
export interface TodayJob {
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
  openings: number;
  /** Ready only because the shop paid: its field visit is not done yet (owner, 21 Dec 2026). */
  notFieldChecked?: boolean;
  /** Owner, 23 Dec 2026: did the business pay, and each of its vacancies; older servers leave it out. */
  businessPayment?: BusinessPayment | null;
  people: TodayPerson[];
  total: number;
  bookableCount: number;
  notPaidCount: number;
  moreCount: number;
}
export interface TodayAnswer {
  updatedAt: string;
  perJob: number;
  summary: { jobs: number; people: number; paid: number; notPaid: number; bookable: number; jobsWithNobody: number };
  page: number;
  pageSize: number;
  total: number;
  rows: TodayJob[];
  noneFit: Array<{ id: string; code: string; trade: string; roleTitle: string | null; business: { id: string; code: string; name: string }; area: string | null; why?: string[] }>;
}

function money(min: number | null, max: number | null, period: string | null) {
  if (min === null) return '—';
  const per = period === 'daily' ? 'a day' : 'a month';
  return max !== null && max !== min ? `${formatINR(min)}–${formatINR(max)} ${per}` : `${formatINR(min)} ${per}`;
}

export function TodaysMatches({ portalKey, trade, area }: { portalKey: string; trade?: string; area?: string }) {
  const callAgent = portalKey === 'call-agent';
  const [perJob, setPerJob] = useState(3);
  const [showNobody, setShowNobody] = useState(false);
  const params = new URLSearchParams({ perJob: String(perJob) });
  if (trade) params.set('trade', trade);
  if (area) params.set('area', area);
  const q = useQuery({
    queryKey: ['matches', 'today', perJob, trade ?? '', area ?? ''],
    queryFn: () => api.get<TodayAnswer>(`/matches/today?${params.toString()}`),
    refetchInterval: 60_000,
  });
  const d = q.data;
  return (
    <section className="card mt-today" aria-labelledby="mt-today-h">
      <div className="mt-today__head">
        <h2 id="mt-today-h" className="mt-today__title">Today's matches</h2>
        {d && (
          <span className="sub" data-testid="today-summary">
            {d.summary.jobs} {d.summary.jobs === 1 ? 'job' : 'jobs'} · {d.summary.people} people · {d.summary.paid} paid · {d.summary.notPaid} not paid · updated {formatTimeIST(d.updatedAt)}
          </span>
        )}
        <span className="mt-today__tools">
          <label className="mt-check">
            Show
            <select aria-label="People per job" value={perJob} onChange={(e) => setPerJob(Number(e.target.value))}>
              {[3, 5, 10].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            per job
          </label>
          <button type="button" className="btn bs" onClick={() => void q.refetch()} disabled={q.isFetching} aria-label="Refresh Today's matches">⟳</button>
        </span>
      </div>
      <p className="sub mt-today__legend">Jobs ready to fill now, with everyone who fits. Green = can be booked now. Not paid yet = send the payment link first. Related work = ask first.</p>
      {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {!d && !q.error && <SkeletonCard height={160} />}
      {d && d.rows.length === 0 && <p className="sub">No ready job has anyone who fits right now.</p>}
      {d && d.rows.map((job) => <TodayJobCard key={job.id} job={job} callAgent={callAgent} onMore={() => setPerJob(Math.min(20, perJob + 3))} />)}
      {d && d.summary.jobsWithNobody > 0 && (
        <div className="mt-today__nobody">
          <button type="button" className="linkbtn" aria-expanded={showNobody} onClick={() => setShowNobody(!showNobody)}>
            {showNobody ? '▾' : '▸'} {d.summary.jobsWithNobody} ready {d.summary.jobsWithNobody === 1 ? 'job has' : 'jobs have'} nobody who fits yet
          </button>
          {showNobody && (
            <ul className="mt-today__nobody-list">
              {d.noneFit.map((v) => (
                <li key={v.id}>
                  {v.roleTitle || v.trade} · {v.business.name}{v.area ? ` · ${v.area}` : ''} · {v.code}
                  <br />
                  <NobodyYet why={v.why} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function TodayJobCard({ job, callAgent, onMore }: { job: TodayJob; callAgent: boolean; onMore: () => void }) {
  const to = useScreenPath();
  const jobLink = callAgent ? to('PP-Business', { id: job.business.code }) : to('C-Vacancy', { id: job.code });
  return (
    <article className="mt-job" aria-label={`${job.roleTitle || job.trade} at ${job.business.name}`}>
      <BusinessPaymentBlock pay={job.businessPayment} currentId={job.id} />
      <header className="mt-job__head">
        <span>
          <b>{job.roleTitle || job.trade}{job.openings > 1 ? ` × ${job.openings}` : ''}</b> · {job.business.name}
          <span className="sub"> · 📍 {[job.area, job.pincode].filter(Boolean).join(' · ') || 'Area not set'} · {money(job.salaryMinPaise, job.salaryMaxPaise, job.salaryPeriod)}{job.shift ? ` · ${job.shift}` : ''} · {job.code}</span>
        </span>
        {job.notFieldChecked && <span className="mt-pill mt-warn">Not field-checked yet</span>}
        <Link to={jobLink} className="sub">Open job →</Link>
      </header>
      <Grouped people={job.people}>
        {(p, i) => (
          <ol className="mt-job__people" start={i + 1}>
            <TodayPersonRow rank={i + 1} p={p} job={job} callAgent={callAgent} />
          </ol>
        )}
      </Grouped>
      {job.moreCount > 0 && (
        <button type="button" className="linkbtn mt-job__more" onClick={onMore}>
          Show more ({job.moreCount} more fit)
        </button>
      )}
    </article>
  );
}

function TodayPersonRow({ rank, p, job, callAgent }: { rank: number; p: TodayPerson; job: TodayJob; callAgent: boolean }) {
  const to = useScreenPath();
  const { call, placing } = useCallActions();
  // Owner, 21 Dec 2026: a person with several numbers is asked which one; the number marked for it is preselected.
  const [sending, setSending] = useState(false);
  const callNumber = useNumberChoice('job_seeker', p.id, 'call', callAgent);
  const waNumber = useNumberChoice('job_seeker', p.id, 'whatsapp', callAgent && sending);
  const [booking, setBooking] = useState(false);
  const seekerLink = to('PP-Person', { id: p.code });
  const facts = [
    p.age !== null ? `${p.firstName}, ${p.age}` : p.firstName,
    p.code,
    p.trade ? `${p.trade}${p.yearsExperience !== null ? ` ${p.yearsExperience} yrs` : ''}` : null,
    p.area,
    `wants ${money(p.minSalaryPaise, p.maxSalaryPaise, p.salaryPeriod)}`,
  ].filter(Boolean).join(' · ');
  // Not paid: the next step is a link, never a booking (owner, 19 and 20 Dec 2026).
  const unpaidGate = payBlocked(p.payGate);
  const linkKind = !p.paid || unpaidGate ? (p.readiness.key === 'consent_left' ? 'registration' : 'payment') : null;
  return (
    <li className={`mt-person${p.bookable ? ' mt-person--ready' : ''}`} data-testid="today-person">
      <span className="mt-person__rank">{rank}</span>
      <span className="mt-person__main">
        <span>
          <Link to={seekerLink}><b>{facts}</b></Link>{' '}
          {unpaidGate ? <UnpaidChip gate={p.payGate} /> : <span className={`mt-pill ${p.paid ? 'mt-good' : 'mt-warn'}`}>{p.paid ? 'Paid' : 'Not paid yet'}</span>}{' '}
          <span className={`mt-pill ${p.idVerified ? 'mt-good' : 'mt-warn'}`}>{p.idVerified ? 'ID ✓' : 'ID left'}</span>{' '}
          {!p.bookable && p.readiness.key !== 'ready' && <span className="mt-pill mt-grey">{p.readiness.label}</span>}
        </span>
        <FitLine fit={p.fit} distance={p.distance} />
        <ContactLines c={p.lastContact} />
      </span>
      <span className="mt-person__act">
        {callAgent ? (
          <>
            {callNumber.picker}
            <button type="button" className="btn bs" disabled={placing} onClick={() => call({ subjectType: 'job_seeker', subjectId: p.id, purpose: 'general', ...(callNumber.extraNumberId ? { extraNumberId: callNumber.extraNumberId } : {}) })}>
              ☎ Call
            </button>
            {unpaidGate && <DisabledBook gate={p.payGate} />}
            {p.bookable && job.notFieldChecked ? (
              <button type="button" className="btn bp" aria-expanded={booking} onClick={() => setBooking(!booking)}>Book interview</button>
            ) : p.bookable ? (
              <Link className="btn bp" to={`${to('CA06-BookInterview')}?person=${encodeURIComponent(p.code)}&vacancy=${encodeURIComponent(job.id)}`}>
                Book interview
              </Link>
            ) : linkKind ? (
              sending ? (
                <>
                {waNumber.picker}
                <SendLinkButtons
                  label={linkKind === 'payment' ? 'Send ₹99 payment link' : 'Send consent link'}
                  run={(channel) =>
                    waNumber.extraNumberId
                      ? // A picked non-main number: the same link once, through #532's "send to another number" (same refusals).
                        api.post(`/job-seekers/${encodeURIComponent(p.id)}/send-to-other-number`, { purpose: linkKind, extraNumberId: waNumber.extraNumberId, channel })
                      : api.post('/consent/links', { jobSeekerId: p.id, channel, kind: linkKind === 'payment' ? 'first_payment' : linkKind })}
                  memoryKey={`${linkKind}:${p.id}`}
                />
                <CopyLinkButton jobSeekerId={p.id} kind={linkKind === 'payment' ? 'first_payment' : 'registration'} testId={`copy-${linkKind}-${p.code}`} />
                </>
              ) : (
                <button type="button" className="btn bp" onClick={() => setSending(true)}>
                  {linkKind === 'payment' ? 'Send ₹99 payment link' : 'Send consent link'}
                </button>
              )
            ) : (
              <Link className="btn bs" to={seekerLink}>{p.readiness.key === 'ready' && !cleanFit(p.fit) ? 'Open and ask' : p.readiness.next}</Link>
            )}
          </>
        ) : (
          <>
            {unpaidGate && <DisabledBook gate={p.payGate} />}
            {p.bookable && (
              <button type="button" className="btn bp" aria-expanded={booking} onClick={() => setBooking(!booking)}>Book interview</button>
            )}
            <Link className="btn bs" to={seekerLink}>Open</Link>
          </>
        )}
      </span>
      {booking && p.bookable && (
        <span className="mt-person__book">
          <BookInterviewBox vacancyId={job.id} jobSeekerId={p.code} onClose={() => setBooking(false)} />
        </span>
      )}
    </li>
  );
}
