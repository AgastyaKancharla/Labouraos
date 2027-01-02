import { useEffect, useState } from 'react';
import { useT } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/en';
import { isApiError } from '../lib/api/errors';
import { formatTimeIST } from '../lib/format/date';
import { WhenSmsCodes } from '../lib/api/serverFeatures';
import { Button } from './Button';

/**
 * The two send buttons wherever a call agent, field agent or Finance sends a
 * person a link (Master Guide rev 211): a primary "Send on WhatsApp" (WhatsApp
 * first; the server sends the SMS by itself if WhatsApp cannot take it or it is
 * not delivered within an hour) and a small "Send by SMS" (hidden while SMS is
 * off on the server). The line under them says which channel actually carried it
 * (`sentBy` in the answer), or why nothing went (`notSentReason`). Team Lead,
 * Manager and CEO screens never show these (the server refuses them too).
 */
export type SendChannel = 'whatsapp' | 'sms';
export type SentBy = 'whatsapp' | 'sms' | null;

/** The channel a send route answered with (`sentBy`), or 'unknown' when it did not say. */
export function sentByOf(res: unknown): SentBy | 'unknown' {
  if (!res || typeof res !== 'object' || !('sentBy' in res)) return 'unknown';
  const value = (res as { sentBy?: unknown }).sentBy;
  return value === 'whatsapp' || value === 'sms' ? value : null;
}

/** True when the server answered that nothing went out. */
export function notSent(res: unknown): boolean {
  return sentByOf(res) === null;
}

/** Why nothing went (`notSentReason` in the answer), as its own line; the general "Not sent" line when not told. */
const NOT_SENT_KEYS: Record<string, MessageKey> = {
  window_closed: 'send.result.windowClosed',
  no_whatsapp: 'send.result.noWhatsApp',
  meta_refused: 'send.result.metaRefused',
  blocked: 'send.result.blocked',
};

/** The values the "Not sent" line needs (Meta's code). */
export function sentResultVars(res: unknown): { code: string } {
  return { code: String((res as { metaCode?: unknown } | null | undefined)?.metaCode ?? '') };
}

/** The result line for a send: which channel carried it, or why it did not go. */
export function sentResultKey(pressed: SendChannel, res: unknown): MessageKey {
  const by = sentByOf(res);
  if (by === 'unknown') return pressed === 'sms' ? 'send.result.sms' : 'send.result.whatsapp';
  if (by === null) return NOT_SENT_KEYS[String((res as { notSentReason?: unknown }).notSentReason)] ?? 'send.result.none';
  if (by === 'sms') return pressed === 'whatsapp' ? 'send.result.smsFallback' : 'send.result.sms';
  return 'send.result.whatsapp';
}

/** Owner, 17 Dec 2026: after a link is sent the buttons rest for 1 minute, with a countdown, then it can be sent again. */
export const RESEND_WAIT_MS = 60_000;

/** Seconds left before the link can be sent again (0 when it can). */
export function resendSecondsLeft(sentAt: number | null, nowMs: number): number {
  return sentAt === null ? 0 : Math.max(0, Math.ceil((sentAt + RESEND_WAIT_MS - nowMs) / 1000));
}

/** "0:45" for 45 seconds. */
export function waitClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Owner, 20 Dec 2026: agents could not tell the link went ("it just grays out"). The last send
 * is remembered per `memoryKey` for the page's life, so the green "Link sent" line and the
 * countdown stay when the card above re-renders after the send (the step list moves on).
 */
const lastSends = new Map<string, { at: number; key: MessageKey; ok: boolean }>();

/** Only for tests: forget remembered sends. */
export function forgetSentLinks() {
  lastSends.clear();
}

export function SendLinkButtons({
  run,
  onSent,
  disabled,
  label,
  testId,
  memoryKey,
  sentTimes,
  sendText,
}: {
  /** Calls the send route with the channel picked. */
  run: (channel: SendChannel) => Promise<unknown>;
  onSent?: (res: unknown, channel: SendChannel) => void;
  disabled?: boolean;
  /** What is being sent ("Registration link"), shown above the buttons. */
  label?: string;
  testId?: string;
  /** What was sent to whom ("registration:JS-00057"): keeps "Link sent" and the countdown when the card re-renders. */
  memoryKey?: string;
  /** Call agent console (owner, 28 Dec 2026): "✓ Sent on WhatsApp 7:40 AM" on the button and "Resend from 7:41 AM" under it. */
  sentTimes?: boolean;
  /** Shorter words for a narrow card ("Send ₹99"). */
  sendText?: string;
}) {
  const t = useT();
  const remembered = memoryKey ? lastSends.get(memoryKey) : undefined;
  const [busy, setBusy] = useState<SendChannel | null>(null);
  const [result, setResult] = useState<{ key: MessageKey; ok: boolean; vars?: { code: string } } | null>(remembered ? { key: remembered.key, ok: remembered.ok } : null);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(remembered && remembered.ok ? remembered.at : null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const left = resendSecondsLeft(sentAt, nowMs);
  useEffect(() => {
    if (sentAt === null) return;
    const id = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (resendSecondsLeft(sentAt, now) === 0) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [sentAt]);
  const resting = left > 0;

  const send = async (channel: SendChannel) => {
    setBusy(channel);
    setError(null);
    setResult(null);
    try {
      const res = await run(channel);
      const key = sentResultKey(channel, res);
      const ok = !notSent(res);
      setResult({ key, ok, vars: sentResultVars(res) });
      if (ok) {
        const now = Date.now();
        setSentAt(now);
        setNowMs(now);
        if (memoryKey) lastSends.set(memoryKey, { at: now, key, ok: true });
      }
      onSent?.(res, channel);
    } catch (e) {
      setError(isApiError(e) ? e.message : t('error.server'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="lb-send" data-testid={testId ?? 'send-link-buttons'}>
      {label && <span className="lbl">{label}</span>}
      <div className="lb-send__row">
        <Button variant={resting ? 'secondary' : 'primary'} onClick={() => void send('whatsapp')} loading={busy === 'whatsapp'} disabled={disabled || busy !== null || resting}>
          {resting && sentTimes && sentAt !== null
            ? `✓ ${result?.key === 'send.result.sms' || result?.key === 'send.result.smsFallback' ? 'Sent by SMS' : 'Sent on WhatsApp'} ${formatTimeIST(new Date(sentAt).toISOString())}`
            : resting ? t('send.sentWait', { time: waitClock(left) }) : busy === 'whatsapp' ? t('send.sending') : sendText ?? t('send.onWhatsApp')}
        </Button>
        <WhenSmsCodes>
          <button type="button" className="lb-send__sms" onClick={() => void send('sms')} disabled={disabled || busy !== null || resting} aria-busy={busy === 'sms' || undefined}>
            {t('send.bySms')}
          </button>
        </WhenSmsCodes>
      </div>
      {result && (
        <span className={result.ok ? 'lb-send__result lb-send__result--ok' : 'vno lb-send__result'} role="status" data-testid="send-result">
          {result.ok ? <strong>{t('send.sentTitle')} </strong> : null}
          {t(result.key, result.vars)}
        </span>
      )}
      {resting && (
        <span className="sub lb-send__wait" data-testid="send-wait">
          {sentTimes && sentAt !== null ? `Resend from ${formatTimeIST(new Date(sentAt + RESEND_WAIT_MS).toISOString())}` : t('send.again', { time: waitClock(left) })}
        </span>
      )}
      {error && (
        <span className="vno" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
