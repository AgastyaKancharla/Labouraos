import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { NavIcon, UiIcon } from '../../../components/Icon';
import { Skeleton, SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { HOME_COUNTS } from '../../../i18n/tileWords';
import { formatDateIST, formatDays, formatDayMonthIST, formatLongDateIST, formatMonthIST, istPartOfDay, istStartOfDay } from '../../../lib/format/date';
import { formatINR, formatINRCompact } from '../../../lib/format/money';
import { periodFor, periodRangeLabel, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { useRuntimeSwitches } from '../../shared/useRuntimeSwitches';
import { Bars, HBar, humanize, weekBarItem } from '../_kit/kit';
import { ChartTip, useChartTip } from '../../../components/charts/ChartTip';
import '../_kit/ceo.css';
import { CountsLine } from '../_kit/CountsLine';
import { MiniTile } from '../_kit/MiniTile';
import { useCeoToday } from './CeoToday';
import { MatchingCard } from './MatchingCard';
import { HomeEight } from './HomeEight';
import { HomeSections } from './home/HomeSections';
import { HOME_QUERY_KEY } from './home/useHomeQuery';
import { WhoIsDoingWhat } from './WhoIsDoingWhat';
import { useCommandCenter, type NearSide } from './useCommandCenter';

/**
 * CEO Command Center — design Main.dc.html (guide: "The CEO Command Center
 * (decided 9 Nov)"). The period picker changes every number; every number
 * links to the list behind it. All sums are done on the server.
 */
function periodLabel(period: Period, t: ReturnType<typeof useT>): string {
  if (period.preset === 'month') return formatMonthIST(istStartOfDay(period.from));
  if (period.preset === 'today') return t('period.today');
  return periodRangeLabel(period);
}

function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part * 100) / whole);
}

function Stage({ to, label, value, foot, counts, fill, warm, goal, loading }: { to: string; label: string; value: ReactNode; foot: ReactNode; counts: string; fill: number; warm?: boolean; goal?: 'c' | 'g'; loading?: boolean }) {
  return (
    <Link to={to} className={`stage ceo-stage-link${goal ? ` goal-${goal}` : ''}`} aria-busy={loading || undefined}>
      <span className="ceo-stage-label">{label}</span>
      {loading ? <Skeleton width="50%" height={26} /> : <span className="num-l">{value}</span>}
      <div className="track">
        <div className={warm ? 'fill warm' : 'fill'} style={{ width: `${Math.max(0, Math.min(100, fill))}%` }} />
      </div>
      <span className="ceo-stage-foot">{foot}</span>
      <CountsLine>{counts}</CountsLine>
    </Link>
  );
}

/** One trade of "Supply vs demand": the people we have and the jobs open, with the shared hover and tap box. */
function SupplyDemandRow({ row, max, short }: { row: { trade: string; pool: number; open: number }; max: number; short: boolean }) {
  const tip = useChartTip();
  return (
    <>
      <div
        className="hbar-row"
        style={{ marginBottom: 6 }}
        {...tip.bind(
          row.trade,
          {
            label: row.trade,
            lines: [
              { name: 'Candidates in pool', value: String(row.pool), meaning: 'Job seekers in this trade who have paid and are free to be matched now.' },
              { name: 'People needed', value: String(row.open), meaning: 'People needed on open vacancies in this trade.' },
            ],
            note: short ? 'We have fewer than two candidates for each person needed.' : undefined,
          },
          { at: 'pointer' },
        )}
      >
        <span style={{ fontWeight: short ? 700 : 400 }}>{row.trade}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div className="ceo-hbar" style={{ width: `${Math.round((row.pool / max) * 100)}%`, background: 'var(--cyan-raw)' }} />
          <div className="ceo-hbar" style={{ width: `${Math.round((row.open / max) * 100)}%`, background: 'var(--orange-raw)' }} />
        </div>
        <span style={{ textAlign: 'right', color: short ? 'var(--critical)' : undefined }}>
          {row.pool} / {row.open}
        </span>
      </div>
      <ChartTip tip={tip.shown} />
    </>
  );
}

function NearStage({ to, side, noun, windowDays, loading }: { to: string; side?: NearSide; noun: string; windowDays: number; loading?: boolean }) {
  return (
    <Link to={to} className="stage ceo-stage-link" style={{ borderColor: 'rgba(251,104,0,0.45)', background: 'rgba(251,104,0,0.05)' }} aria-busy={loading || undefined}>
      <span className="ceo-stage-label">Close to a refund · next {windowDays} days</span>
      {loading || !side ? (
        <Skeleton width="50%" height={26} />
      ) : (
        <span className="num-l" style={{ color: 'var(--critical)' }}>
          {side.count} <span className="ceo-sub">{noun}</span>
        </span>
      )}
      {side && (
        <>
          <span className="ceo-stage-foot">
            {formatINR(side.atStakePaise)} at stake · 0–5 days <b>{side.buckets['0-5']}</b> · 6–10 <b>{side.buckets['6-10']}</b> · 11–15 <b>{side.buckets['11-15']}</b>
          </span>
          <span className="ceo-stage-foot" style={{ color: 'var(--royal)', fontWeight: 600 }}>
            See who and act →
          </span>
        </>
      )}
      <CountsLine>{HOME_COUNTS.nearRefund}</CountsLine>
    </Link>
  );
}

