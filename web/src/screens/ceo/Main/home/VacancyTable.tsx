/** One table: each business, then its vacancies under it (approved design). */
import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { homeText as t } from '../../../../i18n/homeMatching';
import { formatINR } from '../../../../lib/format/money';
import { useScreenPath } from '../../../../portals/PortalContext';
import { ScrollBox } from './HomeShell';
import { day, fee, type BusinessRow, type Footer, type GroupKey, type HomeFees, type VacancyRow } from './matchingTypes';

export const GROUP_COLOURS: Record<GroupKey, string> = { paid: '#16a34a', link: '#2563eb', signed: '#7c3aed', unsigned_vacancy: '#dc2626', unsigned_none: '#94a3b8' };

const HEADERS = ['col.business', 'col.status', 'col.payment', 'col.people', 'col.salary', 'col.openFor', 'col.pool', 'col.counts', 'col.next'] as const;

/** "₹13k", "₹12.5k", "₹600". */
function short(paise: number): string {
  return paise >= 100_000 ? `₹${Math.round(paise / 10_000) / 10}k` : formatINR(paise);
}

function salaryRange(v: VacancyRow): string {
  const all = [v.salaryMinPaise, v.salaryMaxPaise].filter((x): x is number => x !== null);
  if (!all.length) return '–';
  return [...new Set(all.map(short))].join('–');
}

const daysColour = (left: number) => (left <= 5 ? '#dc2626' : left <= 10 ? '#f59e0b' : '#16a34a');
const count = (c: { interviews: number; selected: number; joined: number }) => `${c.interviews} · ${c.selected} · ${c.joined}`;

function Payment({ b, fees }: { b: BusinessRow; fees: HomeFees | null }) {
  const hire = b.firstHire;
  const price = fee(hire.amountPaise && fees ? hire.amountPaise : undefined);
  if (hire.state === 'paid') {
    const clock = hire.clock;
    return (
      <>
        <div className="hm-b hm-green">{t('row.paidOn', { fee: price, date: day(hire.paidAt!) })}</div>
        {hire.enteredByHand && <div className="h-sub">{t('row.byHand')}</div>}
        {hire.refunded ? (
          <div className="h-sub hm-red">{t('row.refunded')}</div>
        ) : (
          <div className="h-sub">
            {t('row.covers')}
            {hire.covers.length
              ? hire.covers.map((c) => t('row.coversOne', { title: c.title, paid: c.paid, of: c.of })).join(', ')
              : <span className="hm-red">{t('row.coversNone')}</span>}
          </div>
        )}
        {clock && (
          <>
            <div>
              <b style={{ color: daysColour(clock.daysLeft) }}>{clock.daysLeft === 1 ? t('row.dayLeft') : t('row.daysLeft', { n: clock.daysLeft })}</b>
              {clock.goesBack && <span className="h-sub">{t('row.goesBack', { date: day(clock.endsOn) })}</span>}
            </div>
            <div className="hm-meter" aria-hidden="true">
              <i style={{ width: `${Math.min(100, Math.round((clock.daysLeft / clock.days) * 100))}%`, background: daysColour(clock.daysLeft) }} />
            </div>
          </>
        )}
      </>
    );
  }
  return (
    <>
      <div className="hm-b">{price}</div>
      {hire.state === 'link_sent' && (
        <>
          <div className="hm-blue">{t('row.linkSent', { date: day(hire.linkSentAt!) })}</div>
          {b.plan === 'guarantee' && fees && <div className="h-sub">{t('row.plan', { percent: fees.placementPercent })}</div>}
        </>
      )}
      {hire.state === 'not_paid' && <div className="hm-red">{t('row.notPaid')}</div>}
      {hire.state === 'at_selection' && fees && (
        <div className="h-sub">
          {t('row.atSelection', { percent: fees.placementPercent })}
          <br />
          {t('row.nothingNow')}
        </div>
      )}
    </>
  );
}

function businessNext(b: BusinessRow, fees: HomeFees | null): string {
  const n = b.next;
  const price = fee(fees?.firstHirePaise);
  const key = n.kind === 'no_vacancy_paid' && !n.date ? 'next.no_vacancy_paid_kept' : (`next.${n.kind}` as const);
  return t(key, { fee: price, date: n.date ? day(n.date) : '', title: n.title ?? '', paid: n.paid, of: n.of });
}

function BusinessLine({ b, fees, to }: { b: BusinessRow; fees: HomeFees | null; to: ReturnType<typeof useScreenPath> }) {
  return (
    <tr className="hm-biz" data-testid={`biz-${b.code}`}>
      <td className="hm-stripe" style={{ background: GROUP_COLOURS[b.group] }} />
      <td>
        <Link className="hm-name" to={to('C-Business', { id: b.id })}>{b.name}</Link>
        <div className="h-sub">
          {b.area} ·{' '}
          {b.canSend === 'no_vacancy'
            ? <b className="hm-red">{t('row.noVacancy')}</b>
            : t(b.vacancies.length === 1 ? 'row.vacancy' : 'row.vacancies', { n: b.vacancies.length })}
        </div>
        <div className="h-sub">{b.works.map((w) => `${w.title} ${w.people}`).join(' · ')}</div>
      </td>
      <td>
        <span className={`hm-pill ${b.signed ? 'hm-pill--g' : 'hm-pill--r'}`}>{t(b.signed ? 'row.signed' : 'row.notSigned')}</span>
        <div className="h-sub">{t('row.canSend')}</div>
        <span className={`hm-pill ${b.canSend === 'ready' ? 'hm-pill--g' : b.canSend === 'stuck' ? 'hm-pill--r' : 'hm-pill--n'}`}>
          {t(b.canSend === 'ready' ? 'row.READY' : b.canSend === 'stuck' ? 'row.STUCK' : 'row.NONE')}
        </span>
        {b.signed && b.canSend === 'stuck' && <div className="h-sub hm-red">{t('row.ownerNotConfirmed')}</div>}
      </td>
      <td><Payment b={b} fees={fees} /></td>
      <td className="hm-b">{b.vacancies.length ? b.vacancies.reduce((n, v) => n + v.people, 0) : '–'}</td>
      <td colSpan={3} />
      <td>{count(b.counts)}</td>
      <td className={`hm-b ${b.next.kind === 'no_vacancy_paid' ? 'hm-red' : ''}`}>{businessNext(b, fees)}</td>
    </tr>
  );
}

