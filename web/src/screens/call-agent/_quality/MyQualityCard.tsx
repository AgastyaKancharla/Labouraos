import { Link } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import { useQualitySummary } from './api';

/**
 * The Home card (GET /me/quality?summary=1): this week's average and what needs him. It stays hidden until the agent
 * has a review, and on any error (Home never breaks because of it).
 */
export function MyQualityCard() {
  const t = useT();
  const to = useScreenPath();
  const q = useQualitySummary();
  const s = q.data;
  if (!s) return null;
  const total = s.counts.new + s.counts.read + s.counts.under_review + s.counts.final;
  if (total === 0 && s.week.count === 0) return null;
  const parts = [
    s.week.count > 0 ? t('mq.home.line', { average: s.week.average ?? '—', count: s.week.count }) : t('mq.home.lineNone'),
    s.newCount > 0 ? t('mq.home.new', { count: s.newCount }) : null,
    s.unreadMessages > 0 ? t('mq.home.unread', { count: s.unreadMessages }) : null,
    s.needsAttention > 0 ? t('mq.home.needsRead', { count: s.needsAttention }) : null,
  ].filter(Boolean);
  return (
    <Link className="card lb-mq-homecard" to={to('CA-MyQuality')} data-testid="my-quality-card" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
      <div className="lbl">{t('mq.home.title')}</div>
      <div className="nm">{parts.join(' · ')}</div>
      <span className="sub">{t('mq.home.open')} →</span>
    </Link>
  );
}
