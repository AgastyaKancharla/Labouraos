import './console.css';
import '../../../phone/phone.css';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useT } from '../../../i18n/I18nProvider';
import { useLiveEvent } from '../../../lib/live/liveChannel';
import { usePortal } from '../../../portals/PortalContext';
import { screenPath } from '../../../portals';
import { usePhone } from '../../../phone/PhoneProvider';
import { useDraggable } from '../../../phone/useDraggable';

interface IncomingEvent {
  /** Null while the call is only ringing (TeleCMI's live event): the bar shows who it is, there is no card to open yet. */
  callbackTaskId: string | null;
  known: boolean;
  name: string | null;
  code: string | null;
  maskedPhone: string;
}

/**
 * Mounted once in the call agent console (AppShell). When the server says a
 * call is ringing for this agent (live channel `incoming_call`), a pop-up
 * shows who it is on whatever screen is open — without throwing away a
 * half-filled form — with one tap to the full incoming-call card.
 */
export function IncomingCallWatcher() {
  const t = useT();
  const portal = usePortal();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const phone = usePhone();
  const [call, setCall] = useState<IncomingEvent | null>(null);
  // Owner, 28 Dec 2026: drag it anywhere, or make it a pill; it must never sit on something the agent needs.
  const drag = useDraggable('lb-incoming-position');
  const [minimised, setMinimised] = useState(false);
  useLiveEvent<IncomingEvent>('incoming_call', (data) => {
    // A ring with no callback task has no card to open: only the phone bar says who it is.
    if (data.callbackTaskId) {
      // Another caller opens the card again; a repeat of the same ring leaves it as the agent left it.
      if (data.callbackTaskId !== call?.callbackTaskId) setMinimised(false);
      setCall(data);
    }
    // The phone bar and the in-call buttons know who is ringing (name, code and last 4 digits only).
    phone?.actions.noteIncoming({ callbackTaskId: data.callbackTaskId, known: data.known, name: data.name, code: data.code, maskedPhone: data.maskedPhone });
    void qc.invalidateQueries({ queryKey: ['call-work', 'home'] });
  });
  if (!call) return null;
  const open = () => {
    if (!call.callbackTaskId) return;
    const id = call.known ? 'CA17-IncomingCall' : 'CA17b-UnknownCaller';
    navigate(`${screenPath(portal, id)}?task=${encodeURIComponent(call.callbackTaskId)}`);
    setCall(null);
  };
  const title = call.known ? t('ca.pop.incoming', { name: call.name ?? '' }) : t('ca.pop.unknown');
  return (
    <div
      ref={drag.ref}
      style={drag.style}
      onPointerDown={drag.onPointerDown}
      className={`lb-ca-popup${minimised ? ' lb-ca-popup--pill' : ''}`}
      role="alertdialog"
      aria-live="assertive"
      aria-labelledby="ca-popup-title"
      data-testid="incoming-popup"
    >
      <div className="lb-ca-popup__head">
        <span className="lb-phone__grip" title={t('phone.drag')} aria-label={t('phone.drag')} role="button" tabIndex={0} onKeyDown={drag.onKeyDown}>
          ⠿
        </span>
        <div id="ca-popup-title" className="nm">
          ☎ {title}
        </div>
        <button
          type="button"
          className="lb-phone__size"
          onClick={() => setMinimised(!minimised)}
          title={minimised ? t('phone.restore') : t('phone.minimise')}
          aria-label={minimised ? t('phone.restore') : t('phone.minimise')}
        >
          {minimised ? '▢' : '–'}
        </button>
      </div>
      {!minimised && (
        <>
          <div className="sub">{[call.code, call.maskedPhone].filter(Boolean).join(' · ')}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="btn bg lb-btn" onClick={open} autoFocus>
              {t('ca.pop.open')}
            </button>
            <button type="button" className="btn bs lb-btn" onClick={() => setCall(null)}>
              {t('ca.in.dismiss')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
