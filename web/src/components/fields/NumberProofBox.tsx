import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { isApiError } from '../../lib/api/errors';
import { useServerFeatures } from '../../lib/api/serverFeatures';
import { displayWhatsappNumber, numberProofApi, whatsappHiLink, type ProofCheckAnswer, type ProofMethod, type ProofPurpose } from '../../lib/api/numberProof';
import { formatTimeIST } from '../../lib/format/date';
import { maskMobile } from '../../lib/format/phone';
import { Button } from '../Button';

/**
 * NO_CODE_PROOF (13 Dec 2026): proving a number without a code, for the agent forms.
 *
 *   1. "Ask them to send Hi to the Laboura WhatsApp number" and a Check button that asks again by
 *      itself every few seconds (the server only reads what WhatsApp told it; the agent never
 *      ticks for the person).
 *   2. "No WhatsApp: use my call", which works only after the agent's own answered recorded call to
 *      the number (the server checks; a refusal is shown as the server words it).
 *
 * Which number: the link goes to the WhatsApp number when one was typed, else the mobile number.
 * The proof has to be from THAT number (the "Hi"), or, for a call, on the mobile number with the
 * WhatsApp number typed beside it.
 */
export const PROOF_POLL_MS = 4000;
/** Stops asking by itself after this long; the Check button still works. */
export const PROOF_POLL_MAX_MS = 10 * 60_000;

export interface ProvedNumber {
  method: ProofMethod | null;
  /** The server's own label for it. */
  label?: string | null;
  provedAt: string | null;
  /** The 10 digits the link goes to, which the proof is for. */
  phone: string;
}

export function ProofGreen({ proof }: { proof: Pick<ProvedNumber, 'method' | 'provedAt'> & { label?: string | null } }) {
  const t = useT();
  const time = proof.provedAt ? formatTimeIST(proof.provedAt) : '';
  const text =
    proof.method === 'whatsapp_inbound'
      ? t('proof.greenWhatsapp', { time })
      : proof.method === 'recorded_call'
        ? t('proof.greenCall', { time })
        : proof.label || t('proof.greenOther', { time });
  return (
    <span className="vok" role="status">
      ✓ {text.trim()}
    </span>
  );
}

export function NumberProofBox({
  mobile,
  linkPhone,
  purpose,
  onProven,
  disabled,
}: {
  /** The mobile number the agent typed (the call goes here). 10 digits, or empty. */
  mobile: string;
  /** The number the link goes to (WhatsApp number when typed, else the mobile). 10 digits, or empty. */
  linkPhone: string;
  purpose: ProofPurpose;
  onProven: (proof: ProvedNumber) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const features = useServerFeatures();
  const lbNumber = displayWhatsappNumber(features.data?.whatsappNumber);
  const lbLink = whatsappHiLink(features.data?.whatsappNumber);
  const statusId = useId();
  const [busy, setBusy] = useState<'whatsapp' | 'call' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(true);
  const inFlight = useRef(false);
  // A Check pressed while the automatic check is still out is answered by that same answer.
  const manualWaiting = useRef(false);
  const alive = useRef(true);
  const onProvenRef = useRef(onProven);
  onProvenRef.current = onProven;

  const ready = /^[6-9]\d{9}$/.test(linkPhone) && /^[6-9]\d{9}$/.test(mobile) && !disabled;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // A different number starts over.
  useEffect(() => {
    setMessage(null);
    setError(null);
    setPolling(true);
  }, [linkPhone, mobile]);

  const finish = useCallback((answer: ProofCheckAnswer, phone: string) => {
    onProvenRef.current({ method: answer.method, label: answer.label, provedAt: answer.provedAt, phone });
  }, []);

  const checkWhatsApp = useCallback(
    async (manual: boolean) => {
      if (!ready) return;
      if (inFlight.current) {
        if (manual) {
          manualWaiting.current = true;
          setBusy('whatsapp');
        }
        return;
      }
      inFlight.current = true;
      if (manual) setBusy('whatsapp');
      try {
        const result = await numberProofApi.check(linkPhone, mobile, purpose);
        if (!alive.current) return;
        if (result.whatsapp.proved) {
          finish(result.whatsapp, linkPhone);
          return;
        }
        setError(null);
        // An automatic answer never wipes the "Not yet" the agent asked for by pressing Check.
        if (manual || manualWaiting.current) setMessage(t('proof.notYet'));
      } catch (e) {
        if (!alive.current) return;
        if (manual || manualWaiting.current || !polling) setError(isApiError(e) ? e.message : t('proof.error'));
      } finally {
        manualWaiting.current = false;
        inFlight.current = false;
        if (alive.current) setBusy(null);
      }
    },
    [ready, linkPhone, mobile, purpose, finish, t, polling],
  );

  // It refreshes itself every few seconds, and once straight away (they may have written already).
  useEffect(() => {
    if (!ready || !polling) return;
    void checkWhatsApp(false);
    const every = setInterval(() => void checkWhatsApp(false), PROOF_POLL_MS);
    const stop = setTimeout(() => setPolling(false), PROOF_POLL_MAX_MS);
    return () => {
      clearInterval(every);
      clearTimeout(stop);
    };
    // checkWhatsApp changes with `polling`; the loop itself only depends on the numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, polling, linkPhone, purpose]);

  const askMyCall = async () => {
    if (!ready || busy) return;
    setBusy('call');
    setError(null);
    setMessage(null);
    try {
      const result = await numberProofApi.check(linkPhone, mobile, purpose);
      if (!alive.current) return;
      // A "Hi" that came meanwhile proves it too; otherwise only the agent's own answered call counts.
      if (result.call.proved) finish(result.call, linkPhone);
      else if (result.whatsapp.proved) finish(result.whatsapp, linkPhone);
      else setMessage(t('proof.callNotYet'));
    } catch (e) {
      if (alive.current) setError(isApiError(e) ? e.message : t('proof.error'));
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const needNumber = !/^[6-9]\d{9}$/.test(mobile);
  const needWhatsApp = !needNumber && !/^[6-9]\d{9}$/.test(linkPhone);

  return (
    <div className="lb-proof" role="group" aria-describedby={statusId}>
      {needNumber || needWhatsApp ? (
        <span className="vno" id={statusId}>
          {needNumber ? t('proof.needNumber') : t('proof.needWhatsApp')}
        </span>
      ) : (
        <>
          <span className="sub" id={statusId}>
            {t('proof.askHi', { number: maskMobile(linkPhone) })}
          </span>
          {lbNumber && lbLink ? (
            <a className="sub" href={lbLink} target="_blank" rel="noopener noreferrer">
              {t('proof.openWhatsapp', { number: lbNumber })}
            </a>
          ) : null}
          <div className="lb-proof__row">
            <Button variant="primary" onClick={() => void checkWhatsApp(true)} loading={busy === 'whatsapp'} disabled={!ready}>
              {t('proof.check')}
            </Button>
            <span className="sub" aria-live="polite">
              {message ?? (polling ? t('proof.autoRefresh') : t('proof.stopped'))}
            </span>
          </div>
          <div className="lb-proof__row">
            <Button onClick={() => void askMyCall()} loading={busy === 'call'} disabled={!ready}>
              {t('proof.noWhatsApp')}
            </Button>
            <span className="sub">{t('proof.callHelp')}</span>
          </div>
        </>
      )}
      {error && (
        <span className="vno" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