function Vertical({ to, name, icon, tile, value, unit, lines, counts, loading }: { to: string; name: string; icon: Parameters<typeof NavIcon>[0]['name']; tile: string; value: ReactNode; unit: string; lines: [string, string][]; counts: string; loading?: boolean }) {
  return (
    <Link to={to} className="vcard" aria-busy={loading || undefined}>
      <div className="ceo-vhead">
        <span className={`tile ${tile}`}>
          <NavIcon name={icon} />
        </span>
        <span className="ceo-vname">{name}</span>
        <span className="ceo-arrow" aria-hidden="true">
          →
        </span>
      </div>
      {loading ? (
        <Skeleton width="60%" height={24} />
      ) : (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span className="num-l">{value}</span>
          <span className="ceo-sub">{unit}</span>
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {!loading &&
          lines.map(([text, color]) => (
            <span className="ceo-vline" key={text}>
              <span className="dot" style={{ background: color }} />
              {text}
            </span>
          ))}
      </div>
      <CountsLine>{counts}</CountsLine>
    </Link>
  );
}

const ACTION_TEXT: Record<string, string> = {
  refund_rejected: 'rejected refund',
  refund_approved: 'approved refund',
  refund_priority_reminder_sent: 'sent a refund-priority reminder for',
  'pii.full_phone_viewed': 'viewed phone numbers',
  // CEO check 5 Dec 2026: readable words for what happens most.
  'job_seeker.hit': 'recorded a hit on',
  'job_seeker.hit_reversed': 'reversed a hit on',
  'job_seeker.activated': 'activated',
  'job_seeker.reactivated': 'reactivated',
  'job_seeker.deactivated': 'deactivated',
  placement_fee_paid: 'recorded the fee paid on',
  placement_completed: 'completed the guarantee of',
  'placement.guarantee_added': 'added the guarantee to',
  'business.first_hire_paid': 'recorded the ₹499 first hire of',
  'business.first_hire_paid_outside': 'recorded the ₹499 paid outside the app for',
  'business.first_hire_refund_due': 'raised the ₹499 first-hire refund of',
  'bank_credit.linked_paid_outside': 'linked a bank credit to the ₹499 paid outside, UTR',
  'bank_credit.returned': 'returned the bank credit',
  'bank_day.closed': 'closed the bank day',
  'login_code.revealed': 'revealed a login code for',
  'password_reset.revealed': 'revealed a password-reset code for',
  'referral_payout.created': 'raised a referral payout',
  'interview.offered': 'offered a meeting to',
  'interview.result_recorded': 'recorded the meeting result of',
};

/** "job_seeker.hit_refused" → "job seeker: hit refused" (no raw dots or underscores). */
function activityText(action: string): string {
  if (ACTION_TEXT[action]) return ACTION_TEXT[action];
  const [what, ...rest] = action.split('.');
  const words = (s: string) => s.replace(/[_.]+/g, ' ').trim().toLowerCase();
  return rest.length ? `${words(what)}: ${words(rest.join(' '))} ·` : words(what);
}

function initials(name: string | null): string {
  if (!name) return '•';
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

function ago(iso: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  return formatDayMonthIST(iso);
}

export default function CommandCenter() {
  const t = useT();
  const now = useNow(60_000);
  const { session } = useAuth();
  const to = useScreenPath();
  const [period, setPeriod] = useState<Period>(() => periodFor('today', now));
  const { money, pipeline, verticals, insights, guarantee, firstInterview, health, matching } = useCommandCenter(period);
  // 27 Dec 2026: the "At 2 of 3 hits" line belongs to the automatic hit rule and the "Waiting on ID check" line to the ID check step;
  // each is hidden while its switch is off (nobody can be at 2 of 3 automatic hits, and nobody is waiting in a queue nobody works).
  const switches = useRuntimeSwitches();
  const jobSeekerLines = (js: NonNullable<typeof verticals.data>['jobSeekers']): [string, string][] => [
    [`${js.nearRefund} near the 30-day refund deadline`, 'var(--orange-raw)'],
    ...(switches.automaticHits ? [[`${js.atTwoHits} with 2 of 3 no-shows`, 'var(--gold-raw)'] as [string, string]] : []),
    ...(switches.idCheck ? [[`${js.waitingOnKyc} with ID not checked`, 'var(--royal)'] as [string, string]] : []),
  ];
  // C-1: the "Today" row asks for two more things (HR today, complaints), shared with the CEO's bell, which now holds
  // the "Needs you" rows (owner, 18 Dec 2026); Refresh asks them again too.
  const today = useCeoToday();
  const all = [money, pipeline, verticals, insights, guarantee, firstInterview, health, matching, today.hr, today.complaints];
  const queryClient = useQueryClient();
  const refreshAll = () => {
    all.forEach((q) => void q.refetch());
    void queryClient.invalidateQueries({ queryKey: [HOME_QUERY_KEY] });
  };
  const refreshing = all.some((q) => q.isFetching);

  const firstName = session?.staff.name.split(/\s+/)[0] ?? '';
  const label = periodLabel(period, t);
  const inPeriod = period.preset === 'today' ? 'today' : `in ${label}`;
  const m = money.data;
  const p = pipeline.data;
  const v = verticals.data;
  const ins = insights.data;
  const g = guarantee.data?.range?.total;
  const windowDays = p?.windowDays ?? 15;

  return (
    <div className="lb-page">
      <TopBar
        eyebrow={
          <span style={{ color: 'var(--royal)' }}>
            {formatLongDateIST(now)} · {t('cc.place')}
          </span>
        }
        title={t(`greeting.${istPartOfDay(now)}`, { name: firstName })}
        subtitle={t('cc.subtitle', { label: periodRangeLabel(period) })}
        period={period}
        onPeriodChange={setPeriod}
        actions={
          <Button variant="primary" onClick={refreshAll} loading={refreshing} icon={<UiIcon name="refresh" size={14} />}>
            {t('common.refresh')}
          </Button>
        }
      />

      {/* The CEO's day (owner, 21 Dec 2026): leads, closed, not closed, businesses, revenue ---- */}
      {/* 23 Dec 2026 (owner, regrouped menu): eight numbers in place of the scoreboard and the four Today tiles. */}
      <HomeEight verticals={verticals} today={today} period={period} money={money} />

      {/* Sections 2 to 8 of the Home (approved design, 28 Dec 2026). */}
      <HomeSections period={period} />

      {/* Who's doing what now (18 Dec 2026): the live board, compact ---- */}
      <WhoIsDoingWhat />

      {/* Matching (owner, 22 Dec 2026) ------------------------------------ */}
      <MatchingCard query={matching} />

      {/* Money ------------------------------------------------------------ */}
      <section className="lb-section" aria-labelledby="cc-money">
        <div className="eyebrow" id="cc-money">
          {t('cc.money', { label })}
        </div>
        {/* 18 Dec 2026 (owner: "net revenue, refund exposure, payout, GST, make them small icons"): one row of small tiles. */}
        <div className="ceo-minis" aria-label={t('cc.money', { label })}>
          <MiniTile
            to={to('C-Reports')}
            icon="payments"
            tone="t-navy"
            label={t('cc.netRevenue')}
            loading={money.isPending}
            value={m ? formatINR(m.netPaise) : '—'}
            testId="cc-net"
            counts={HOME_COUNTS.moneyEarned}
            chip={m && m.changePercent !== null ? <span className={`pill ${m.changePercent >= 0 ? 'good' : 'crit'}`}>{`${m.changePercent >= 0 ? '↑' : '↓'} ${Math.abs(m.changePercent)}%`}</span> : undefined}
            detail={
              m
                ? [
                    t('cc.netRevenueDetail', { gross: formatINR(m.grossPaise), refunds: formatINR(m.refundsPaidPaise) }),
                    m.grossPaise > 0 ? t('cc.placementFees', { amount: formatINR(m.placementFeePaise), count: m.placementCount }) : t('cc.noMoneyYet'),
                    m.grossPaise > 0 ? t('cc.activationFees', { amount: formatINR(m.activationPaise), count: m.activationCount }) : '',
                    (m.bypassChargeCount ?? 0) > 0 ? t('cc.bypassCharges', { amount: formatINR(m.bypassChargePaise ?? 0), count: m.bypassChargeCount ?? 0 }) : '',
                    m.changePercent !== null ? `${m.changePercent >= 0 ? '↑' : '↓'} ${Math.abs(m.changePercent)}% vs the period before` : '',
                  ]
                : []
            }
          />
          <MiniTile
            to={to('C-Refunds')}
            icon="refundApprovals"
            tone="t-red"
            label={t('cc.refundExposure')}
            loading={money.isPending}
            value={m ? formatINR(m.refundExposure.totalPaise) : '—'}
            testId="cc-exposure"
            counts={HOME_COUNTS.refundsOwed}
            chip={m && m.refundExposure.totalPaise > 0 ? <span className="pill crit">{t('cc.act')}</span> : undefined}
            detail={
              m
                ? [
                    `${formatINR(m.refundExposure.owedNowPaise)} ${t('cc.awaitingApproval')}`,
                    (m.refundExposure.approvedToPayPaise ?? 0) > 0 ? `incl. ${formatINR(m.refundExposure.approvedToPayPaise ?? 0)} approved, waiting for Finance to pay` : '',
                    `${formatINR(m.refundExposure.atRiskPaise)} ${t('cc.atRisk')}`,
                  ]
                : []
            }
          />
          <MiniTile
            to={to('C-Payments-Out')}
            icon="payouts"
            tone="t-orange"
            label={t('cc.payoutsDue')}
            loading={money.isPending}
            value={m ? formatINR(m.payouts.duePaise) : '—'}
            testId="cc-payouts"
            counts={HOME_COUNTS.payoutsDue}
            chip={m && m.payouts.failedCount > 0 ? <span className="pill danger">{t('cc.failed', { count: m.payouts.failedCount })}</span> : undefined}
            detail={m ? [t('cc.payoutsDetail', { count: m.payouts.dueCount }), t('cc.payoutsRule')] : []}
          />
          <MiniTile
            to={to('C-Payments-GST')}
            icon="tax"
            tone="t-gold"
            label={`${t('cc.gst')} · ${t('cc.toRemit').toLowerCase()}`}
            loading={money.isPending}
            value={m ? formatINR(m.gstPaise) : '—'}
            testId="cc-gst"
            counts={HOME_COUNTS.gst}
            detail={m ? [t('cc.gstDetail', { count: m.placementCount }), t('cc.gstLedger')] : []}
          />
        </div>
        {money.isError && <ErrorState error={money.error} onRetry={() => void money.refetch()} compact />}
        {/* N1: money still under guarantee (confirmed 11 Nov) */}
        <Link to={to('C-Reports')} className="panel" style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', padding: '12px 18px', textDecoration: 'none', color: 'var(--text)' }} aria-busy={guarantee.isPending || undefined}>
          <span className="ceo-stage-label" style={{ minWidth: 200 }}>
            Money still under guarantee · {label}
          </span>
          {guarantee.isError ? (
            <span className="ceo-sub">Could not load — refresh to try again.</span>
          ) : !g ? (
            <Skeleton width="40%" />
          ) : (
            <>
              <span>
                <b style={{ color: 'var(--amber)' }} data-testid="cc-under-guarantee">
                  {formatINR(g.couldGoBackPaise)}
                </b>{' '}
                may have to give back
              </span>
              <span>
                <b style={{ color: 'var(--good)' }}>{formatINR(g.safelyEarnedPaise)}</b> safe now (promise period over)
              </span>
              {g.refundedPaise > 0 && (
                // CEO check 5 Dec 2026: the parts add up to the total — a refund approved or paid is its own part.
                <span data-testid="cc-guarantee-refunded">
                  <b>{formatINR(g.refundedPaise)}</b> refunded or refund approved
                </span>
              )}
              <span className="ceo-sub">of {formatINR(g.receivedPaise)} received (incl. GST) · the 30-day promise for job seekers, the 60-day promise for placement fees and the 15-day promise for the business ₹499</span>
              <CountsLine>Money received in these days, split by whether its promise period is still running or is over.</CountsLine>
            </>
          )}
        </Link>
      </section>

      {/* Business pipeline ---------------------------------------------- */}
      <Card title={`From first contact to joining · ${label}`} aside="Click any number to see who · “close to a refund” is always right now">
        {pipeline.isError ? (
          <ErrorState error={pipeline.error} onRetry={() => void pipeline.refetch()} compact />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="eyebrow">Job seekers who registered {inPeriod} · each step counts the same people, as they are now</div>
            <div className="ceo-stages">
              <Stage to={to('JobSeekers')} label={`Registered ${inPeriod}`} value={p?.jobSeekers.registered} foot="job seeker records saved" counts={HOME_COUNTS.registered} fill={100} loading={!p} />
              <Stage to={to('JobSeekers')} label="Registered, not paid" value={p?.jobSeekers.stuckBeforePaying} foot="of them · link not finished · call them" counts={HOME_COUNTS.registeredNotPaid} fill={percent(p?.jobSeekers.stuckBeforePaying ?? 0, p?.jobSeekers.registered ?? 0)} loading={!p} />
              <Stage to={to('C-Payments')} label="Paid first ₹99" value={p?.jobSeekers.paid} foot={`${p?.jobSeekers.paidPercent ?? 0}% of those registered ${inPeriod}`} counts={HOME_COUNTS.paidFirst} fill={p?.jobSeekers.paidPercent ?? 0} loading={!p} />
              <Stage to={to('C-Interviews')} label="Meeting fixed" value={p?.jobSeekers.offered} foot={`${p?.jobSeekers.offeredPercent ?? percent(p?.jobSeekers.offered ?? 0, p?.jobSeekers.paid ?? 0)}% of those who paid`} counts={HOME_COUNTS.meetingFixed} fill={p?.jobSeekers.offeredPercent ?? percent(p?.jobSeekers.offered ?? 0, p?.jobSeekers.paid ?? 0)} loading={!p} />
              <Stage to={to('C-Placements')} label="Selected" value={p?.jobSeekers.accepted} foot={`${p?.jobSeekers.acceptedPercent ?? 0}% of those with a meeting — ${p?.jobSeekers.declined ?? 0} said no`} counts={HOME_COUNTS.selected} fill={p?.jobSeekers.acceptedPercent ?? 0} loading={!p} />
              <Stage to={to('C-Placements')} label="Joined" value={p?.jobSeekers.joined} foot={`${p?.jobSeekers.joinedPercent ?? 0}% of those selected · started work`} counts={HOME_COUNTS.joined} fill={p?.jobSeekers.joinedPercent ?? 0} goal="c" loading={!p} />
              <NearStage to={to('C-NearRefund')} side={p?.jobSeekers.closeToRefund} noun="job seekers" windowDays={windowDays} loading={!p} />
            </div>
            {firstInterview.data && (
              <Link to={to('JobSeekers')} className="rule" style={{ borderLeftColor: 'var(--gold-raw)', fontSize: 12.5, textDecoration: 'none', color: 'var(--text)' }} data-testid="cc-first-interview">
                <b>{firstInterview.data.waitingCount}</b> paid job seeker{firstInterview.data.waitingCount === 1 ? '' : 's'} with no meeting fixed {firstInterview.data.minDays}+ days after paying
                {firstInterview.data.oldestDays !== null ? ` · longest wait ${firstInterview.data.oldestDays} days` : ''} — the early warning before a refund.
              </Link>
            )}
            <div className="eyebrow">Businesses</div>
            <div className="ceo-stages">
              <Stage to={to('C-FieldOps')} label="Shop visits" value={p?.businesses.fieldVisits} foot="photo + selfie + GPS" counts={HOME_COUNTS.shopVisits} fill={100} warm loading={!p} />
              <Stage to={to('C-Businesses')} label="Businesses signed" value={p?.businesses.signedUp} foot="agreement signed on the link" counts={HOME_COUNTS.businessesSigned} fill={percent(p?.businesses.signedUp ?? 0, p?.businesses.fieldVisits ?? 0)} warm loading={!p} />
              {/* 27 Dec 2026: vacancies and people needed always together; "open now" is a different group (confirmed, not filled, not closed). */}
              <Stage
                to={to('C-Vacancies')}
                label="Vacancies added"
                value={<span data-testid="cc-openings-added">{`${p?.businesses.vacanciesAdded ?? 0} vacancies · ${p?.businesses.openingsAdded ?? 0} people needed`}</span>}
                foot={p?.businesses.openNow ? <span data-testid="cc-openings-open">{`open now ${p.businesses.openNow.vacancies} vacancies · ${p.businesses.openNow.people} people needed`}</span> : 'added in these days, whatever their status'}
                counts={HOME_COUNTS.vacanciesAdded}
                fill={100}
                warm
                loading={!p}
              />
              <Stage to={to('C-Placements')} label="Vacancies filled" value={p?.businesses.filled} foot={`${p?.businesses.fillPercent ?? 0}% of the vacancies that ended`} counts={HOME_COUNTS.vacanciesFilled} fill={p?.businesses.fillPercent ?? 0} warm goal="g" loading={!p} />
              <Stage to={to('C-Claims')} label="Workers who left" value={p?.businesses.droppedOut} foot={`${p?.businesses.replacingNow ?? 0} being replaced now`} counts={HOME_COUNTS.workersLeft} fill={percent(p?.businesses.droppedOut ?? 0, p?.businesses.filled ?? 0)} loading={!p} />
              <NearStage to={to('C-NearRefund')} side={p?.businesses.closeToRefund} noun="businesses" windowDays={windowDays} loading={!p} />
            </div>
          </div>
        )}
      </Card>

      {/* Every vertical -------------------------------------------------- */}
      <section className="lb-section">
        <div className="lb-row-between">
          <div className="eyebrow">Every part of the business</div>
          <span className="ceo-sub">Click any card to open it</span>
        </div>
        {verticals.isError ? (
          <ErrorState error={verticals.error} onRetry={() => void verticals.refetch()} />
        ) : (
          <div className="vgrid">
            <Vertical to={to('JobSeekers')} name="Job Seekers" icon="jobSeekers" tile="t-cyan" loading={!v} value={v?.jobSeekers.activeInPool} unit="in pool (paid, free to match)" counts={HOME_COUNTS.inPool} lines={v ? jobSeekerLines(v.jobSeekers) : []} />
            <Vertical to={to('C-Referrals')} name="Referrals" icon="referrals" tile="t-orange" loading={!v} value={v?.referrals.partners} unit="partners" counts={HOME_COUNTS.referrals} lines={v ? [[`${v.referrals.referredJoined} referred candidates joined`, 'var(--good)'], [`${v.referrals.payoutsDueCount} payouts due · ${formatINR(v.referrals.payoutsDuePaise)}`, 'var(--gold-raw)'], [`${v.referrals.individual} individual · ${v.referrals.business} business`, 'var(--royal)']] : []} />
            <Vertical to={to('C-Businesses')} name="Businesses" icon="businesses" tile="t-royal" loading={!v} value={v?.businesses.active} unit="verified businesses" counts={HOME_COUNTS.verifiedBusinesses} lines={v ? [[`${v.businesses.signedInRange} signed the agreement in ${label}`, 'var(--good)'], [`${v.businesses.geofenceFlagged} visit${v.businesses.geofenceFlagged === 1 ? '' : 's'} with GPS far from the shop`, 'var(--orange-raw)'], [v.businesses.topArea ? `Top area: ${v.businesses.topArea} · most signed businesses${v.businesses.topAreaSigned ? ` (${v.businesses.topAreaSigned})` : ''}` : 'Top area: — (no signed business yet)', 'var(--royal)']] : []} />
            <Vertical to={to('C-Vacancies')} name="Vacancies" icon="vacancies" tile="t-gold" loading={!v} value={v?.vacancies.open} unit={`to fill now · ${v?.vacancies.positions ?? 0} people needed`} counts={HOME_COUNTS.openVacancies} lines={v ? [[`${v.vacancies.over15Days} to fill for more than 15 days`, 'var(--orange-raw)'], [`${v.vacancies.replacements} are replacements`, 'var(--gold-raw)'], [`Avg time to fill: ${v.vacancies.averageDaysToFill !== null ? formatDays(v.vacancies.averageDaysToFill) : '—'}`, 'var(--royal)']] : []} />
            <Vertical to={to('C-Placements')} name="Placements" icon="placements" tile="t-navy" loading={!v} value={v?.placements.working} unit="working now" counts={HOME_COUNTS.placements} lines={v ? [[`${v.placements.replacing} in the replacement period`, 'var(--orange-raw)'], [`${v.placements.paused} promise clock paused (rejections)`, 'var(--gold-raw)'], [`${v.placements.cleared} cleared the 60-day guarantee`, 'var(--good)']] : []} />
            <Vertical to={to('C-Payments')} name="Payments" icon="payments" tile="t-gold" loading={!v} value={v ? formatINRCompact(v.payments.receivedInclGstPaise) : ''} unit="received incl. GST" counts={HOME_COUNTS.payments} lines={v ? [[`${v.payments.failed} payouts failed`, 'var(--red-raw)'], [`${v.payments.processing} still processing`, 'var(--gold-raw)'], [`${v.payments.settled} settled`, 'var(--good)']] : []} />
            <Vertical to={to('C-Refunds')} name="Refund Approvals" icon="refundApprovals" tile="t-red" loading={!v} value={v?.refunds.waiting} unit={`waiting · ${v ? formatINR(v.refunds.waitingPaise) : ''}`} counts={HOME_COUNTS.refundApprovals} lines={v ? [[`${v.refunds.businessCount} business · ${formatINR(v.refunds.businessPaise)}`, 'var(--orange-raw)'], [`${v.refunds.jobSeekerCount} job-seeker · ${formatINR(v.refunds.jobSeekerPaise)}`, 'var(--gold-raw)'], [v.refunds.oldestDays !== null ? `Oldest waiting ${v.refunds.oldestDays} days` : 'Nothing waiting', 'var(--royal)']] : []} />
            <Vertical to={to('C-CallCenter')} name="Calls" icon="callCenter" tile="t-cyan" loading={!v} value={v?.callCenter.callsMade} unit={`calls we made · ${label}`} counts={HOME_COUNTS.callCenter} lines={v ? [[`${v.callCenter.madePickedUp} picked up · ${v.callCenter.connectPercent}% of the calls we made`, 'var(--good)'], [`${v.callCenter.incomingPickedUp} calls to us picked up · ${v.callCenter.missedPeople} people missed`, 'var(--royal)'], [`${v.callCenter.missedWaiting} missed calls waiting · all days`, 'var(--gold-raw)']] : []} />
            <Vertical to={to('C-FieldOps')} name="Field" icon="fieldOps" tile="t-orange" loading={!v} value={v?.fieldOps.visitsToday} unit="shop visits today" counts={HOME_COUNTS.fieldOps} lines={v ? [[`${v.fieldOps.vacanciesThisWeek} vacancies captured this week`, 'var(--good)'], [`${v.fieldOps.geofenceToday} with GPS far from the shop today`, 'var(--orange-raw)'], [`${v.fieldOps.agentsInField} agents out in the field`, 'var(--royal)']] : []} />
            <Vertical to={to('C-Team')} name="Staff and access" icon="teamAndAccess" tile="t-royal" loading={!v} value={v?.team.accounts} unit="staff accounts" counts={HOME_COUNTS.team} lines={v ? [[v.team.twoFactorOnAllManagement ? '2FA on every management account' : '2FA missing on a management account', v.team.twoFactorOnAllManagement ? 'var(--good)' : 'var(--red-raw)'], [`${v.team.invitesPending} invites not accepted`, 'var(--gold-raw)'], [`${v.team.signedInNow} signed in now`, 'var(--royal)']] : []} />
          </div>
        )}
      </section>

      {/* Live activity --------------------------------------------------- */}
      <Card title="Live activity" aside={<Link to={to('C-Audit')}>Full audit log →</Link>}>
        {insights.isPending ? (
          <Skeleton height={120} />
        ) : insights.isError ? (
          <ErrorState error={insights.error} onRetry={() => void insights.refetch()} compact />
        ) : ins && ins.activity.length ? (
          ins.activity.map((a) => (
            <div className="row" key={a.id} style={{ alignItems: 'center' }}>
              <div className="avatar" style={{ justifyContent: 'center', fontSize: 10, fontWeight: 700 }}>
                {initials(a.actor)}
              </div>
              <div style={{ flex: 1, fontSize: 13 }}>
                {a.actor ?? 'System'} {activityText(a.action)} <b>{a.entityCode}</b>
              </div>
              <span className="ceo-sub">{ago(a.at, now)}</span>
            </div>
          ))
        ) : (
          <p className="ceo-sub">No activity yet.</p>
        )}
      </Card>

      {/* Charts ---------------------------------------------------------- */}
      {insights.isPending ? (
        <div className="three-col">
          <SkeletonCard height={200} />
          <SkeletonCard height={200} />
          <SkeletonCard height={200} />
        </div>
      ) : ins ? (
        <div className="three-col">
          <Card title="Revenue by week" aside="ex-GST, net of refunds">
            <Bars
              weekly
              items={ins.revenueByWeek.map((w) => weekBarItem(w, w.netPaise))}
              format={(n) => formatINRCompact(n)}
              name="Money earned"
              meaning="Money received without GST, minus refunds paid, from Monday to Sunday."
            />
          </Card>
          <Card title="People who joined, by week" aside="placements">
            <Bars
              warm
              weekly
              items={ins.joinedByWeek.map((w) => weekBarItem(w, w.count))}
              format={(n) => String(n)}
              name="Joined"
              meaning="People who came to work on their first day, Monday to Sunday."
            />
          </Card>
          <Card title="People we have and people needed, by trade">
            <div className="ceo-sub" style={{ display: 'flex', gap: 14, marginBottom: 8 }}>
              <span>
                <i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: 'var(--cyan-raw)', marginRight: 5 }} />
                In pool (paid, free to match)
              </span>
              <span>
                <i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: 'var(--orange-raw)', marginRight: 5 }} />
                People needed (to fill now)
              </span>
            </div>
            {(() => {
              const max = Math.max(1, ...ins.supplyDemand.map((s) => Math.max(s.pool, s.open)));
              return ins.supplyDemand.map((s) => <SupplyDemandRow key={s.trade} row={s} max={max} short={ins.shortTrades.includes(s.trade)} />);
            })()}
            {ins.supplyDemand.length === 0 && <p className="ceo-sub">No candidates or openings yet.</p>}
            {ins.shortTrades.length > 0 && (
              <p style={{ color: 'var(--critical)', fontSize: 12 }}>Short on {ins.shortTrades.slice(0, 3).join(', ').toLowerCase()} — recruit more before new vacancies land.</p>
            )}
          </Card>
        </div>
      ) : null}

      {ins && (
        <div className="two-col">
          <Card title="Team performance today" aside={<Link to={to('C-Team')}>All staff →</Link>}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 18 }}>
              <div>
                <div className="eyebrow">Call agents · picked up / calls we made</div>
                {ins.team.callAgents.map((a) => (
                  <div className="row" key={a.id} style={{ alignItems: 'center' }}>
                    <div className="avatar" style={{ justifyContent: 'center', fontSize: 10, fontWeight: 700 }}>
                      {initials(a.name)}
                    </div>
                    <span style={{ flex: 1 }}>{a.name}</span>
                    <b>
                      {a.connects} / {a.calls}
                    </b>
                    <span className={`pill ${a.connectPercent >= 38 ? 'good' : 'warn'}`}>{a.connectPercent}%</span>
                  </div>
                ))}
                {ins.team.callAgents.length === 0 && <p className="ceo-sub">No calls yet today.</p>}
              </div>
              <div>
                <div className="eyebrow">Field agents · vacancies this week</div>
                {ins.team.fieldAgents.map((a) => (
                  <div className="row" key={a.id} style={{ alignItems: 'center' }}>
                    <div className="avatar" style={{ justifyContent: 'center', fontSize: 10, fontWeight: 700 }}>
                      {initials(a.name)}
                    </div>
                    <span style={{ flex: 1 }}>{a.name}</span>
                    <b>{a.vacancies}</b>
                    <span className="ceo-sub">{a.topArea ?? ''}</span>
                  </div>
                ))}
                {ins.team.fieldAgents.length === 0 && <p className="ceo-sub">No vacancies captured this week.</p>}
              </div>
            </div>
          </Card>
          <Card title="Vacancies to fill now, by area" aside={`${ins.openVacanciesTotal} total`}>
            {(() => {
              const max = Math.max(1, ...ins.openVacanciesByArea.map((a) => a.count));
              return ins.openVacanciesByArea.map((a) => (
                <HBar key={a.name} label={a.name} value={a.count} max={max} right={a.count} warm name="Open vacancies" meaning="Open vacancies in this area. One vacancy is one job at one business." />
              ));
            })()}
            {ins.openVacanciesByArea.length === 0 && <p className="ceo-sub">No vacancies to fill now.</p>}
          </Card>
        </div>
      )}

      <div className="two-col">
        <Card title="Pricing & policy in force" aside={ins ? <Link to={to('C-Pricing')}>{`Changed ${formatDateIST(ins.pricing.effectiveFrom)} · only you can edit · Edit →`}</Link> : undefined}>
          {ins ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10 }}>
              {[
                [formatINR(ins.pricing.activationFeePaise), `Job seeker fee · ${ins.pricing.guaranteeDays}-day guarantee`, 'var(--cyan-raw)'],
                [`${ins.pricing.placementFeePercent}% + ${ins.pricing.gstPercent}%`, 'Placement fee + GST', 'var(--royal)'],
                [`${ins.pricing.replacementWindowDays} / ${ins.pricing.replacementSearchDays} days`, 'Replacement / refund from', 'var(--gold-raw)'],
                [formatINR(ins.pricing.referralPayoutPaise), 'Referral payout on joining', 'var(--orange-raw)'],
                ...(ins.pricing.firstHireFeePaise !== undefined
                  ? [[formatINR(ins.pricing.firstHireFeePaise), `Business first hire · no guarantee · refunded if no one selected in ${ins.pricing.firstHireRefundDays ?? 15} days`, 'var(--good)']]
                  : []),
                ...(ins.pricing.noBypassPercent !== undefined
                  ? [[`${ins.pricing.noBypassPercent}%`, `No-bypass · of first month's salary, hired within ${ins.pricing.noBypassMonths ?? 12} months`, 'var(--red-raw)']]
                  : []),
              ].map(([value, text, color]) => (
                <div className="rule" key={text} style={{ borderLeftColor: color }}>
                  <div className="num-m">{value}</div>
                  <div className="ceo-sub">{text}</div>
                </div>
              ))}
            </div>
          ) : (
            <Skeleton height={60} />
          )}
        </Card>
        <Card
          title="System health"
          aside={health.data ? <span className={`pill ${health.data.status === 'healthy' ? 'good' : health.data.status === 'degraded' ? 'warn' : 'danger'}`}>{health.data.status === 'healthy' ? 'All running' : humanize(health.data.status)}</span> : undefined}
        >
          {health.isError ? (
            <ErrorState error={health.error} onRetry={() => void health.refetch()} compact />
          ) : health.data ? (
            <Link to={to('C-System')} className="ceo-health" style={{ textDecoration: 'none', color: 'var(--text)' }}>
              {health.data.components.map((c) => (
                <span key={c.name}>
                  <span className="dot" style={{ background: c.status === 'healthy' ? 'var(--good)' : c.status === 'degraded' ? 'var(--gold-raw)' : 'var(--red-raw)' }} />
                  {c.name}
                </span>
              ))}
            </Link>
          ) : (
            <Skeleton height={60} />
          )}
        </Card>
      </div>
    </div>
  );
}
