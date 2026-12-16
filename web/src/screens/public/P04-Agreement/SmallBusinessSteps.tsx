import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { TextField } from '../../../components/fields/TextField';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { IdCheckPanel } from '../shared/IdCheckPanel';
import { LiveSelfie } from '../shared/LiveSelfie';
import { ownerStepsApi, type AadhaarQrResult, type SmallBusinessState } from '../shared/api';
import { ActionError, Muted, Ok } from '../shared/ui';

const PROOF_KINDS = ['gst', 'udyam', 'fssai', 'licence', 'other_registration', 'bank_upi', 'website_listing'] as const;
const ADDRESS_TYPES = ['bank_statement', 'electricity_bill', 'rent_agreement', 'other'] as const;

/** The QR answer in the shape the shared ID panel shows (only the result matters here). */
function asQrResult(r: { result: AadhaarQrResult['result']; verified: boolean; failureReason: string | null; offerOtherId: boolean }): AadhaarQrResult {
  return {
    verificationId: null, method: 'aadhaar_qr', status: r.verified ? 'verified' : 'failed', result: r.result, verifiedByUidai: r.verified,
    nameMatches: null, isAdult: null, phoneLinked: null, maskedReference: null, person: null, failureReason: r.failureReason, offerOtherId: r.offerOtherId,
  };
}

type Part = 'id' | 'proof' | 'address';
const PARTS: Part[] = ['id', 'proof', 'address'];

/**
 * B9 (Master Guide rev 212): a business with fewer than 2 proofs — after signing, on the same
 * link — gives the owner's government ID (Aadhaar QR checked in-house, or a live photo of PAN,
 * driving licence or voter ID for the Team Lead), one business proof and one address proof
 * photo (deleted after the check). The Team Lead then calls on video and decides.
 *
 * 16 Dec 2026: one part at a time, "ID and proofs (1 of 3)": 2a your ID, 2b one business proof, 2c one address
 * proof. "Next" shows only when that part is saved. A part already done is skipped when the link is reopened
 * (the parts are worked out from the server's state), and the page always says what is still needed. When all
 * three are saved the page moves on by itself (`onChanged` asks the journey again). Nothing stored or checked
 * on the server changed.
 */
