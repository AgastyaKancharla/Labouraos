import { Link } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { salaryRange } from '../_lib/format';
import type { ChatVacancy, Thread } from './api';

/**
 * Owner, 22 Dec 2026: "on top I want you to mention if they have vacancies open, what vacancy, how much salary they are
 * paying". One line per vacancy under the name of a business's chat: the job, how many people, the pay, and whether it is
 * open yet. Seniors open the vacancy from it. A business with none says so.
 */
export function ChatVacancies({ thread: c }: { thread: Thread }) {
  const t = useT();
  const to = useScreenPath();
  const portal = usePortal();
  if (c.person?.type !== 'business' || !Array.isArray(c.vacancies)) return null;
  if (c.vacancies.length === 0) return <div className="wa-vacancies sub" data-testid="chat-vacancies">{t('wa.vac.none')}</div>;
  const canOpen = portal.screens.some((s) => s.id === 'C-Vacancy');
  const pay = (v: ChatVacancy) => {
    const low = v.salaryMinPaise ?? v.salaryMaxPaise;
    if (low === null) return t('wa.vac.noSalary');
    return `${salaryRange(low, v.salaryMaxPaise ?? low)} ${t(v.salaryPeriod === 'daily' ? 'wa.vac.perDay' : 'wa.vac.perMonth')}`;
  };
  const line = (v: ChatVacancy) => `${v.headcount} ${v.tradeSkill} · ${pay(v)}`;
  return (
    <ul className="wa-vacancies" data-testid="chat-vacancies" aria-label={t('wa.vac.title')}>
      {c.vacancies.map((v) => (
        <li key={v.id}>
          {canOpen ? <Link to={to('C-Vacancy', { id: v.id })}>{line(v)}</Link> : <span>{line(v)}</span>}{' '}
          <span className={`tag ${v.status === 'open' ? 'tg' : 'ta'}`}>{t(v.status === 'open' ? 'wa.vac.open' : 'wa.vac.notOpen')}</span>
        </li>
      ))}
    </ul>
  );
}
