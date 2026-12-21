import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import { outcomeKeys } from '../ContactOutcome/api';
import type { LeadsReport } from './LeadsToday';

/** A small card on the call agent's Home: his own numbers today (chats, calls, % with an outcome, untouched, no reply 48h). */
export function LeadsHomeCard() {
  const t = useT();
  const to = useScreenPath();
  const mine = useQuery({ queryKey: outcomeKeys.mine, queryFn: () => api.get<LeadsReport['totals']>('/contact-outcomes/mine'), retry: false });
  const m = mine.data;
  if (!m) return null;
  return (
    <section className="card" aria-label={t('co.leads.home')} data-testid="leads-home-card">
      <h2 className="h2">{t('co.leads.home')}</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <span><strong>{m.chatsLanded}</strong> <span className="sub">{t('co.leads.chats')}</span></span>
        <span><strong>{m.callsAnswered}</strong> <span className="sub">{t('co.leads.calls')}</span></span>
        <span><strong>{m.outcomePercent === null ? '—' : `${m.outcomePercent}%`}</strong> <span className="sub">{t('co.leads.withOutcome')}</span></span>
        <span><strong>{m.untouched}</strong> <span className="sub">{t('co.leads.untouched')}</span></span>
        <span><strong>{m.noReply48h}</strong> <span className="sub">{t('co.leads.noReply')}</span></span>
      </div>
      <Link to={to('CO-LeadsToday')} className="sub">{t('co.leads.homeOpen')}</Link>
    </section>
  );
}
