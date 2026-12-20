import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { registrationApi, type AadhaarQrResult, type OtherIdResult } from '../shared/api';
import { IdCheckPanel } from '../shared/IdCheckPanel';
import { useStepGuard } from '../shared/registration';
import { ActionError, isOtpExpired, LinkProblem, Loading, Muted, Ok, PageTitle, StepsBar, Warn } from '../shared/ui';

/**
 * P01d-IDCheck (guide, "Aadhaar verification", 14 Nov): Aadhaar by its Secure
 * QR — scanned with his phone's camera, or read from his e-Aadhaar PDF opened
 * in the browser — or another government ID (PAN, driving licence, voter ID).
 * Only the QR's text is sent; UIDAI's signature, 18+, the name and the phone
 * link are checked by the server. Rev 211 (25 Nov): this is the last step,
 * after the payment — his 30 days start when it passes. Under 18 stops here
 * and stays stopped (only a Manager or the CEO can lift it); having paid, he
 * can ask Laboura for the ₹499 back. Another ID is a live photo of the card
 * and its number, checked by a Team Lead by eye (rev 154): until then the
 * page says so.
 */
export default function IdCheck() {
  const t = useT();
  const { token, requestId, status, query, backToStart } = useStepGuard('id_check');
  const navigate = useNavigate();
  const to = useScreenPath();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [qrResult, setQrResult] = useState<AadhaarQrResult | null>(null);
  const [otherResult, setOtherResult] = useState<OtherIdResult | null>(null);

  if (query.error) return <LinkProblem error={query.error} onRetry={() => void query.refetch()} />;
  if (!status) return <Loading />;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['registration', token] });

  if (status.stopped === 'under_18' || qrResult?.isAdult === false) {
    return (
      <>
        <StepsBar current={status.paymentOnLink === false ? 3 : 4} total={status.paymentOnLink === false ? 3 : 4} label={t('pub.id.stepLabel')} />
        <PageTitle emoji="🆔">{t('pub.id.title')}</PageTitle>
        <Warn>
          <strong>{t('pub.id.under18Title')}</strong>{' '}
          {t(qrResult?.dateOfBirthUnreadable ? 'pub.id.dobUnreadable' : status.steps.payment ? 'pub.id.under18PaidBody' : 'pub.id.under18Body')}
        </Warn>
      </>
    );
  }

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      if (isOtpExpired(e)) {
        backToStart();
        return;
      }
      setError(e);
      if (isApiError(e) && e.status >= 500) await refresh();
    } finally {
      setBusy(false);
    }
  };

  const checkQr = (qrText: string) =>
    run(async () => {
      setOtherResult(null);
      const outcome = await registrationApi.aadhaarQr(token, requestId, qrText);
      // The green result stays on screen until he taps Continue (the status would move the page on).
      setQrResult(outcome);
    });

  const getCaptureNonce = async () => (await registrationApi.captureNonce(token, requestId)).captureNonce;
  const sendOtherId = async (method: string, idNumber: string, photo: Blob, captureNonce: string): Promise<'done' | 'retry'> => {
    let ok = false;
    await run(async () => {
      setQrResult(null);
      setOtherResult(await registrationApi.otherId(token, requestId, method, idNumber, photo, captureNonce));
      ok = true;
      await refresh();
    });
    return ok ? 'done' : 'retry';
  };

  // 4 Dec 2026: his Aadhaar is genuine but its name is written differently — "partly verified" in his
  // words (never the Aadhaar name); another ID stays open below for him.
  const partlyVerified = !qrResult && !otherResult && Boolean(status.idCheck.partlyVerified);
  const pending = !qrResult && !partlyVerified && (otherResult?.status === 'pending' || status.idCheck.lastResult === 'pending');
  const otherIdFailed: MessageKey | null = !qrResult && status.idCheck.lastResult === 'name_mismatch'
      ? 'pub.id.nameMismatch'
      : !qrResult && status.idCheck.lastResult === 'photo_expired'
        ? 'pub.id.photoExpired'
        : !qrResult && status.idCheck.lastResult === 'failed'
          ? 'pub.id.failed'
          : null;

  return (
    <>
      <StepsBar current={status.paymentOnLink === false ? 3 : 4} total={status.paymentOnLink === false ? 3 : 4} label={t('pub.id.stepLabel')} />
      <PageTitle emoji="🆔">{t('pub.id.title')}</PageTitle>
      {status.steps.payment && <Ok emoji="✅">{t('pub.id.paidBanner')}</Ok>}
      {partlyVerified && (
        <div className="card lb-pub-card" data-testid="id-partly-verified">
          <Ok>
            <strong>{t('pub.id.partlyTitle')}</strong>
          </Ok>
          <span className="sub">{t('pub.id.partlyBody')}</span>
          {status.idCheck.anotherIdRequested && <Warn>{t('pub.id.partlyAnotherId')}</Warn>}
        </div>
      )}
      <IdCheckPanel
        busy={busy}
        qrResult={qrResult}
        otherIdFailed={otherIdFailed}
        onQr={(text) => void checkQr(text)}
        onOtherId={sendOtherId}
        getCaptureNonce={getCaptureNonce}
        onContinue={() => void refresh().then(() => navigate(to('P02b-Paid', { token })))}
        pending={pending}
        paid={status.steps.payment}
      />
      <ActionError error={error} />
      {status.steps.payment && otherIdFailed && <Muted>{t('pub.id.refundNote')}</Muted>}
    </>
  );
}
