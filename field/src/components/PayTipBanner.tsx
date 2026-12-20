import type { Trade } from '../api/endpoints/registration';
import { hasPayTip, payTipLines, payTipWarning, type PayTipMode } from '../lib/payTip';
import { Banner } from './Banner';

/** Pay tip under the trade (owner, 20 Dec 2026). Nothing when the trade has no figures. */
export function PayTipBanner({
  trade,
  years = null,
  amountPaise = null,
  period = 'monthly',
  mode,
  testID = 'pay-tip',
}: {
  trade: Trade | undefined;
  years?: number | null;
  amountPaise?: number | null;
  period?: 'monthly' | 'daily';
  mode: PayTipMode;
  testID?: string;
}) {
  if (!hasPayTip(trade)) return null;
  const warning = payTipWarning(trade, { years, amountPaise, period, mode });
  return (
    <>
      <Banner tone="info" title={`Pay tip: ${trade.name} in Bengaluru`} message={payTipLines(trade, years, mode).join('\n')} testID={testID} />
      {warning ? <Banner tone="warn" message={warning} testID={`${testID}-warning`} /> : null}
    </>
  );
}
