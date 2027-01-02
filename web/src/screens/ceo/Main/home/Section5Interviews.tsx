/** Home section 5 "Interviews and joinings" (approved design): three boxes follow the days chosen, the rest is right now. */
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../lib/api/client';
import { homeText as t } from '../../../../i18n/homeMatching';
import type { Period } from '../../../../lib/period';
import { CheckLine, HomeSection } from './HomeShell';
import { PaidSeekersTable } from './PaidSeekersTable';
import { day, fee, type HomeInterviews } from './matchingTypes';
import type { HomeSectionProps } from './types';
import './matching.css';

const ICONS = {
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  check: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 12l3 3 5-6',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
} as const;

function Tile({ colour, icon, label, big, sub, children }: { colour: string; icon: keyof typeof ICONS; label: string; big: number; sub: string; children: React.ReactNode }) {
  return (
    <div className="h-tile" style={{ background: `linear-gradient(160deg, ${colour}12 0, #fff 45%)` }}>
      <div className="h-lab" style={{ color: colour }}>
        <span className="hm-ico" style={{ background: `${colour}1a` }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={colour} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={ICONS[icon]} />
          </svg>
        </span>
        {label}
      </div>
      <div className="h-big" style={{ color: colour }}>{big}</div>
      <div className="h-sub">{sub}</div>
      {children}
    </div>
  );
}

const Row = ({ label, value, red }: { label: string; value: number; red?: boolean }) => (
  <div className="h-row">
    <span>{label}</span>
    <b className={red ? 'h-red' : ''}>{value}</b>
  </div>
);

const whenOf = (period: Period) => t(`when.${period.preset}` as 'when.today');

function Tiles({ data, period }: { data: HomeInterviews; period: Period }) {
  const when = whenOf(period);
  const i = data.interviews;
  const s = data.selected;
  const j = data.joined;
  const w = data.waiting;
  const window = data.replacementWindowDays;
  return (
    <div className="h-tiles">
      <Tile colour="#0b4fbf" icon="calendar" label={t('s5.interviews', { when })} big={i.count} sub={t('s5.interviewsSub')}>
        <Row label={t('s5.went')} value={i.went} />
        <Row label={t('s5.noShow')} value={i.noShow} red />
        <Row label={t('s5.noResult')} value={i.noResult} />
        <Row label={t('s5.moved')} value={i.movedOrCancelled} />
        <div className="h-sub hm-b">{t('s5.anyFilter')}</div>
        <Row label={t('s5.next7')} value={i.next7Days} />
        <Row label={t('s5.offered')} value={i.offeredWaiting} />
      </Tile>
      <Tile colour="#7c3aed" icon="star" label={t('s5.selected', { when })} big={s.count} sub={t('s5.selectedSub')}>
        <Row label={t('s5.feePaid')} value={s.feePaid} />
        <Row label={t('s5.feeNotPaid')} value={s.feeNotPaid} red />
        <Row label={t('s5.balanceDue', { fee: fee(data.fees?.balancePaise) })} value={s.balanceDue} />
        <Row label={t('s5.notSelected')} value={s.notSelected} />
      </Tile>
      <Tile colour="#0f7a3f" icon="check" label={t('s5.joined', { when })} big={j.count} sub={t('s5.joinedSub')}>
        <Row label={t('s5.notJoined')} value={j.notJoined} red />
        <Row label={t('s5.leftEarly', { days: window })} value={j.leftEarly} red />
        <Row label={t('s5.replacing')} value={j.replacing} />
        <div className="h-sub hm-b">{t('s5.rightNow')}</div>
        <Row label={t('s5.working', { days: window })} value={j.workingInside60} />
      </Tile>
      <Tile colour="#b91c1c" icon="clock" label={t('s5.waiting')} big={w.count} sub={t('s5.waitingSub')}>
        <Row label={t('s5.seekersRow', { fee: fee(data.fees?.firstPaymentPaise), days: w.seekers.days })} value={w.seekers.count} />
        {w.seekers.firstEndsOn && (
          <div className="h-sub">{t('s5.firstClock')}<b>{day(w.seekers.firstEndsOn)}</b></div>
        )}
        <Row label={t('s5.businessesRow', { fee: fee(data.fees?.firstHirePaise), days: w.businesses.days })} value={w.businesses.count} />
        {w.businesses.firstEndsOn && (
          <div className="h-sub">{t('s5.firstClock')}<b className="h-red">{day(w.businesses.firstEndsOn)}</b> ({w.businesses.firstName})</div>
        )}
        <CheckLine testId="s5-check-waiting">{t('s5.waitingCheck', { a: w.seekers.count, b: w.businesses.count, c: w.count, n: w.refundsDueToday })}</CheckLine>
      </Tile>
    </div>
  );
}

const STEPS = [
  ['paid', '#0b4fbf'], ['offered', '#6d28d9'], ['saidYes', '#7c3aed'], ['went', '#a21caf'], ['selected', '#be185d'], ['joined', '#0f7a3f'],
] as const;

function Steps({ data }: { data: HomeInterviews }) {
  const { steps, stop } = data;
  const price = fee(data.fees?.firstPaymentPaise);
  return (
    <div className="h-card">
      <div className="hm-name">{t('s5.stepsTitle', { n: steps.paid })}</div>
      <div className="hm-steps" data-testid="s5-steps">
        {STEPS.map(([key, colour]) => {
          const n = steps[key];
          return (
            <div key={key} className="hm-step" style={{ background: `${colour}${n ? '14' : '08'}`, borderColor: `${colour}${n ? '40' : '1f'}` }}>
              <span style={{ color: colour }}>{t(`s5.step.${key}`, { fee: price })}</span>
              <strong style={{ color: n ? colour : '#9aa6bd' }}>{n}</strong>
              <div className="h-sub">{key === 'paid' ? (n ? '100%' : '0%') : t('s5.ofPaid', { n: steps.paid ? Math.round((n / steps.paid) * 100) : 0 })}</div>
            </div>
          );
        })}
      </div>
      {stop && (
        <div className="hm-stop" data-testid="s5-stop">
          {t(`s5.stop.${stop.kind}`)}
          {stop.noVacancyWork > 0 && data.fees &&
            t('s5.stop.noWork', {
              n: stop.noVacancyWork, total: steps.paid, vacancies: data.openVacancies, amount: fee(stop.refundPaise),
              when: t(stop.refundFrom === stop.refundTo ? 's5.stop.on' : 's5.stop.between', { from: day(stop.refundFrom!), to: day(stop.refundTo!) }),
            })}
        </div>
      )}
    </div>
  );
}

export function Section5Interviews({ period }: HomeSectionProps) {
  const query = useQuery({
    queryKey: ['ceo-home', 'interviews', period.from, period.to],
    queryFn: () => api.get<HomeInterviews>('/ceo/home/interviews', { query: { from: period.from, to: period.to } }),
  });
  const data = query.data;
  const word = period.preset === 'custom' ? t('when.custom') : t(`when.${period.preset === 'today' ? 'Today' : period.preset === 'week' ? 'Week' : 'Month'}`);
  return (
    <HomeSection n={5} title={t('s5.title')} description={t('s5.desc', { when: word })}>
      {!data ? (
        <div className="h-card">
          {query.isError ? (
            <div role="alert">
              {t('failed')} <button type="button" className="hm-btn" onClick={() => void query.refetch()}>{t('retry')}</button>
            </div>
          ) : (
            <div className="h-sub">{t('loading')}</div>
          )}
        </div>
      ) : (
        <>
          <Tiles data={data} period={period} />
          <Steps data={data} />
          <PaidSeekersTable data={data} />
        </>
      )}
    </HomeSection>
  );
}
