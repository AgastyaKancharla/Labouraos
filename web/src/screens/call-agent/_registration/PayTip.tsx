import { useT } from '../../../i18n/I18nProvider';
import { formatINR } from '../../../lib/format/money';
import type { Trade } from './api';

/**
 * The pay tip beside the expected salary (owner, 20 Dec 2026: "yesterday they onboarded a cleaner for 30 to 40,000 …
 * when they select electrician, that tip should come there … experience, fresher, that price").
 *
 * Shows what Bengaluru pays a fresher and an experienced person in the chosen trade (the CEO keeps these on Pricing &
 * policy → Trades), the row that fits the person's years in bold (owner, 21 Dec 2026: no legal-minimum line), the trade's own
 * tip, and a plain warning when the amount typed is far from it. Shown only; nothing here blocks a save.
 */
export type PayTipMode = 'job_seeker' | 'vacancy';

export function hasPayTip(trade: Trade | undefined): trade is Trade & { fresherMinPaise: number; fresherMaxPaise: number; experiencedMinPaise: number; experiencedMaxPaise: number } {
  return Boolean(trade && trade.fresherMinPaise && trade.fresherMaxPaise && trade.experiencedMinPaise && trade.experiencedMaxPaise);
}

/** Which band a person with these years falls in; null years = unknown (both shown the same). */
export function payBand(trade: Trade, years: number | null): 'fresher' | 'experienced' | null {
  if (years === null) return null;
  return years >= (trade.experiencedFromYears ?? 2) ? 'experienced' : 'fresher';
}

/** The warning line, or null. Monthly amounts only (daily pay is not compared). */
export function payTipWarning(
  trade: Trade,
  { years, amountPaise, period, mode }: { years: number | null; amountPaise: number | null; period: 'monthly' | 'daily'; mode: PayTipMode },
): string | null {
  if (!hasPayTip(trade) || amountPaise === null || amountPaise <= 0 || period !== 'monthly') return null;
  const band = payBand(trade, years);
  const amount = formatINR(amountPaise);
  if (mode === 'job_seeker') {
    if (amountPaise > trade.experiencedMaxPaise) {
      return `Asking ${amount} a month: even an experienced ${trade.name.toLowerCase()} in Bengaluru usually gets at most ${formatINR(trade.experiencedMaxPaise)}. Very few jobs will match. Ask them to lower it.`;
    }
    if (band === 'fresher' && amountPaise > trade.fresherMaxPaise) {
      return `Asking ${amount} a month, but a fresher usually gets ${formatINR(trade.fresherMinPaise)}–${formatINR(trade.fresherMaxPaise)}. ${formatINR(trade.experiencedMinPaise)} and above is pay for ${trade.experiencedFromYears ?? 2}+ years.`;
    }
    return null;
  }
  // A vacancy: the business offers below what people in this trade get.
  if (amountPaise < trade.fresherMinPaise) {
    return `${amount} a month is below what Bengaluru pays even a fresher ${trade.name.toLowerCase()} (${formatINR(trade.fresherMinPaise)}–${formatINR(trade.fresherMaxPaise)}). Few people will come. Tell the owner.`;
  }
  return null;
}

export function PayTip({
  trade,
  years = null,
  amountPaise = null,
  period = 'monthly',
  mode = 'job_seeker',
}: {
  trade: Trade | undefined;
  years?: number | null;
  amountPaise?: number | null;
  period?: 'monthly' | 'daily';
  mode?: PayTipMode;
}) {
  if (!hasPayTip(trade)) return null;
  const band = payBand(trade, years);
  const from = trade.experiencedFromYears ?? 2;
  const warning = payTipWarning(trade, { years, amountPaise, period, mode });
  const row = (key: 'fresher' | 'experienced', label: string, min: number, max: number) => (
    <li className={band === key ? 'lb-paytip__row is-his' : 'lb-paytip__row'} data-testid={`paytip-${key}`}>
      <span>{label}</span>
      <strong>
        {formatINR(min)}–{formatINR(max)} a month
      </strong>
      {band === key && <span className="lb-paytip__his">{mode === 'job_seeker' ? '← this person' : '← this job'}</span>}
    </li>
  );
  return (
    <div className="lb-paytip reg-full" role="note" aria-label={`Pay tip for ${trade.name}`} data-testid="pay-tip">
      <div className="lb-paytip__head">💡 Pay tip: {trade.name} in Bengaluru</div>
      <ul className="lb-paytip__rows">
        {row('fresher', `Fresher (under ${from} ${from === 1 ? 'year' : 'years'})`, trade.fresherMinPaise, trade.fresherMaxPaise)}
        {row('experienced', `Experienced (${from}+ years)`, trade.experiencedMinPaise, trade.experiencedMaxPaise)}
      </ul>
      {trade.payTip && <div className="lb-paytip__tip">{trade.payTip}</div>}
      {period === 'daily' && <div className="lb-paytip__tip">These are monthly figures; about 26 working days make a month.</div>}
      {warning && (
        <div className="lb-paytip__warn" role="alert">
          ⚠ {warning}
        </div>
      )}
    </div>
  );
}

/**
 * The salary tip under the minimum and maximum fields (owner, 26 Dec 2026, text only). Matching compares his minimum with the
 * job's top pay, so a wide gap between the two shows him more jobs. The example uses the chosen trade's own figures when they are
 * known and the pay is monthly (his usual experienced pay, then ₹3,000 lower to ₹2,000 higher); otherwise the driver example.
 * Nothing here changes matching or validation.
 */
export function salaryTipExample(trade: Trade | undefined, period: 'monthly' | 'daily'): { trade: string | null; same: number; lo: number; hi: number } {
  if (period === 'monthly' && hasPayTip(trade)) {
    const same = Math.round(trade.experiencedMinPaise / 100_000) * 100_000;
    if (same - 300_000 > 0) return { trade: trade.name, same, lo: same - 300_000, hi: same + 200_000 };
  }
  return { trade: null, same: 1_800_000, lo: 1_500_000, hi: 2_000_000 };
}

export function SalaryTip({ trade, period = 'monthly' }: { trade?: Trade; period?: 'monthly' | 'daily' }) {
  const t = useT();
  const eg = salaryTipExample(trade, period);
  const vars = {
    trade: eg.trade ?? '',
    same: formatINR(eg.same),
    lo: formatINR(eg.lo),
    hi: formatINR(eg.hi),
    l1: formatINR(eg.lo),
    l2: formatINR(eg.lo + 100_000),
    l3: formatINR(eg.lo + 200_000),
  };
  return (
    <div className="lb-paytip lb-salarytip reg-full" role="note" aria-label="Minimum and maximum salary" data-testid="salary-tip">
      <p className="lb-salarytip__rule">
        <strong>{t('reg.salaryTip.minWord')}</strong>
        {t('reg.salaryTip.minRest')} <strong>{t('reg.salaryTip.maxWord')}</strong>
        {t('reg.salaryTip.maxRest')}
      </p>
      <p className="lb-salarytip__eg" data-testid="salary-tip-example">
        {t(eg.trade ? 'reg.salaryTip.exampleTrade' : 'reg.salaryTip.exampleDriver', vars)}
      </p>
    </div>
  );
}
