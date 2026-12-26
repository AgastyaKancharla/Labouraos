import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ErrorState } from '../../../components/ErrorState';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { ContactLines } from '../../call-agent/CA-Matches/ContactLines';
import { cleanFit, FitLine, Grouped, NobodyYet } from '../../call-agent/CA-Matches/fitBits';
import '../../call-agent/CA-Matches/matches.css';
import { BookInterviewBox } from '../BookInterviewBox';
import { DisabledBook, UnpaidChip, payBlocked } from '../payGate';
import { PersonContactButtons, PersonWorkLines } from './PersonWork';
import { RemovedPeople } from './RemovedPeople';
import type { WorkCardAnswer, WorkPerson, WorkVacancy } from './types';
import { WorkHeader } from './WorkHeader';

/** Who may close a vacancy (the server checks too): Team Lead, Manager, CEO. */
export const CLOSERS = ['team_lead', 'manager', 'ceo'];

/**
 * The vacancy work card (owner, 26 Dec 2026): one card a call agent can work from. The header says everything about the job
 * and the shop; under it every person who fits, in his group, with the distance big, what he wants beside what the job pays,
 * how many times we tried, and Call / WhatsApp / Book interview / Result; then "Show removed (n)". One answer from the server:
 * GET /matches/vacancies/:id/job-seekers. It is the same card in Today's matches, Matches by vacancy, the Vacancies panel and
 * the CEO vacancy page.
 */
export function VacancyWorkCard({
  vacancyId,
  portalKey,
  showPast = false,
  showPayment = true,
  hideClose = false,
  compactHeader = false,
  header,
}: {
  vacancyId: string;
  portalKey: string;
  showPast?: boolean;
  showPayment?: boolean;
  hideClose?: boolean;
  /** A screen that already shows the vacancy's facts (the Vacancies panel) keeps only the chips, payment words and buttons. */
  compactHeader?: boolean;
  /** Seed the header with what the screen already has while the card loads. */
  header?: WorkVacancy;
}) {
  const role = useAuth().session?.staff.role;
  const to = useScreenPath();
  const callAgent = portalKey === 'call-agent';
  const q = useQuery({
    queryKey: ['matches', 'vacancy', vacancyId, showPast],
    queryFn: () => api.get<WorkCardAnswer>(`/matches/vacancies/${encodeURIComponent(vacancyId)}/job-seekers${showPast ? '?showPast=true' : ''}`),
  });
  if (q.error instanceof ApiError && q.error.status === 404) {
    return <p className="sub mt-pad" data-testid="work-card-none">No match list for this vacancy: it is full or closed.</p>;
  }
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <p className="sub mt-pad">Loading…</p>;
  const { vacancy: v, people, removed = [], nobody } = q.data;
  return (
    <div className="mt-pairs wc-card" data-testid="work-card">
      <WorkHeader v={{ ...header, ...v }} callAgent={callAgent} canClose={Boolean(role && CLOSERS.includes(role))} hideClose={hideClose} showPayment={showPayment} compact={compactHeader} />
      {v.readiness && v.readiness.key !== 'ready' && <p className="mt-note">This vacancy: {v.readiness.label}. Next: {v.readiness.next}.</p>}
      {people.length === 0 && <NobodyYet why={nobody} />}
      <Grouped people={people}>{(p) => <WorkPersonRow p={p} job={v} callAgent={callAgent} />}</Grouped>
      <RemovedPeople people={removed} personLink={(code) => to('PP-Person', { id: code })} />
    </div>
  );
}

/** One person on the card. Booking is as everywhere: a call agent goes to the booking screen, a senior (and a shop not field-checked yet) uses the box. */
export function WorkPersonRow({ p, job, callAgent }: { p: WorkPerson; job: WorkVacancy; callAgent: boolean }) {
  const to = useScreenPath();
  const [booking, setBooking] = useState(false);
  const seekerLink = to('PP-Person', { id: p.code });
  const boxOnly = !callAgent || Boolean(job.notFieldChecked);
  return (
    <div className="mt-pair" data-testid="match-person">
      <div className="mt-pair__main">
        <Link to={seekerLink}><b>{p.firstName}</b></Link>
        {p.age !== null ? ` ${p.age} yrs old · ` : ' '}{p.code} · {p.trade ?? '—'}{p.yearsExperience !== null ? ` (${p.yearsExperience} yrs)` : ''}{p.area ? ` · ${p.area}` : ''}
        <span className="mt-chips">
          {payBlocked(p.payGate)
            ? <UnpaidChip gate={p.payGate} />
            : <span className={`mt-pill ${p.paid ? 'mt-good' : 'mt-warn'}`}>{p.paid ? 'Paid' : 'Not paid yet'}</span>}
          <span className={`mt-pill ${p.idVerified ? 'mt-good' : 'mt-warn'}`}>{p.idVerified ? 'ID ✓' : 'ID left'}</span>
        </span>
        {(p.readiness.key !== 'ready' || cleanFit(p.fit)) && <span className={`mt-pill ${p.readiness.key === 'ready' ? 'mt-good' : 'mt-warn'}`}>{p.readiness.label}</span>}
        <FitLine fit={p.fit} distance={p.distance} />
        <PersonWorkLines p={p} job={job} />
        <ContactLines c={p.lastContact} />
      </div>
      <div className="mt-act wc-act">
        <PersonContactButtons p={p} job={job} callAgent={callAgent} />
        <DisabledBook gate={p.payGate} />
        {p.bookable && boxOnly ? (
          <button type="button" className="btn bp" aria-expanded={booking} onClick={() => setBooking(!booking)}>Book interview</button>
        ) : p.bookable && callAgent ? (
          <Link className="btn bp" to={`${to('CA06-BookInterview')}?person=${encodeURIComponent(p.code)}&vacancy=${encodeURIComponent(job.id)}`}>Book interview</Link>
        ) : (
          <Link className="btn bs" to={seekerLink}>{p.readiness.key === 'ready' ? 'Open' : p.readiness.next}</Link>
        )}
      </div>
      {booking && p.bookable && <BookInterviewBox vacancyId={job.id} jobSeekerId={p.code} onClose={() => setBooking(false)} />}
    </div>
  );
}
