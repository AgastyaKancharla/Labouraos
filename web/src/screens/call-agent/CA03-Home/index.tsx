import { Link } from 'react-router-dom';
import { sessionStore } from '../../../auth/session';
import { ErrorState } from '../../../components/ErrorState';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { formatLongDateIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { LeadsHomeCard } from '../../shared/LeadsToday/LeadsHomeCard';
import { DraftsChip } from '../_registration/DraftsChip';
import { QUEUE_HELP, QueueChip, type WorkQueue } from '../../shared/QueueChip';
import { CallRoutingPhoneCard } from '../_lib/CallRoutingPhoneCard';
import { useHome } from '../_lib/api';
import { MyQualityCard } from '../_quality/MyQualityCard';
import { useHomeExtra, type HomeExtra } from './api';
import { AppBox, CallBackBox, StuckBoxList, WhatsAppBox } from './DoNow';
import { MyDayTiles, WeekTargets } from './MyDay';
import './home.css';

/**
 * Call agent Home — owner-locked design of 28 Dec 2026: greeting and queue, four action cards, "Do now" (stuck
 * registrations, call back, app, WhatsApp), "My day" and "My week · targets". No rupee totals.
 */
const CARDS: Array<{ screen: string; icon: string; title: string; line: string; big?: boolean; count: (a: HomeExtra['added']) => number; verb: string }> = [
  { screen: 'CA08-Register', icon: '👤', title: 'Register a job seeker', line: 'Name, work, area, salary, then the consent link', big: true, count: (a) => a.jobSeekers, verb: 'registered' },
  { screen: 'CA13-BusinessLead', icon: '🏪', title: 'Register a business', line: 'Shop, owner and what staff they need', big: true, count: (a) => a.businesses, verb: 'registered' },
  { screen: 'CA09-AddVacancy', icon: '📋', title: 'Add a vacancy', line: 'For a business already with us', count: (a) => a.vacancies, verb: 'added' },
  { screen: 'CA15-RegisterReferral', icon: '🤝', title: 'Register a referral partner', line: 'Someone who sends us people', count: (a) => a.partners, verb: 'registered' },
];

function greeting(now: Date): string {
  const hour = Math.floor(((now.getTime() + 330 * 60 * 1000) / 3_600_000) % 24);
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export default function CallAgentHome() {
  const t = useT();
  const to = useScreenPath();
  const now = useNow(60_000);
  const home = useHome();
  const extra = useHomeExtra();
  const data = home.data;
  const firstName = sessionStore.get()?.staff.name?.trim().split(/\s+/)[0] ?? '';

  return (
    <div className="lb-page lb-ca">
      <TopBar title={t('screen.CA03-Home')} titleHidden />

      <header>
        <h2 style={{ fontSize: 26, fontWeight: 900, margin: 0 }}>
          {greeting(now)}
          {firstName ? `, ${firstName}` : ''}
        </h2>
        <div className="sub" data-testid="home-date">{formatLongDateIST(now.toISOString())}</div>
        {data?.workQueue && (
          <div className="lb-ca-small" data-testid="home-queue">
            Your queue: <QueueChip queue={data.workQueue} label={false} /> {QUEUE_HELP[data.workQueue as WorkQueue] ?? ''}
          </div>
        )}
      </header>
      {data && !data.canCall && (
        <div className="warn" role="status">
          {t('ca.blocked.not_available')} <Link to={to('CA14b-AttendanceActive')}>{t('ca.goAttendance')}</Link>
        </div>
      )}
      {data?.callRoutingPhoneSet === false && <CallRoutingPhoneCard isSet={false} onSaved={() => void home.refetch()} />}
      {home.error && <ErrorState error={home.error} onRetry={() => void home.refetch()} />}

      <DraftsChip />

      <nav className="lb-h-actions" aria-label="Register and add">
        {CARDS.map((c) => (
          <Link key={c.screen} className={`lb-h-act${c.big ? ' lb-h-act--big' : ''}`} to={to(c.screen)}>
            <span className="lb-h-act__icon" aria-hidden="true">{c.icon}</span>
            <span className="lb-h-act__text">
              <b>{c.title}</b>
              <span>{c.line}</span>
              <span style={{ fontWeight: 700 }}>
                Today: {extra.data ? c.count(extra.data.added) : '—'} {c.verb}
              </span>
            </span>
          </Link>
        ))}
      </nav>

      <div className="lb-h-head">
        <h2 className="h2">Do now</h2>
        <span className="sub">A live call always comes first · between calls, work left to right</span>
      </div>
      <div className="lb-h-grid">
        <StuckBoxList />
        <CallBackBox data={data} given={extra.data?.given} />
        <AppBox data={data} extra={extra.data} />
        <WhatsAppBox data={data} chats={extra.data?.chats} />
      </div>

      <MyDayTiles />
      <WeekTargets />

      <LeadsHomeCard />
      <MyQualityCard />
      {/* Set: a small card at the end to change it (not set: the warning card at the top). */}
      {data?.callRoutingPhoneSet === true && <CallRoutingPhoneCard isSet onSaved={() => void home.refetch()} />}
    </div>
  );
}
