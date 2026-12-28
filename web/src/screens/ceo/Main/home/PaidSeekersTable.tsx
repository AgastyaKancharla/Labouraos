/** The paid job seekers waiting for an interview, soonest refund first (approved design). */
import { Link } from 'react-router-dom';
import { homeText as t } from '../../../../i18n/homeMatching';
import { useScreenPath } from '../../../../portals/PortalContext';
import { CheckLine, ScrollBox } from './HomeShell';
import { day, fee, type HomeInterviews } from './matchingTypes';

const colour = (left: number) => (left > 20 ? '#16a34a' : left > 10 ? '#f59e0b' : '#dc2626');

type Seeker = HomeInterviews['seekers'][number];

function nextStep(s: Seeker): string {
  const v = s.vacancies.first;
  const step = t(`s5.next.${s.next}`, { business: v?.businessName ?? '' });
  return v?.outside && s.next !== 'booked' ? `${t('s5.next.outside', { city: v.city })}${step}` : step;
}

export function PaidSeekersTable({ data }: { data: HomeInterviews }) {
  const to = useScreenPath();
  const price = fee(data.fees?.firstPaymentPaise);
  const days = data.waiting.seekers.days;
  const f = data.footer;
  const headers = [
    t('s5.col.seeker'), t('s5.col.work'), t('s5.col.area'), t('s5.col.paidOn'), t('s5.col.clock'), t('s5.col.days', { days }),
    t('s5.col.back', { fee: price }), t('s5.col.vacancies'), t('s5.col.interviews'), t('s5.col.next'),
  ];
  const range = f.endsFrom ? `${day(f.endsFrom)} – ${day(f.endsTo!)}` : '–';
  return (
    <div className="h-card">
      <div>
        <div className="hm-name">{t('s5.tableTitle', { fee: price, days })}</div>
        <div className="h-sub">{t('s5.tableSub')}</div>
      </div>
      <ScrollBox height={420} label={t('s5.tableTitle', { fee: price, days })} testId="s5-table">
        <table className="hm-table hm-table--seekers">
          <thead>
            <tr>{headers.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
          </thead>
          <tbody>
            {data.seekers.map((s) => {
              const v = s.vacancies.first;
              return (
                <tr key={s.id} data-testid={`seeker-${s.code}`}>
                  <td>
                    <Link className="hm-b" to={to('C-JobSeeker', { id: s.id })}>{s.name}</Link>
                    <div className="h-sub">{s.code}</div>
                  </td>
                  <td>{s.trade ?? '–'}</td>
                  <td>{s.area}</td>
                  <td>{day(s.paidAt)}</td>
                  <td>{day(s.clockStartedAt)}</td>
                  <td>
                    <b style={{ color: colour(s.daysLeft) }}>{t('s5.daysLeft', { n: s.daysLeft })}</b>{' '}
                    <span className="h-sub">{t('s5.dayOf', { day: s.day, days: s.days })}</span>
                    <div className="hm-meter" aria-hidden="true">
                      <i style={{ width: `${Math.min(100, Math.round((s.daysLeft / s.days) * 100))}%`, background: colour(s.daysLeft) }} />
                    </div>
                  </td>
                  <td className="hm-b">{day(s.endsOn)}</td>
                  <td>
                    <b className={v ? 'hm-green' : 'hm-red'}>{s.vacancies.count}</b>
                    {v ? (
                      <div className="h-sub">{`${v.title} ${v.code} · ${t(`s5.vacancyState.${v.state}`)}`}</div>
                    ) : (
                      <div className="h-sub hm-red">{t('s5.noWork')}</div>
                    )}
                  </td>
                  <td>{s.interviews}</td>
                  <td className="hm-b">{nextStep(s)}</td>
                </tr>
              );
            })}
            {!data.seekers.length && <tr><td colSpan={10}>{t('s5.empty')}</td></tr>}
          </tbody>
          <tfoot>
            <tr className="hm-foot" data-testid="s5-footer">
              <td>{t('s5.footCount', { n: f.count, amount: data.fees ? fee(f.paidPaise) : '–' })}</td>
              <td colSpan={5} />
              <td>{range}</td>
              <td>{t('s5.footVacancies', { a: f.withVacancy, b: f.withNone })}</td>
              <td>{f.interviews}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </ScrollBox>
      <CheckLine testId="s5-check-seekers">{t('s5.tableCheck', { a: f.withNone, b: f.withVacancy, n: f.count, fee: price })}</CheckLine>
    </div>
  );
}
