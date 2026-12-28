/** Home section 4 "Businesses, vacancies and matching" (approved design). Right now, whatever days are chosen at the top. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../lib/api/client';
import { homeText as t } from '../../../../i18n/homeMatching';
import { CheckLine, HomeSection } from './HomeShell';
import { applyFilters, footerFor, isFiltered, noFilters, VacancyFilters } from './VacancyFilters';
import { GROUP_COLOURS, VacancyTable } from './VacancyTable';
import { fee, type GroupKey, type HomeVacancies } from './matchingTypes';
import type { HomeSectionProps } from './types';
import './matching.css';

function Tile({ colour, label, big, children }: { colour: string; label: string; big: number; children: React.ReactNode }) {
  return (
    <div className="h-tile" style={{ background: `linear-gradient(160deg, ${colour}12 0, #fff 45%)` }}>
      <div className="h-lab" style={{ color: colour }}>{label}</div>
      <div className="h-big" style={{ color: colour }}>{big}</div>
      {children}
    </div>
  );
}

const Row = ({ label, value, red, green }: { label: string; value: number; red?: boolean; green?: boolean }) => (
  <div className="h-row">
    <span className={red ? 'h-red' : green ? 'h-grn' : ''}>{label}</span>
    <b className={red ? 'h-red' : green ? 'h-grn' : ''}>{value}</b>
  </div>
);

function Tiles({ data }: { data: HomeVacancies }) {
  const { vacancies, ready, stuck, fit } = data.tiles;
  const price = fee(data.fees?.firstPaymentPaise);
  return (
    <div className="h-tiles">
      <Tile colour="#0b4fbf" label={t('s4.vacancies')} big={vacancies.count}>
        <div className="h-sub">{t('s4.peopleAll', { n: vacancies.people })}</div>
        <div className="hm-inner">
          {vacancies.byNeed.map((n) => <Row key={n.need} label={n.need === 1 ? t('s4.needOne') : t('s4.needMany', { n: n.need })} value={n.count} />)}
        </div>
        {vacancies.byNeed.length > 0 && (
          <CheckLine testId="s4-check-need">{`${vacancies.byNeed.map((n) => n.count).join(' + ')} = ${vacancies.count}`}</CheckLine>
        )}
      </Tile>
      <Tile colour="#0f7a3f" label={t('s4.ready')} big={ready.count}>
        <div className="h-sub">{t('s4.readySub', { n: ready.people })}</div>
        <div className="h-sub">{t('s4.readyWhy')}</div>
      </Tile>
      <Tile colour="#b91c1c" label={t('s4.stuck')} big={stuck.count}>
        <div className="h-sub">{t('s4.readySub', { n: stuck.people })}</div>
        <Row label={t('s4.notSigned')} value={stuck.notSigned.count} red />
        <div className="h-sub">
          {t('s4.notSignedSub', { n: stuck.notSigned.people })}
          {stuck.notSigned.paidNotSigned > 0 && t('s4.notSignedPaid', { n: stuck.notSigned.paidNotSigned, fee: fee(data.fees?.firstHirePaise) })}
        </div>
        <Row label={t('s4.notConfirmed')} value={stuck.notConfirmed.count} red />
        <div className="h-sub">{t('s4.notSignedSub', { n: stuck.notConfirmed.people })}</div>
        <CheckLine testId="s4-check-stuck">
          {t('s4.check.stuck', { a: stuck.notSigned.count, b: stuck.notConfirmed.count, c: stuck.count, ready: ready.count, total: vacancies.count })}
        </CheckLine>
      </Tile>
      <Tile colour="#6b3fd1" label={t('s4.fit')} big={fit.people}>
        <div className="h-sub">{t('s4.fitSub')}</div>
        <Row label={t('s4.fitPaid')} value={fit.paid} green />
        <Row label={t('s4.fitNotPaid')} value={fit.notPaid} red />
        <div className="h-sub">
          {t('s4.fitBook', { n: fit.canBookNow })}
          {fit.paidOnStuck > 0 && t('s4.fitStuck', { n: fit.paidOnStuck })}
        </div>
        {fit.notPaid > 0 && <div className="h-sub hm-b">{t('s4.fitDo', { n: fit.notPaid, fee: price })}</div>}
      </Tile>
    </div>
  );
}

function Chips({ data }: { data: HomeVacancies }) {
  const c = data.chips;
  const price = fee(data.fees?.firstHirePaise);
  const list: Array<[GroupKey, string, number]> = [
    ['paid', t('chip.paid', { fee: price }), c.paid],
    ['link', t('chip.link'), c.linkSentNotPaid],
    ['signed', t('chip.signed'), c.signedNotPaid],
    ['unsigned_vacancy', t('chip.unsignedVacancy'), c.notSignedHasVacancy],
    ['unsigned_none', t('chip.unsignedNone'), c.notSignedNoVacancy],
  ];
  return (
    <>
      <div className="hm-chips">
        {list.map(([group, label, n]) => (
          <span key={group} className="hm-chip">
            <i style={{ background: GROUP_COLOURS[group] }} aria-hidden="true" />
            {label} · {n}
          </span>
        ))}
      </div>
      <CheckLine testId="s4-check-chips">
        {t('chip.check', { a: c.paid, b: c.linkSentNotPaid, c: c.signedNotPaid, d: c.notSignedHasVacancy, e: c.notSignedNoVacancy, total: c.businesses, signed: c.signed })}
        {c.paidNotSignedNames.length > 0 && t('chip.paidNotSigned', { names: c.paidNotSignedNames.join(', ') })}
      </CheckLine>
    </>
  );
}

export function Section4Vacancies(_: HomeSectionProps) {
  const [filters, setFilters] = useState(noFilters);
  const query = useQuery({ queryKey: ['ceo-home', 'vacancies'], queryFn: () => api.get<HomeVacancies>('/ceo/home/vacancies') });
  const data = query.data;
  const rows = data ? applyFilters(data.businesses, filters) : [];
  return (
    <HomeSection n={4} title={t('s4.title')} description={t('s4.desc')}>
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
          <Tiles data={data} />
          <div className="h-card">
            <Chips data={data} />
            <VacancyFilters rows={data.businesses} filters={filters} onChange={setFilters} />
            <VacancyTable rows={rows} footer={isFiltered(filters) ? footerFor(rows) : data.footer} fees={data.fees} />
            <div className="hm-note">{t('s4.note', { fee: fee(data.fees?.firstHirePaise), turnDowns: data.turnDownLimit })}</div>
          </div>
        </>
      )}
    </HomeSection>
  );
}
