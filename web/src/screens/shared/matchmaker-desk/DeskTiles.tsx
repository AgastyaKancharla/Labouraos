import type { DeskSummary } from './types';

/** Tiles A to D. Every number counts people (or businesses), never person and job pairs. */
const SEEKER_STEPS: ReadonlyArray<[keyof DeskSummary['seekers'], string, string]> = [
  ['called', 'Called', 'different people we called about a job'],
  ['pickedUp', 'Picked up', 'of them, answered'],
  ['saidYes', 'Said yes', 'to at least one job'],
  ['ownerSaidYes', 'Owner said yes', 'an owner wants to meet them'],
  ['booked', 'Booked', 'interview fixed'],
  ['went', 'Went', 'reached the interview'],
  ['selected', 'Selected', 'owner chose them'],
  ['joined', 'Joined', 'started work'],
];
const OWNER_STEPS: ReadonlyArray<[Exclude<keyof DeskSummary['owners'], 'topNoReason'>, string, string]> = [
  ['toCall', 'To call', 'people said yes, owner not asked yet'],
  ['called', 'Called', 'different owners called'],
  ['pickedUp', 'Picked up', 'answered'],
  ['saidYes', 'Said yes', 'to at least one person'],
  ['saidNo', 'Said no', 'with the reason'],
  ['booked', 'Booked', 'interview fixed'],
  ['selected', 'Selected', 'chose a person'],
  ['paid', 'Paid', 'fee paid after selection'],
];

function Tile({ tone, title, big, sub, children }: { tone: string; title: string; big: number; sub: string; children: React.ReactNode }) {
  return (
    <section className={`card md-tile md-tile--${tone}`} aria-label={title}>
      <h2>{title}</h2>
      <p className="md-big">{big}</p>
      <p className="sub">{sub}</p>
      {children}
    </section>
  );
}

function Steps<K extends string>({ steps, values }: { steps: ReadonlyArray<[K, string, string]>; values: Record<K, number> }) {
  return (
    <dl className="md-steps">
      {steps.map(([key, label, hint]) => (
        <div key={key} title={hint}>
          <dd>{values[key]}</dd>
          <dt>{label}</dt>
        </div>
      ))}
    </dl>
  );
}

const Row = ({ label, value, red }: { label: string; value: string | number; red?: boolean }) => (
  <div className={`md-row${red ? ' md-row--red' : ''}`}>
    <span>{label}</span>
    <b>{value}</b>
  </div>
);
const days = (n: number) => (n === 1 ? '1 day left' : `${n} days left`);

export function DeskTiles({ s, onRefund }: { s: DeskSummary; onRefund: () => void }) {
  const o = s.openWork;
  const r = s.closeToRefund;
  const forN = s.seekers.saidYesJobs > s.seekers.saidYes ? ` · ${s.seekers.saidYes} people for ${s.seekers.saidYesJobs} jobs` : '';
  return (
    <div className="md-tiles">
      <Tile tone="blue" title="A · Job seekers, step by step" big={s.seekers.called} sub="people called about a job">
        <Steps steps={SEEKER_STEPS} values={s.seekers} />
        <p className="sub">Each person counts once{forN}. Didn’t go: {s.seekers.didNotGo} · said no: {s.seekers.saidNo} · call back: {s.seekers.callBack}.</p>
      </Tile>
      <Tile tone="violet" title="B · Owners, step by step" big={s.owners.called} sub="owners called about a person">
        <Steps steps={OWNER_STEPS} values={s.owners} />
        <p className="sub">Each owner counts once.{s.owners.topNoReason ? ` Top reason for no: ${s.owners.topNoReason.replace(/_/g, ' ')}.` : ''}</p>
      </Tile>
      <Tile tone="red" title="C · Close to refund · call first" big={r.businesses.count} sub="paid businesses with days counting">
        {r.businesses.soonest.map((b) => (
          <Row key={b.id} label={`${b.name} · ${b.work.map((w) => w.trade).join(', ') || 'no open vacancy'}`} value={days(b.daysLeft)} red={b.daysLeft <= 7} />
        ))}
        <Row label="Paid job seekers (30 days)" value={r.jobSeekers.count} />
        <Row label="Fewest days left" value={r.jobSeekers.fewestDaysLeft === null ? '—' : days(r.jobSeekers.fewestDaysLeft)} />
        <Row label="With a vacancy of their work" value={r.jobSeekers.withVacancy} />
        <Row label="With no vacancy of their work → field team" value={r.jobSeekers.withoutVacancy} red={r.jobSeekers.withoutVacancy > 0} />
        <button type="button" className="linkbtn" onClick={onRefund}>Open close to refund</button>
      </Tile>
      <Tile tone="green" title="D · Open work now" big={o.vacancies} sub={`vacancies · ${o.peopleNeeded} people needed · ${o.filled} filled`}>
        <Row label="Businesses" value={o.businesses} />
        <Row label="Our people who fit (each once)" value={o.peopleWhoFit} />
        <Row label="To call now" value={o.toCall} />
        <Row label="Vacancies with nobody of ours" value={o.vacanciesWithNobody} red={o.vacanciesWithNobody > 0} />
        <p className="sub">Talk about on the calls: {o.businessesNotSigned} not signed · {o.businessesNotPaid499} first-hire fee not paid · {o.vacanciesNotConfirmed} owner not confirmed · {o.peopleNotPaid99} people with fee not paid · {o.peopleWithHit} with a hit.</p>
      </Tile>
    </div>
  );
}
