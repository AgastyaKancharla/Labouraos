import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import { useWhatsAppAlerts } from './WhatsAppAlerts';
import './whatsappAlerts.css';

const DISMISS_KEY = 'laboura.whatsapp.alertsBannerDismissed';

function dismissedBefore(): boolean {
  try {
    return window.sessionStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * The strip at the top of the console: "Turn on WhatsApp alerts" while the browser has not been asked,
 * how to allow them when it was refused, and (on the WhatsApp screen only) the Sound on/off switch.
 * Renders nothing for roles without alerts.
 */
export function WhatsAppAlertsBar() {
  const t = useT();
  const alerts = useWhatsAppAlerts();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(dismissedBefore);
  if (!alerts) return null;

  const onWhatsApp = /\/whatsapp\/?$/.test(pathname);
  const showAsk = alerts.permission === 'default' && !dismissed;
  const showDenied = alerts.permission === 'denied' && onWhatsApp && !dismissed;
  if (!showAsk && !showDenied && !onWhatsApp) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Not remembered across reloads; fine.
    }
  };

  return (
    <div className="wa-alerts-bar" data-testid="wa-alerts-bar">
      {showAsk && (
        <div className="wa-alerts-bar__note" role="status">
          <span>{t('wa.alert.ask')}</span>
          <button type="button" className="btn btn-sm" onClick={() => void alerts.requestPermission()}>
            {t('wa.alert.turnOn')}
          </button>
          <button type="button" className="wa-alerts-bar__x" onClick={dismiss} aria-label={t('common.close')}>
            ×
          </button>
        </div>
      )}
      {showDenied && (
        <div className="wa-alerts-bar__note" role="status">
          <span>{t('wa.alert.denied')}</span>
          <button type="button" className="wa-alerts-bar__x" onClick={dismiss} aria-label={t('common.close')}>
            ×
          </button>
        </div>
      )}
      {onWhatsApp && (
        <label className="wa-alerts-bar__sound">
          <input type="checkbox" checked={alerts.soundOn} onChange={(e) => alerts.setSoundOn(e.target.checked)} />
          {alerts.soundOn ? t('wa.alert.soundOn') : t('wa.alert.soundOff')}
        </label>
      )}
    </div>
  );
}
