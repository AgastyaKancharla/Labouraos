import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import type { AadhaarQrResult } from './api';
import { AadhaarQrScanner } from './aadhaar/AadhaarQrScanner';
import { EAadhaarPdf } from './aadhaar/EAadhaarPdf';
import { LiveSelfie } from './LiveSelfie';
import { Muted, Ok, Warn } from './ui';

/**
 * The ID step shared by the job seeker's link (P01d) and the referral
 * partner's link (guide, "Aadhaar verification", 14 Nov):
 *
 *   - "Aadhaar: scan the QR code" — the phone's camera reads the Secure QR on
 *     the card, in the browser;
 *   - "Aadhaar: open e-Aadhaar PDF" — the PDF is opened in the browser with its
 *     password and the QR on it is read;
 *   - "Another ID" — PAN, driving licence or voter ID, always offered (UIDAI:
 *     nobody may be refused for not using Aadhaar), and suggested whenever the
 *     QR can't be used or the name doesn't match. He types the number and
 *     takes a live camera photo of the card (no gallery, no file); a Team Lead
 *     checks it by eye next to his selfie (rev 154), so it waits ("pending").
 *
 * For Aadhaar only the QR's text is sent: never a picture of the card, never
 * the PDF. UIDAI's signature, 18+, the name and the phone link are checked by
 * Laboura's server; the page shows the result.
 */
export type OtherId = 'pan' | 'driving_licence' | 'voter_id';
type Mode = 'choose' | 'scan' | 'pdf' | 'other' | 'card';

export const OTHER_IDS: { id: OtherId; label: MessageKey; numberLabel: MessageKey; pattern: RegExp }[] = [
  { id: 'pan', label: 'pub.id.pan', numberLabel: 'pub.id.panNumber', pattern: /^[A-Z]{5}\d{4}[A-Z]$/ },
  { id: 'driving_licence', label: 'pub.id.dl', numberLabel: 'pub.id.dlNumber', pattern: /^[A-Z0-9-]{8,20}$/ },
  { id: 'voter_id', label: 'pub.id.voter', numberLabel: 'pub.id.voterNumber', pattern: /^[A-Z]{3}\d{7}$/ },
];

const QR_PROBLEM: Partial<Record<AadhaarQrResult['result'], MessageKey>> = {
  name_mismatch: 'pub.qr.nameMismatch',
  old_qr: 'pub.qr.oldCard',
  bad_signature: 'pub.qr.badSignature',
  cert_missing: 'pub.qr.certMissing',
  unreadable: 'pub.qr.unreadable',
};

const GENDER: Record<string, MessageKey> = { M: 'pub.qr.genderM', F: 'pub.qr.genderF', T: 'pub.qr.genderT' };

