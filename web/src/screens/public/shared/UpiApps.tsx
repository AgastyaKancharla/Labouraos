import { useMemo } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { detectUpiPlatform, UPI_APPS, upiAppLink, upiQuery, type UpiApp, type UpiPlatform } from './upiApps';

const LABEL: Record<UpiApp, MessageKey> = {
  phonepe: 'pub.upiApps.phonepe',
  gpay: 'pub.upiApps.gpay',
  paytm: 'pub.upiApps.paytm',
  bhim: 'pub.upiApps.bhim',
  other: 'pub.upiApps.other',
};

export interface ExtraMethod {
  kind: 'card' | 'netbanking';
  label: string;
  startUrl: string;
}

/**
 * Under the QR (21 Nov, rev 204): "Or pay with" PhonePe, Google Pay, Paytm,
 * BHIM and any other UPI app, each opening the app with Laboura's account, the
 * exact amount and the reference already filled. Phones only; on a laptop a
 * short note says to scan the QR. Card and netbanking show only when a bank
 * API offers them (`extraMethods`, empty today).
 * 16 Dec (owner): on a phone, one big "Pay ₹499" button comes first. It opens the phone's own list of UPI
 * apps (PhonePe, Google Pay, …) with everything filled; the buttons for each app stay under "Choose an app"
 * for phones that open the wrong app or none.
 */
export function UpiAppButtons({
  upiUri,
  onTap,
  extraMethods = [],
  platform,
}: {
  upiUri: string;
  /** After a tap (the page moves on to "Paid — confirming"). */
  onTap?: (app: UpiApp) => void;
  extraMethods?: ExtraMethod[];
  /** For tests; detected from the browser otherwise. */
  platform?: UpiPlatform;
}) {
  const t = useT();
  const where = useMemo(() => platform ?? detectUpiPlatform(), [platform]);
  const links = UPI_APPS.map((app) => ({ app, href: upiAppLink(app, upiUri, where) })).filter((l): l is { app: UpiApp; href: string } => l.href !== null);
  const extras = extraMethods.filter((m) => /^https:\/\//i.test(m.startUrl));
  if (links.length === 0) {
    return (
      <div className="lb-upi-apps lb-upi-apps--desktop" data-testid="upi-apps-desktop">
        <span className="sub">{t('pub.upiApps.desktopNote')}</span>
        {extras.map((m) => (
          <a key={m.kind} className="btn bs full" href={m.startUrl}>
            {m.label}
          </a>
        ))}
      </div>
    );
  }
  const query = upiQuery(upiUri);
  const amount = Number(new URLSearchParams(query ?? '').get('am') ?? '');
  const amountText = Number.isFinite(amount) && amount > 0 ? amount.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '';
  return (
    <div className="lb-upi-apps" data-testid="upi-apps">
      <a
        className="btn bp full lb-upi-pay"
        href={`upi://pay?${query}`}
        data-testid="upi-pay-now"
        onClick={() => onTap?.('other')}
      >
        {amountText ? t('pub.upiApps.payNow', { amount: amountText }) : t('pub.upiApps.payNowNoAmount')}
      </a>
      <span className="sub">{t('pub.upiApps.payNowHint')}</span>
      <details className="lb-upi-apps__more">
        <summary>{t('pub.upiApps.chooseApp')}</summary>
        <div className="lb-upi-apps__grid" role="group" aria-label={t('pub.upiApps.title')}>
          {links.map(({ app, href }) => (
            <a key={app} className={`btn ${app === 'other' ? 'bs' : 'bp'} lb-upi-app lb-upi-app--${app}`} href={href} data-app={app} onClick={() => onTap?.(app)}>
              {t(LABEL[app])}
            </a>
          ))}
        </div>
      </details>
      {extras.map((m) => (
        <a key={m.kind} className="btn bs full" href={m.startUrl}>
          {m.label}
        </a>
      ))}
    </div>
  );
}
