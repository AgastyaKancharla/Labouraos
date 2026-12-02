import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { payoutApi } from '../shared/api';
import { ActionError, Choice, LinkProblem, Loading, Muted, Ok, OtpBlock, PageTitle, Row, Warn } from '../shared/ui';

/**
 * P08-Payout (WhatsApp deep check item 28, 3 Dec 2026). The `payout_details_link` WhatsApp used to
 * open the raw API answer; this is its page. The person (job seeker, business or partner) picks a
 * UPI ID (preferred) or a bank account in their own name, then "Send code to save": typing the code
 * saves it. The server keeps the value encrypted and answers only a masked copy; the name check and
 * the waiting time for new details are the server's (PayoutAccountService).
 */
const UPI_PATTERN = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
const ACCOUNT_PATTERN = /^\d{9,18}$/;
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export default function PayoutPage() {
  const t = useT();
  const token = useParams<{ token: string }>().token ?? '';
  const details = useQuery({ queryKey: ['payout-link', token], queryFn: () => payoutApi.details(token), enabled: Boolean(token), retry: false });
  const ids = { upi: useId(), account: useId(), ifsc: useId() };
  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [upiId, setUpiId] = useState('');
  const [account, setAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<{ maskedValue: string; status: string } | null>(null);

  if (saved) {
    return (
      <>
        <Ok emoji="✅">{t('pub.payout.savedTitle')}</Ok>
        {saved.status === 'flagged' ? <Warn>{t('pub.payout.mismatch')}</Warn> : <Muted>{t('pub.payout.savedBody', { value: saved.maskedValue })}</Muted>}
        <div className="card">
          <Row label={t('pub.payout.title')}>
            <span className="mono">{saved.maskedValue}</span>
          </Row>
        </div>
        <Muted>{t('pub.payout.waiting')}</Muted>
      </>
    );
  }
  if (details.isLoading) return <Loading />;
  if (details.error || !details.data) return <LinkProblem error={details.error} onRetry={() => void details.refetch()} />;
  const d = details.data;

  const cleanUpi = upiId.trim();
  const cleanIfsc = ifsc.trim().toUpperCase();
  const valid = method === 'upi' ? UPI_PATTERN.test(cleanUpi) : ACCOUNT_PATTERN.test(account) && IFSC_PATTERN.test(cleanIfsc);

  const save = async (typed: string) => {
    if (!requestId || typed.length !== 6 || !valid) return;
    setBusy(true);
    setError(null);
    try {
      const result = await payoutApi.submit(
        token,
        requestId,
        typed,
        method === 'upi' ? { method: 'upi', upiId: cleanUpi } : { method: 'bank', accountNumber: account, ifsc: cleanIfsc },
      );
      setUpiId('');
      setAccount('');
      setSaved({ maskedValue: result.maskedValue, status: result.status });
    } catch (e) {
      setError(e);
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle emoji="💸">{t('pub.payout.title')}</PageTitle>
      {d.ownerName ? <Muted>{t('pub.payout.hello', { name: d.ownerName })}</Muted> : null}
      <Muted>{t('pub.payout.intro')}</Muted>
      <fieldset className="lb-pub-fieldset">
        <legend className="lbl">{t('partner.upi.method')}</legend>
        <Choice type="radio" name="payout-method" checked={method === 'upi'} onChange={() => setMethod('upi')} title={t('partner.upi.methodUpi')} />
        <Choice type="radio" name="payout-method" checked={method === 'bank'} onChange={() => setMethod('bank')} title={t('partner.upi.methodBank')} />
      </fieldset>
      <div className="fld">
        {method === 'upi' ? (
          <>
            <label htmlFor={ids.upi}>{t('partner.upi.upiLabel')}</label>
            <input
              id={ids.upi}
              value={upiId}
              autoCapitalize="none"
              autoComplete="off"
              inputMode="email"
              maxLength={320}
              onChange={(e) => setUpiId(e.target.value)}
              aria-invalid={upiId.length > 3 && !UPI_PATTERN.test(cleanUpi) ? true : undefined}
            />
          </>
        ) : (
          <>
            <label htmlFor={ids.account}>{t('partner.upi.accountLabel')}</label>
            <input
              id={ids.account}
              value={account}
              inputMode="numeric"
              autoComplete="off"
              maxLength={18}
              onChange={(e) => setAccount(e.target.value.replace(/\D/g, '').slice(0, 18))}
              aria-invalid={account.length > 0 && !ACCOUNT_PATTERN.test(account) ? true : undefined}
            />
            <label htmlFor={ids.ifsc}>{t('partner.upi.ifscLabel')}</label>
            <input
              id={ids.ifsc}
              value={ifsc}
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={11}
              onChange={(e) => setIfsc(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11))}
              aria-invalid={ifsc.length === 11 && !IFSC_PATTERN.test(cleanIfsc) ? true : undefined}
            />
          </>
        )}
      </div>
      <OtpBlock
        maskedPhone={d.maskedPhone}
        send={(channel) => payoutApi.sendOtp(token, channel)}
        requestId={requestId}
        onRequestId={setRequestId}
        code={code}
        onCode={setCode}
        invalid={Boolean(error)}
        sendLabel={t('pub.payout.sendToSave')}
        checkBeforeSend={() => (valid ? null : t('pub.payout.fillFirst'))}
        hint={t('pub.payout.codeSaves')}
        onComplete={(typed) => void save(typed)}
        submitting={busy}
        submittingLabel={t('pub.payout.saving')}
      />
      <ActionError error={error} />
    </>
  );
}
