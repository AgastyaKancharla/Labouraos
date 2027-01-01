import { Fragment, useState } from 'react';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { useNow } from '../../../lib/useNow';
import { NoAnswerNote } from '../../../phone/NoAnswerNote';
import { ManualLinkButton } from '../manual-link/ManualLink';
import { useSideBySide } from './api';
import { Book } from './ByBusiness';
import { JobsFold, PersonDetails, Trades, useWorkWords } from './details';
import { FindBox } from './FindBox';
import { businessBadges, byFit, distanceLine, FIT_TAG, jobName, payLine, personBadges, personPay, resultLine, vacancyPay, type Line } from './fit';
import { matchesText } from './filters';
import { readPlace, writePlace } from './match-call';
import { Badges, BusinessName, Chat, MatchCallButton, ProfileLink, SeekerActions, SeekerName, SendBusiness, SendFee, Toggle, useDeskRole, useRecordLinks } from './parts';
import type { DeskPerson, PersonAnswer, PersonFit, SideJob } from './types';

interface Pair { p: DeskPerson; job: SideJob; fit: PersonFit; answer: PersonAnswer | null }
type Only = 'paid' | 'pay' | 'near' | 'new';
const ONLY: ReadonlyArray<[Only, string, (x: Pair) => boolean]> = [
  ['paid', 'Paid', (x) => x.p.paid99],
  ['pay', 'Pay fits', (x) => x.fit.payGapPaise === 0],
  ['near', 'Within their travel', (x) => x.fit.withinTravel === true],
  ['new', 'Never called', (x) => x.p.call.state === 'never_called'],
];

/** Where a pair stands: the owner said yes, the person said yes, nobody asked yet, the person or the owner said no. */
const step = (x: Pair) => (x.answer?.closedReason || x.answer?.answer === 'no' || x.answer?.ownerAnswer === 'no' ? 3 : x.answer?.ownerSaidYes ? 0 : x.answer?.answer === 'yes' ? 1 : 2);
export const pairOrder = (a: Pair, b: Pair) =>
  step(a) - step(b) || Number(a.fit.distanceKm === null) - Number(b.fit.distanceKm === null) || byFit(a.fit, b.fit) || Number(b.p.paid99) - Number(a.p.paid99) || a.p.name.localeCompare(b.p.name) || a.job.business.name.localeCompare(b.job.business.name);

/** Rows drawn at first; the rest open with one press (a kind of work can have hundreds of people). */
const FIRST_ROWS = 40;

