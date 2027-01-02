import { useContext, useEffect, useState } from 'react';
import { useInRouterContext, useLocation } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import { CALL_CREATED_EVENT } from '../lib/api/client';
import { PortalContext } from '../portals/PortalContext';
import { followCallResult, useCallResult } from './callResult';
import { usePhone } from './PhoneProvider';

/**
 * "Say first: This call is recorded" (our terms: people are told the call is recorded). Since 28 Dec 2026 pressing Call
 * leaves the agent on their page, so the reminder shows there by itself: from the moment the call is placed until it ends,
 * whether or not the browser phone is the one ringing. Call agent console only. It never takes a click.
 */
export function SayFirstReminder() {
  const portal = useContext(PortalContext);
  const inRouter = useInRouterContext();
  return portal?.key === 'call-agent' && inRouter ? <Reminder /> : null;
}

function Reminder() {
  const t = useT();
  const phone = usePhone();
  const { pathname } = useLocation();
  const [callId, setCallId] = useState<string | null>(null);
  useEffect(() => {
    const onCreated = (e: Event) => {
      const id = (e as CustomEvent<{ callRecordId?: string }>).detail?.callRecordId;
      if (!id) return;
      followCallResult(id);
      setCallId(id);
    };
    window.addEventListener(CALL_CREATED_EVENT, onCreated);
    return () => window.removeEventListener(CALL_CREATED_EVENT, onCreated);
  }, []);
  const result = useCallResult(callId);
  const state = phone?.state;
  const inCall = (state?.kind === 'ringing' && state.auto) || (state?.kind === 'live' && state.outgoing === true);
  const placed = result?.state === 'waiting' && phone?.endedCall?.callRecordId !== callId;
  if (!inCall && !placed) return null;
  // The call's own page and the Call tab's live panel already say it.
  if ((callId && pathname.endsWith(`/calls/${callId}`)) || (inCall && pathname === '/call-agent/call')) return null;
  return (
    <div className="lb-sayfirst" role="alert" data-testid="say-first">
      {t('phone.sayFirst')}
    </div>
  );
}