export function IdCheckPanel({
  busy,
  qrResult,
  otherIdFailed,
  onQr,
  onOtherId,
  getCaptureNonce,
  onContinue,
  pending,
  partner = false,
  paid = false,
  simple = false,
}: {
  busy: boolean;
  /** The last Aadhaar QR answer on this page. */
  qrResult: AadhaarQrResult | null;
  /** A failed other-ID try (or the last result from the status). */
  otherIdFailed: MessageKey | null;
  onQr: (qrText: string) => void;
  /** Sends the type, the number, the live photo of the card and the camera's one-time token; 'retry' opens the camera again. */
  onOtherId: (method: OtherId, idNumber: string, photo: Blob, captureNonce: string) => Promise<'done' | 'retry'>;
  /** Asks for the one-time token when the camera for the card opens (and again after a failed try). */
  getCaptureNonce?: () => Promise<string>;
  /** After "Aadhaar verified by UIDAI". */
  onContinue: () => void;
  /** Another ID is waiting for the Team Lead's check. */
  pending?: boolean;
  /** A referral partner's link: the next step after the check is the UPI ID, not the ₹499. */
  partner?: boolean;
  /** A job seeker who has already paid (rev 211: payment comes first): approval starts his 30 days, nothing to pay. */
  paid?: boolean;
  /**
   * The owner's link (16 Dec 2026): one big "Scan Aadhaar QR"; the e-Aadhaar PDF and another ID wait under a small
   * "Other ways" link, and the privacy text behind "What we keep". The other pages keep everything on show.
   */
  simple?: boolean;
}) {
  const t = useT();
  const inputId = useId();
  const [mode, setMode] = useState<Mode>('choose');
  const [other, setOther] = useState<OtherId | null>(null);
  const [number, setNumber] = useState('');
  // 22 Nov: "Done" after the card photo was sent — the page says what happens next and can be closed.
  const [finished, setFinished] = useState(false);
  // 17 Dec 2026: the other ways (e-Aadhaar PDF, PAN, driving licence, voter ID) are always shown; on a laptop the QR scan often cannot work.
  const [moreWays, setMoreWays] = useState(true);
  const [showKeep, setShowKeep] = useState(false);
  const otherDef = OTHER_IDS.find((o) => o.id === other);
  const cleanNumber = number.toUpperCase().replace(/\s+/g, '');
  // The camera's one-time token: asked for when the card camera opens, and again after each try
  // (it works once, for 2 minutes). The server refuses a card photo without it.
  // The pages pass a new getCaptureNonce function on every render: kept in a ref so that one token is asked
  // for each time the card camera opens, not on every re-render of the page (17 Nov).
  const nonce = useRef<Promise<string | null> | null>(null);
  const askNonce = useRef(getCaptureNonce);
  askNonce.current = getCaptureNonce;
  const freshNonce = useCallback(() => {
    const ask = askNonce.current;
    nonce.current = ask ? ask().catch(() => null) : Promise.resolve(null);
  }, []);
  useEffect(() => {
    if (mode === 'card') freshNonce();
  }, [mode, freshNonce]);
  const sendCard = async (method: OtherId, photo: Blob): Promise<'done' | 'retry'> => {
    const token = (await (nonce.current ?? Promise.resolve(null))) ?? '';
    const outcome = await onOtherId(method, cleanNumber, photo, token);
    if (outcome === 'retry') freshNonce();
    return outcome;
  };

  // A QR that can't be used (or a name that doesn't match) opens "Another ID".
  useEffect(() => {
    if (qrResult && qrResult.offerOtherId) {
      setMode('other');
      setMoreWays(true);
    }
    else if (qrResult) setMode('choose');
  }, [qrResult]);

  // The card photo was sent: back to the choices, with "Sent to a Team Lead" on top.
  useEffect(() => {
    if (!pending) return;
    setMode('choose');
    setOther(null);
    setNumber('');
  }, [pending]);

  if (qrResult?.result === 'verified') {
    const person = qrResult.person;
    return (
      <div className="lb-aq" data-testid="aadhaar-verified">
        <Ok>
          <strong>{t('pub.qr.verified')}</strong>
          {qrResult.maskedReference ? <> · {qrResult.maskedReference}</> : null}
        </Ok>
        {person && (
          <div className="card lb-pub-card lb-aq__person">
            <span className="sub">{t('pub.qr.name')}</span>
            <strong>{person.name}</strong>
            <span className="sub">{t('pub.qr.dob')}</span>
            <strong>{formatDob(person.dateOfBirth)}</strong>
            <span className="sub">{t('pub.qr.gender')}</span>
            <strong>{person.gender && GENDER[person.gender] ? t(GENDER[person.gender]!) : '—'}</strong>
          </div>
        )}
        <button type="button" className="btn bp full" onClick={onContinue}>
          {t('pub.qr.continue')}
        </button>
      </div>
    );
  }

  if (mode === 'scan') return <AadhaarQrScanner onText={(text) => onQr(text)} onCancel={() => setMode('choose')} onOtherId={() => setMode('other')} />;
  if (mode === 'card' && otherDef) {
    return (
      <div className="lb-aq" data-testid="id-card-camera">
        <strong>{t('pub.id.cardTitle')}</strong>
        <span className="sub">
          {t(otherDef.label)} · {cleanNumber}
        </span>
        <LiveSelfie
          active
          facing="environment"
          onCapture={(photo) => sendCard(otherDef.id, photo)}
          tips={t('pub.id.cardTips')}
          takeLabel={t('pub.id.cardTake')}
          savingLabel={t('pub.id.cardSaving')}
          cameraLabel={t('pub.id.cardCameraLabel')}
          previewAlt={t('pub.id.cardPreviewAlt')}
          noGalleryLabel={t('pub.id.cardNoGallery')}
        />
        <button type="button" className="btn bs full" disabled={busy} onClick={() => setMode('other')}>
          {t('pub.id.changeNumber')}
        </button>
      </div>
    );
  }
  if (mode === 'pdf') return <EAadhaarPdf onText={(text) => onQr(text)} onCancel={() => setMode('choose')} />;

  const qrProblem = qrResult ? QR_PROBLEM[qrResult.result] : null;
  if (pending && !qrResult && finished) {
    return (
      <div className="card lb-pub-card" data-testid="id-pending-done">
        <Ok>
          <strong>{t('pub.id.doneTitle')}</strong>
        </Ok>
        <span className="sub">{t(partner ? 'pub.id.doneBodyPartner' : paid ? 'pub.id.doneBodyPaid' : 'pub.id.doneBody')}</span>
        <span className="sub" data-testid="id-check-time">{t('pub.id.checkTime')}</span>
      </div>
    );
  }
  return (
    <>
      {pending && !qrResult && (
        <div className="card lb-pub-card" data-testid="id-pending">
          <Ok>
            <strong>{t('pub.id.pendingTitle')}</strong>
          </Ok>
          <strong>{t('pub.id.nextTitle')}</strong>
          <span className="sub" data-testid="id-pending-next">{t(partner ? 'pub.id.nextBodyPartner' : paid ? 'pub.id.nextBodyPaid' : 'pub.id.nextBody')}</span>
          <strong data-testid="id-check-time">{t('pub.id.checkTime')}</strong>
          <button type="button" className="btn bp full" onClick={() => setFinished(true)}>
            {t('pub.id.done')}
          </button>
          <span className="sub">{t('pub.id.pendingOrQr')}</span>
        </div>
      )}
      {busy && !other && <Muted>{t('pub.qr.checking')}</Muted>}
      {qrProblem && <Warn>{t(qrProblem)}</Warn>}
      {!qrProblem && !pending && otherIdFailed && <Warn>{t(otherIdFailed)}</Warn>}
      <button type="button" className={mode === 'other' && !simple ? 'btn bs full' : 'btn bp full'} disabled={busy} onClick={() => setMode('scan')}>
        {t(simple ? 'pub.id.scanQrBig' : 'pub.id.scanQr')}
      </button>
      {simple && !moreWays && (
        <button type="button" className="lb-link-btn" aria-expanded={false} onClick={() => setMoreWays(true)} data-testid="id-other-ways">
          {t('pub.id.otherWays')}
        </button>
      )}
      {(!simple || moreWays) && (
        <>
          <button type="button" className="btn bs full" disabled={busy} onClick={() => setMode('pdf')}>
            {t('pub.id.openPdf')}
          </button>
          <button type="button" className={mode === 'other' ? 'btn bp full' : 'btn bs full'} aria-expanded={mode === 'other'} onClick={() => setMode(mode === 'other' ? 'choose' : 'other')}>
            {t(simple ? 'pub.id.otherIdLong' : 'pub.id.otherId')}
          </button>
        </>
      )}
      {mode === 'other' && (!simple || moreWays) && (
        <div className="card lb-pub-card" data-testid="other-id">
          <span className="sub">{t('pub.id.otherIdText')}</span>
          {OTHER_IDS.map((o) => (
            <button
              key={o.id}
              type="button"
              className={other === o.id ? 'btn bp full' : 'btn bs full'}
              aria-expanded={other === o.id}
              onClick={() => {
                setOther(o.id);
                setNumber('');
              }}
            >
              {t(o.label)}
            </button>
          ))}
          {otherDef && (
            <form
              className="fld"
              onSubmit={(e) => {
                e.preventDefault();
                if (otherDef.pattern.test(cleanNumber)) setMode('card');
              }}
            >
              <label htmlFor={inputId}>{t(otherDef.numberLabel)}</label>
              <input
                id={inputId}
                value={number}
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={20}
                onChange={(e) => setNumber(e.target.value)}
                aria-invalid={number.length > 0 && !otherDef.pattern.test(cleanNumber) ? true : undefined}
              />
              <button type="submit" className="btn bp full" disabled={!otherDef.pattern.test(cleanNumber) || busy} aria-busy={busy || undefined}>
                {t('pub.id.next')}
              </button>
            </form>
          )}
        </div>
      )}
      {simple && (
        <button type="button" className="lb-link-btn" aria-expanded={showKeep} onClick={() => setShowKeep((v) => !v)} data-testid="id-keep-toggle">
          {t('pub.id.whatWeKeep')}
        </button>
      )}
      {(!simple || showKeep) && (
        <div className="card lb-pub-card lb-aq__privacy" data-testid="id-privacy">
          <span className="sub">
            <strong>{t('pub.id.readTitle')}</strong> {t('pub.id.read')}
          </span>
          <span className="sub">
            <strong>{t('pub.id.keptTitle')}</strong> {t('pub.id.kept')}
          </span>
          <span className="sub">
            <strong>{t('pub.id.neverTitle')}</strong> {t('pub.id.never')}
          </span>
        </div>
      )}
    </>
  );
}

/** 1998-08-15 → 15-08-1998 (as printed on the card); a year alone stays a year. */
function formatDob(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : value || '—';
}