function VacancyLine({ b, v, fees, to }: { b: BusinessRow; v: VacancyRow; fees: HomeFees | null; to: ReturnType<typeof useScreenPath> }) {
  const reason = v.stuckReason === 'agreement_not_signed' ? 'row.agreementNotSigned' : 'row.ownerNotConfirmed';
  return (
    <tr className={v.paid > 0 ? 'hm-paidrow' : ''} data-testid={`vac-${v.code}`}>
      <td className="hm-stripe" style={{ background: `${GROUP_COLOURS[b.group]}55` }} />
      <td className="hm-vname">
        <span className="hm-arrow" aria-hidden="true">↳ </span>
        <Link className="hm-b" to={to('C-Vacancy', { id: v.id })}>{v.title}</Link>
        <div className="h-sub">{v.code}</div>
      </td>
      <td>
        <span className={`hm-pill ${v.state === 'ready' ? 'hm-pill--g' : 'hm-pill--r'}`}>{t(v.state === 'ready' ? 'row.READY' : 'row.STUCK')}</span>
        <div className={`h-sub ${v.state === 'ready' ? 'hm-green' : 'hm-red'}`}>{t(v.state === 'ready' ? 'row.signedConfirmed' : reason)}</div>
      </td>
      <td>
        {v.paid > 0 && <span className="hm-pill hm-pill--g">{t('row.paidPill', { n: v.paid })}</span>}
        {v.notPaid > 0 && <span className="hm-pill hm-pill--r">{t('row.notPaidPill', { n: v.notPaid })}</span>}
        {v.notPaid > 0 && fees && <div className="h-sub">{t('row.laterPercent', { percent: fees.placementPercent })}</div>}
      </td>
      <td className="hm-b">{v.people}</td>
      <td>
        {salaryRange(v)}
        {v.salaryPeriod && <div className="h-sub">{t(v.salaryPeriod === 'daily' ? 'row.day' : 'row.month')}</div>}
      </td>
      <td className={`hm-b ${v.openDays >= 7 ? 'hm-red' : v.openDays >= 3 ? 'hm-amber' : ''}`}>
        {v.openDays === 1 ? t('row.oneDay') : t('row.days', { n: v.openDays })}
      </td>
      <td>
        <b className={v.pool.sameWork === 0 ? 'hm-red' : ''}>{v.pool.sameWork}</b>
        <div className="h-sub">{v.pool.sameWork === 0 ? t('row.poolNobody') : t('row.poolPaid', { n: v.pool.paid })}</div>
      </td>
      <td>{count(v.counts)}</td>
      <td className="hm-b">{t(`vnext.${v.next.kind}`, { n: v.next.count, fee: fee(fees?.firstPaymentPaise) })}</td>
    </tr>
  );
}

export function VacancyTable({ rows, footer, fees }: { rows: BusinessRow[]; footer: Footer; fees: HomeFees | null }) {
  const to = useScreenPath();
  return (
    <ScrollBox height={620} label={t('s4.title')} testId="s4-table">
      <table className="hm-table">
        <thead>
          <tr>
            <th aria-hidden="true" />
            {HEADERS.map((key) => <th key={key} scope="col">{t(key)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <Fragment key={b.id}>
              <BusinessLine b={b} fees={fees} to={to} />
              {b.vacancies.map((v) => <VacancyLine key={v.id} b={b} v={v} fees={fees} to={to} />)}
            </Fragment>
          ))}
          {!rows.length && (
            <tr><td colSpan={10}>{t('s4.empty')}</td></tr>
          )}
        </tbody>
        <tfoot>
          <tr className="hm-foot" data-testid="s4-footer">
            <td />
            <td>{t('foot.businesses', { b: footer.businesses, v: footer.vacancies })}</td>
            <td>{t('foot.signed', { n: footer.signed, total: footer.businesses })}</td>
            <td>
              {t('foot.paid', { n: footer.paidBusinesses })}
              {fees && ` · ${formatINR(footer.paidPaise)}`}
              <div>
                <span className="hm-pill hm-pill--g">{t('row.paidPill', { n: footer.paidPeople })}</span>
                <span className="hm-pill hm-pill--r">{t('row.notPaidPill', { n: footer.notPaidPeople })}</span>
              </div>
              <div className="h-sub">{t('foot.peoplePaidFor')}</div>
            </td>
            <td>{footer.people}</td>
            <td colSpan={3}>
              {footer.refundFrom && t('foot.refunds', { from: day(footer.refundFrom), to: day(footer.refundTo!) })}
              {t('foot.canSend', { ready: footer.ready, stuck: footer.stuck, none: footer.noVacancy })}
              <div className="h-sub" data-testid="s4-check-footer">{t('foot.check', { ready: footer.ready, stuck: footer.stuck, none: footer.noVacancy, total: footer.businesses })}</div>
            </td>
            <td>{count(footer)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </ScrollBox>
  );
}