export function SmallBusinessSteps({ token, ownerName, onChanged, onSubStep }: { token: string; ownerName: string; onChanged?: () => void; onSubStep?: (sub: { n: number; total: number } | null) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ['small-business', token], queryFn: () => ownerStepsApi.smallBusiness(token), retry: false });
  const [qr, setQr] = useState<AadhaarQrResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [proofKind, setProofKind] = useState<string>('bank_upi');
  const [proofValue, setProofValue] = useState('');
  const [docType, setDocType] = useState<string>('electricity_bill');
  // The part the owner just saved stays on screen until he taps Next; otherwise the first part not done is shown.
  const [stay, setStay] = useState<Part | null>(null);
  const s = state.data;
  const idDone = s ? s.ownerId.result === 'verified' || s.ownerId.result === 'pending' : false;
  const addressDone = s ? s.addressProof.result === 'pending' || s.addressProof.result === 'checked' : false;
  const done: Record<Part, boolean> = { id: idDone, proof: Boolean(s?.businessProof.given), address: addressDone };
  const missing = PARTS.filter((p) => !done[p]);
  const allSent = missing.length === 0;
  const current: Part = stay ?? missing[0] ?? 'address';
  const n = PARTS.indexOf(current) + 1;
  const required = Boolean(s?.required);
  useEffect(() => {
    onSubStep?.(required ? { n, total: PARTS.length } : null);
  }, [required, n, onSubStep]);
  useEffect(() => () => onSubStep?.(null), [onSubStep]);
  if (!s || !s.required) return null;
  const set = (next: SmallBusinessState, part: Part) => {
    qc.setQueryData(['small-business', token], next);
    setStay(part);
    // One link for the whole onboarding: the page works out the next step from the server again.
    onChanged?.();
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const next = (
    <button type="button" className="btn bp full" data-testid="sb-next" onClick={() => setStay(null)}>
      {t('pub.sb.next')}
    </button>
  );

  return (
    <div className="card lb-pub-card" data-testid="small-business-steps" data-part={current}>
      <strong>{t('pub.sb.title')}</strong>
      <Muted>{t('pub.sb.intro')}</Muted>
      {missing.length > 0 ? (
        <Muted>
          <span data-testid="sb-still-needed">{t('pub.sb.stillNeeded', { items: missing.map((p) => t(`pub.sb.need.${p}` as MessageKey)).join(', ') })}</span>
        </Muted>
      ) : null}

      {current === 'id' && (
        <section data-testid="sb-part-id">
          <h3>{t('pub.sb.id')}</h3>
          {done.id && qr?.result !== 'verified' ? (
            <>
              <Ok>{s.ownerId.result === 'verified' ? t('pub.sb.idVerified') : t('pub.sb.idPending')}</Ok>
              {!allSent && next}
            </>
          ) : (
            <>
              {s.ownerId.result === 'rejected' && <Muted>{t('pub.sb.idRejected')}</Muted>}
              <IdCheckPanel
                simple
                busy={busy}
                qrResult={qr}
                otherIdFailed={null}
                onQr={(qrText) => void run(async () => {
                  const res = await ownerStepsApi.aadhaarQr(token, qrText);
                  setQr(asQrResult(res));
                  set(res.state, 'id');
                })}
                onOtherId={async (method, idNumber, photo) => {
                  try {
                    set(await ownerStepsApi.otherId(token, method, idNumber, ownerName, photo), 'id');
                    return 'done';
                  } catch (e) {
                    setError(e);
                    return 'retry';
                  }
                }}
                // The panel's own "Continue" after a verified Aadhaar is this part's Next.
                onContinue={() => setStay(null)}
              />
            </>
          )}
        </section>
      )}

      {current === 'proof' && (
        <section data-testid="sb-part-proof">
          <h3>{t('pub.sb.proof')}</h3>
          {done.proof ? (
            <>
              <Ok>{t('pub.sb.proofDone')}</Ok>
              {!allSent && next}
            </>
          ) : (
            <>
              <label className="field">
                <span>{t('pub.sb.proofKind')}</span>
                <select value={proofKind} onChange={(e) => setProofKind(e.target.value)} aria-label={t('pub.sb.proofKind')}>
                  {PROOF_KINDS.map((k) => (
                    <option key={k} value={k}>{t(`pub.sb.proof.${k}` as MessageKey)}</option>
                  ))}
                </select>
              </label>
              <TextField label={t(`pub.sb.value.${proofKind}` as MessageKey)} placeholder={t(`pub.sb.value.${proofKind}.ph` as MessageKey)} value={proofValue} onChange={setProofValue} />
              <button type="button" className="btn bp full" disabled={busy || proofValue.trim().length < 3} onClick={() => void run(async () => { set(await ownerStepsApi.businessProof(token, proofKind, proofValue.trim()), 'proof'); })}>
                {t('pub.sb.proofSave')}
              </button>
            </>
          )}
        </section>
      )}

      {current === 'address' && (
        <section data-testid="sb-part-address">
          <h3>{t('pub.sb.address')}</h3>
          {done.address ? (
            <Ok>{s.addressProof.result === 'checked' ? t('pub.sb.addressChecked') : t('pub.sb.addressPending')}</Ok>
          ) : (
            <>
              <Muted>{t('pub.sb.addressBody')}</Muted>
              <label className="field">
                <span>{t('pub.sb.addressType')}</span>
                <select value={docType} onChange={(e) => setDocType(e.target.value)} aria-label={t('pub.sb.addressType')}>
                  {ADDRESS_TYPES.map((k) => (
                    <option key={k} value={k}>{t(`pub.sb.address.${k}` as MessageKey)}</option>
                  ))}
                </select>
              </label>
              <LiveSelfie
                active
                facing="environment"
                takeLabel={t('pub.owner.take')}
                onCapture={async (photo) => {
                  try {
                    set(await ownerStepsApi.addressProof(token, docType, photo), 'address');
                    return 'done';
                  } catch (e) {
                    setError(e);
                    return 'retry';
                  }
                }}
              />
            </>
          )}
          {/* Not done = the owner reopened on this part, or it is the last one: the video call line stays here. */}
          <Muted>{allSent ? t('pub.sb.allSent') : t('pub.sb.video')}</Muted>
          {!allSent && done.address && next}
        </section>
      )}
      {current !== 'address' && allSent ? <Muted>{t('pub.sb.allSent')}</Muted> : null}
      <ActionError error={error} />
    </div>
  );
}
