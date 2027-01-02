import type { UseQueryResult } from '@tanstack/react-query';
import { inyoraTab as w } from '../../../i18n/inyora';
import { fill, fmt, type InyoraPersonRow, type InyoraReport, type PaymentCard } from './data';

type PaymentsQuery = UseQueryResult<{ toCheck: PaymentCard[]; decided: PaymentCard[] }>;
type TeamQuery = UseQueryResult<{ count: number; people: InyoraPersonRow[] }>;

/** The first look: is she working, what does she cost, and what needs him. Shown above all three parts of the page. */
export function Hero({ report, payments, team, onSettings, onTeam, onPayments }: {
  report: InyoraReport;
  payments: PaymentsQuery;
  team: TeamQuery;
  onSettings: () => void;
  onTeam: () => void;
  onPayments: () => void;
}) {
  const { mode } = report.switches;
  const used = report.stopsAtUsd > 0 ? Math.min(100, (report.spentUsd / report.stopsAtUsd) * 100) : 0;
  const outOfMoney = report.stopsAtUsd > 0 && report.spentUsd >= report.stopsAtUsd;
  const stopped = outOfMoney && mode !== 'off';
  const toCheck = payments.data?.toCheck.length;
  const waiting = team.data?.count;
  const needs = (n: number | undefined, failed: boolean) => (n !== undefined ? fmt(n) : failed ? w.couldNotLoad : '…');
  return (
    <section className="panel iny-hero" aria-label={w.title} data-testid="inyora-hero">
      <div className="iny-hero__state">
        <p className={stopped || mode === 'off' ? 'iny-lead iny-bad' : 'iny-lead'}>{stopped ? w.limitReached : (w.statusLine[mode] ?? w.statusUnknown)}</p>
        <button type="button" className="ceo-linkbtn" onClick={onSettings}>
          {w.changeInSettings}
        </button>
        <div className="iny-money">
          <div className="iny-money__row">
            <span>{w.money}</span>
            <strong data-testid="inyora-spent">{`$${report.spentUsd.toFixed(2)} of $${report.stopsAtUsd}`}</strong>
          </div>
          <div className="track" role="img" aria-label={fill(w.moneyMeter, { spent: report.spentUsd.toFixed(2), limit: report.stopsAtUsd })}>
            <div className={used >= 80 ? 'fill warm' : 'fill iny-fill'} style={{ width: `${used}%` }} />
          </div>
          <div className="iny-money__row">
            <span>{w.spentToday}</span>
            <strong data-testid="inyora-today">{`$${report.spentTodayUsd.toFixed(2)}`}</strong>
          </div>
          <span className="ceo-counts">{fill(w.moneyNote, { limit: report.stopsAtUsd })}</span>
        </div>
      </div>
      <div className="iny-hero__needs">
        <h2 className="h2">{w.needsYou}</h2>
        {toCheck === 0 && waiting === 0 ? (
          <p className="iny-clear">{w.nothing}</p>
        ) : (
          <>
            <button type="button" className={toCheck ? 'iny-need iny-need--now' : 'iny-need'} data-testid="inyora-need-payments" onClick={onPayments}>
              <span>{w.needsPayments}</span>
              <strong>{needs(toCheck, payments.isError)}</strong>
            </button>
            <button type="button" className={waiting ? 'iny-need iny-need--now' : 'iny-need'} data-testid="inyora-need-team" onClick={onTeam}>
              <span>{w.needsTeam}</span>
              <strong>{needs(waiting, team.isError)}</strong>
            </button>
          </>
        )}
      </div>
    </section>
  );
}
