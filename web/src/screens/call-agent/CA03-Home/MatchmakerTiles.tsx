import { Link } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import type { HomeData } from '../_lib/api';

/**
 * The matchmaker's three numbers on Home (owner decision 12 Dec 2026): results waiting, results to chase now and
 * selections whose fee is unpaid. Counts only, no rupees; the whole page is the Matchmaker screen.
 */
export function MatchmakerTiles({ counts }: { counts: NonNullable<HomeData['matchmaker']> }) {
  const t = useT();
  const to = useScreenPath();
  return (
    <Link className="card" to={to('CA20-Matchmaker')} aria-label={t('mm.tiles.title')} data-testid="matchmaker-tiles" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', color: 'var(--ink)' }}>
      <div className="lbl">{t('mm.tiles.title')}</div>
      <span className="tag ta">{t('mm.count.waiting', { count: counts.resultsWaiting.count })}</span>
      <span className={`tag ${counts.resultsWaiting.chaseDueCount > 0 ? 'tr' : 'tn'}`}>{t('mm.count.chase', { count: counts.resultsWaiting.chaseDueCount })}</span>
      <span className="tag ta">{t('mm.count.unpaid', { count: counts.feeUnpaid.count })}</span>
      <span className={`tag ${counts.feeUnpaid.pastWindowCount > 0 ? 'tr' : 'tn'}`}>{t('mm.count.pastWindow', { count: counts.feeUnpaid.pastWindowCount })}</span>
    </Link>
  );
}