/** What was already said about this pair, or that nobody asked yet. */
export function saidLine(a: PersonAnswer | null): Line {
  if (a?.closedReason?.startsWith('business:') || a?.ownerAnswer === 'no') return { text: 'Owner said no', tone: 'gy' };
  if (a?.answer === 'no') return { text: 'Said no to this job', tone: 'gy' };
  if (a?.answer === 'yes' && a.ownerSaidYes) return { text: 'Both said yes', tone: 'g' };
  if (a?.answer === 'yes') return { text: 'Said yes — ask the owner', tone: 'bl' };
  if (a?.ownerSaidYes) return { text: 'Owner said yes — ask the person', tone: 'bl' };
  if (a?.answer === 'maybe') return { text: 'Said maybe', tone: 'gy' };
  return { text: 'Not asked yet', tone: 'gy' };
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/**
 * Owner, 31 Dec 2026: jobs on the left, the people who fit on the right, everything done from here ("there is a lot of front and
 * back"). It can start from the job seeker instead: the person on the left, every job that fits on the right. Details open over
 * the page, so the place is never lost.
 * Owner, 1 Jan 2027: 20 km, or further when the person said so (the server's rule, travel-distance.ts); a name opens the whole page; Call and Chat are on
 * the business card too; the person's details are on the row.
 */
export function SideBySide() {
  const data = useSideBySide();
  const [place] = useState(readPlace);
  const [startFrom, setStartFrom] = useState<'jobs' | 'people'>(place.startFrom ?? 'jobs');
  const [jobId, setJobId] = useState<string | null>(place.vacancyId ?? null);
  const [personId, setPersonId] = useState<string | null>(place.personId ?? null);
  const [find, setFind] = useState('');
  const [findRight, setFindRight] = useState('');
  const [only, setOnly] = useState<Only[]>([]);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<{ job: SideJob } | { person: DeskPerson } | null>(null);
  const { showPay } = useDeskRole();
  if (data.error) return <ErrorState error={data.error} onRetry={() => void data.refetch()} />;
  if (!data.data) return <SkeletonCard height={400} />;

  const byId = new Map(data.data.jobs.map((j) => [j.id, j]));
  const pairs: Pair[] = data.data.people.flatMap((p) =>
    p.fits.flatMap((fit) => {
      const job = byId.get(fit.vacancyId);
      return job ? [{ p, job, fit, answer: p.answers.find((a) => a.vacancyId === job.id) ?? null }] : [];
    }));
  // Jobs with someone to offer first, the most people wanted first; the ones with nobody at the end.
  const jobs = [...data.data.jobs].sort((a, b) => Number(b.fit > 0) - Number(a.fit > 0) || b.fullMatches - a.fullMatches || b.fit - a.fit || b.openings - a.openings || a.business.name.localeCompare(b.business.name));
  const seekers = [...data.data.people].sort((a, b) => Number(b.paid99) - Number(a.paid99) || b.fits.length - a.fits.length || a.name.localeCompare(b.name));
  const job = byId.get(jobId ?? '') ?? jobs[0] ?? null;
  const person = seekers.find((p) => p.id === personId) ?? seekers[0] ?? null;
  const fromJobs = startFrom === 'jobs';
  const all = pairs.filter((x) => (fromJobs ? x.job.id === job?.id : x.p.id === person?.id)).sort(pairOrder);
  const shown = all.filter((x) => ONLY.every(([key, , keep]) => !only.includes(key) || keep(x))
    && (fromJobs ? matchesText(findRight, x.p.name, x.p.code, x.p.area) : matchesText(findRight, x.job.business.name, x.job.code, x.job.area, jobName(x.job))));

  const start = (from: 'jobs' | 'people') => {
    writePlace({ startFrom: from });
    setStartFrom(from);
    setFind('');
    setFindRight('');
    setMore(false);
  };
  const pickJob = (id: string) => { writePlace({ vacancyId: id }); setJobId(id); setMore(false); };
  const pickPerson = (id: string) => { writePlace({ personId: id }); setPersonId(id); setMore(false); };
  const noPlace = all.filter((x) => x.fit.distanceKm === null).length;
  const here = { tab: 'side' as const, startFrom, vacancyId: job?.id ?? null, personId: person?.id ?? null };

  return (
    <>
      <div className="md-actions" role="group" aria-label="Start from">
        <button type="button" className={`md-chip${fromJobs ? ' on' : ''}`} aria-pressed={fromJobs} onClick={() => start('jobs')}>Start from a job</button>
        <button type="button" className={`md-chip${fromJobs ? '' : ' on'}`} aria-pressed={!fromJobs} onClick={() => start('people')}>Start from a job seeker</button>
      </div>
      <div className="md-split md-side">
        <div className="md-box md-list" role="list" aria-label={fromJobs ? 'Open jobs' : 'Job seekers who fit a job'}>
          {fromJobs ? (
            <>
              <FindBox label="Find a job" placeholder="Business, work or area" value={find} onChange={setFind} />
              {jobs.length === 0 && <p className="sub">No open vacancies now.</p>}
              {jobs.filter((j) => matchesText(find, j.business.name, j.business.code, j.code, j.area, j.trade, j.roleTitle)).map((j) => (
                <div role="listitem" key={j.id}>
                  <PickCard
                    on={job?.id === j.id}
                    none={j.fit === 0}
                    label={`${j.business.name}, ${jobName(j)}: show who fits`}
                    onPick={() => pickJob(j.id)}
                    name={<BusinessName business={j.business} onOpen={() => writePlace({ tab: 'side', startFrom: 'jobs', vacancyId: j.id })} />}
                    buttons={<BusinessButtons business={j.business} place={{ tab: 'side', startFrom: 'jobs', vacancyId: j.id }} />}
                  >
                    <span>{jobName(j)} · {people(j.openings)}</span>
                    <span className="sub">{[showPay ? vacancyPay(j) ?? 'pay not set' : null, j.area ?? 'area not set'].filter(Boolean).join(' · ')}</span>
                    <span className="md-side__n">{j.fit === 0 ? 'Nobody near enough yet → tell the field team' : `${j.fit} ${j.fit === 1 ? 'fits' : 'fit'}${j.fullMatches ? ` · ${j.fullMatches} full ${j.fullMatches === 1 ? 'match' : 'matches'}` : ''}`}</span>
                  </PickCard>
                </div>
              ))}
            </>
          ) : (
            <>
              <FindBox label="Find a job seeker" placeholder="Name, JS code, work or area" value={find} onChange={setFind} />
              {seekers.length === 0 && <p className="sub">Nobody of ours fits an open job now.</p>}
              {seekers.filter((p) => matchesText(find, p.name, p.code, p.area, ...(p.trades ?? []))).map((p) => (
                <div role="listitem" key={p.id}>
                  <PickCard
                    on={person?.id === p.id}
                    label={`${p.name}, ${p.code}: show the jobs that fit`}
                    onPick={() => pickPerson(p.id)}
                    name={<SeekerName person={p} onOpen={() => writePlace({ tab: 'side', startFrom: 'people', personId: p.id })} />}
                  >
                    <span>{(p.trades ?? []).join(', ')}</span>
                    <span className="sub">{[p.area ?? 'area not set', showPay && p.minSalaryPaise ? `wants ${personPay(p.minSalaryPaise, p.maxSalaryPaise)}` : null].filter(Boolean).join(' · ')}</span>
                    <span className="md-side__n">{p.fits.length} {p.fits.length === 1 ? 'job fits' : 'jobs fit'} · {p.paid99 ? 'Paid' : 'Not paid'}</span>
                  </PickCard>
                </div>
              ))}
            </>
          )}
        </div>
        <div className="md-box" role="region" aria-label={fromJobs ? 'People who fit' : 'Jobs that fit'}>
          {fromJobs && job && (
            <div className="md-findhead">
              <h3 className="md-h3">{people(all.length)} for {jobName(job)} at {job.business.name}</h3>
              <button type="button" className="btn bs" onClick={() => setOpen({ job })}>Job and business details</button>
            </div>
          )}
          {!fromJobs && person && (
            <>
              <div className="md-findhead">
                <h3 className="md-h3">{all.length} {all.length === 1 ? 'job' : 'jobs'} for {person.name}</h3>
                <button type="button" className="btn bs" onClick={() => setOpen({ person })}>{person.name}’s details</button>
              </div>
              <div className="md-actions"><PersonButtons p={person} tradeKey={person.fits[0]?.tradeKey ?? ''} place={here} /></div>
            </>
          )}
          <div className="md-actions">
            <FindBox label={fromJobs ? 'Find a person' : 'Find in these jobs'} value={findRight} onChange={setFindRight} />
            {ONLY.filter(([key]) => fromJobs || key === 'pay' || key === 'near').map(([key, label]) => (
              <button key={key} type="button" className={`md-chip${only.includes(key) ? ' on' : ''}`} aria-pressed={only.includes(key)} onClick={() => setOnly((o) => (o.includes(key) ? o.filter((k) => k !== key) : [...o, key]))}>{label}</button>
            ))}
          </div>
          {all.length > 0 && <p className="sub">Within 20 km, or further when they said they can travel more.{noPlace > 0 ? ` ${noPlace === 1 ? '1 has' : `${noPlace} have`} no distance (a place is not saved): ${noPlace === 1 ? 'it is' : 'they are'} at the end, ask where.` : ''}</p>}
          {all.length === 0 && (job || !fromJobs) && <p className="sub">Nobody of ours near enough fits this job yet. Tell the field team.</p>}
          {all.length > 0 && shown.length === 0 && <p className="sub">Nobody left with these filters.</p>}
          {(more ? shown : shown.slice(0, FIRST_ROWS)).map((x) => (
            <PairRow
              key={`${x.p.id}-${x.job.id}`}
              x={x}
              fromJobs={fromJobs}
              place={here}
              onOpen={() => setOpen(fromJobs ? { person: x.p } : { job: x.job })}
            />
          ))}
          {!more && shown.length > FIRST_ROWS && <button type="button" className="btn bs" onClick={() => setMore(true)}>Show all {shown.length}</button>}
        </div>
      </div>
      {open && 'person' in open && <PersonPanel p={data.data.people.find((p) => p.id === open.person.id) ?? open.person} jobs={data.data.jobs} place={here} onClose={() => setOpen(null)} />}
      {open && 'job' in open && <JobPanel job={byId.get(open.job.id) ?? open.job} place={here} onClose={() => setOpen(null)} />}
    </>
  );
}

type Place = Parameters<typeof writePlace>[0];

/** One card of the left list: its name opens the whole page, its buttons call or chat, and a tap anywhere else shows who fits. */
function PickCard({ on, none = false, label, onPick, name, buttons, children }: {
  on: boolean; none?: boolean; label: string; onPick: () => void; name: React.ReactNode; buttons?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div className={`md-wrow md-pick${on ? ' on' : ''}${none ? ' none' : ''}`}>
      <b className="md-pick__top">{name}</b>
      <button type="button" className="md-pick__go" aria-label={label} aria-pressed={on} onClick={onPick}>{children}</button>
      {buttons && <div className="md-actions md-pick__top">{buttons}</div>}
    </div>
  );
}

/** Call and Chat with the business, as in its panel. */
function BusinessButtons({ business, place }: { business: { id: string }; place: Place }) {
  return (
    <>
      <MatchCallButton subjectType="business" subjectId={business.id} relatedId={business.id} label="Call" place={place} note={false} />
      <Chat kind="business" id={business.id} label="💬 Chat" />
    </>
  );
}

/** One person for the job, or one job for the person: what fits and what does not in words, and the buttons. */
function PairRow({ x, fromJobs, place, onOpen }: { x: Pair; fromJobs: boolean; place: Place; onOpen: () => void }) {
  const { showPay } = useDeskRole();
  const { p, job, fit, answer } = x;
  const d = distanceLine(fit, p.travelKm);
  const pay = payLine(fit, showPay);
  const name = fromJobs ? p.name : job.business.name;
  const said = saidLine(answer);
  const booked = p.interview?.vacancyId === job.id;
  const canBook = answer?.answer === 'yes' && answer.ownerSaidYes && !answer.closedReason;
  return (
    <article className={`md-card md-pair${step(x) === 3 ? ' md-card--done' : ''}`} aria-label={name}>
      <div className="md-head md-pair__head">
        <span className="md-pair__name">{fromJobs ? <SeekerName person={p} onOpen={() => writePlace(place)} /> : <BusinessName business={job.business} onOpen={() => writePlace(place)} />}</span>
        <span className="sub">{fromJobs ? p.code : `${jobName(job)} · ${people(job.openings)}`}</span>
        <span className="md-badges">
          <span className={`md-pill md-${FIT_TAG[fit.label].tone}`}>{FIT_TAG[fit.label].text}</span>
          {fromJobs && <span className={`md-pill md-${p.paid99 ? 'g' : 'a'}`}>{p.paid99 ? 'Paid' : 'Not paid'}</span>}
          <span className={`md-pill md-${said.tone}`}>{said.text}</span>
          {fromJobs && p.hits && <span className="md-pill md-r">Hit {p.hits.count} of {p.hits.of}</span>}
          {booked && <span className="md-pill md-bl">Interview booked</span>}
          {!job.signed && !fromJobs && <span className="md-pill md-a">Business not signed</span>}
        </span>
      </div>
      {fromJobs && <Trades list={p.trades} />}
      <div className="md-pair__facts">
        <span className={`md-t-${d.tone}`}>📍 {d.text}</span>
        <span className={`md-t-${pay.tone}`}>{pay.text}</span>
        {!fromJobs && <span>{job.area ?? 'area not set'}</span>}
      </div>
      {fromJobs && <PersonDetails p={{ ...p, lastCallAt: p.call.lastAt, lastCallBy: p.call.by }}>{p.registeredBy && <span>👤 Registered by {p.registeredBy}</span>}</PersonDetails>}
      {fromJobs && <NoAnswerNote subjectId={p.id} />}
      <div className="md-actions md-pair__buttons">
        {fromJobs ? <PersonButtons p={p} tradeKey={job.tradeKey} place={place} /> : <BusinessButtons business={job.business} place={place} />}
        {/* Asked and agreed on a call: links the two and books in one go, with the same warnings as everywhere. */}
        {!canBook && !booked && <ManualLinkButton label="📅 Book" jobSeeker={{ id: p.id, label: p.name }} vacancy={{ id: job.id, label: `${job.business.name} · ${jobName(job)}` }} />}
        <button type="button" className="btn bs" onClick={onOpen}>More</button>
      </div>
      {canBook && !booked && (
        <Toggle label="📅 Book interview">
          <Book p={{ matchInterestId: answer.matchInterestId, jobSeeker: { id: p.id, name: p.name, paid99: p.paid99 } }} vacancyId={job.id} signed={job.signed} />
        </Toggle>
      )}
    </article>
  );
}

/** Call, Chat and, while the first fee is not paid, its link: the same buttons as on every desk card. */
function PersonButtons({ p, tradeKey, place }: { p: DeskPerson; tradeKey: string; place: Place }) {
  return (
    <SeekerActions p={p} tradeKey={tradeKey} place={{ ...place, calledId: p.id }}>
      {!p.paid99 && <SendFee jobSeekerId={p.id} short />}
    </SeekerActions>
  );
}

function PersonPanel({ p, jobs, place, onClose }: { p: DeskPerson; jobs: SideJob[]; place: Place; onClose: () => void }) {
  const { showPay } = useDeskRole();
  const now = useNow();
  const links = useRecordLinks();
  const badges = personBadges(p, showPay, now);
  const line = resultLine(p, jobs);
  return (
    <Modal open side width={460} onClose={onClose} title={`${p.name} · ${p.code}`} footer={<ProfileLink to={links.seeker(p.code)} label="Open full profile →" />}>
      <div className="md md-panel">
        <Trades list={p.trades} />
        <PersonDetails p={{ ...p, lastCallAt: p.call.lastAt, lastCallBy: p.call.by }}>{p.registeredBy && <span>👤 Registered by {p.registeredBy}</span>}</PersonDetails>
        <Badges list={badges} />
        {line && <p className="md-result">{line}</p>}
        <JobsFold fits={p.fits} travelKm={p.travelKm} hints={badges} />
        <div className="md-actions"><PersonButtons p={p} tradeKey={p.fits[0]?.tradeKey ?? ''} place={place} /></div>
      </div>
    </Modal>
  );
}

function JobPanel({ job, place, onClose }: { job: SideJob; place: Place; onClose: () => void }) {
  const { showPay } = useDeskRole();
  const links = useRecordLinks();
  const words = useWorkWords()(job);
  const work = ([['Hours', words.hours], ['Weekly off', words.weeklyOff], ['Food and stay', words.foodStay]] as const).filter(([, value]) => value);
  return (
    <Modal open side width={460} onClose={onClose} title={`${job.business.name} · ${job.business.code}`} footer={<ProfileLink to={links.business(job.business.code)} label="Open business page →" />}>
      <div className="md md-panel">
        <dl className="md-kv">
          <dt>Work</dt><dd>{jobName(job)} · {job.code}</dd>
          <dt>People needed</dt><dd>{job.openings}</dd>
          {showPay && <><dt>Salary</dt><dd>{vacancyPay(job) ?? 'not set'}</dd></>}
          <dt>Area</dt><dd>{job.area ?? 'not set'}</dd>
          {work.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
        </dl>
        <Badges list={businessBadges(job, showPay)} />
        <div className="md-actions md-ownerbar">
          <MatchCallButton subjectType="business" subjectId={job.business.id} relatedId={job.business.id} label="Call owner" place={place} />
          <Chat kind="business" id={job.business.id} />
          <SendBusiness businessId={job.business.id} signed={job.signed} paid499={job.paid499} planKey={job.planKey} />
        </div>
      </div>
    </Modal>
  );
}
