import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { payoutApi, type PayoutDetails } from '../shared/api';
import { ActionError, Choice, LinkProblem, Loading, Muted, Ok, OtpBlock, PageTitle } from '../shared/ui';

/**
 * P08-Payout (3 Dec 2026, deep check item 28; no design file, built like the
 * partner's UPI step). The `payout_details_link` WhatsApp opens it: a job
 * seeker or business owed a refund, or a job seeker owed the joining reward,
 * says where Laboura should pay — a UPI ID, or a bank account and IFSC — and
 * confirms with the code sent to the number the link went to. The API keeps
 * the full value encrypted (Finance and the CEO only) and returns only the
 * masked version shown here.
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
  const [saved, setSaved] = useState<string | null>(null);

  if (saved) {
    return (
      <>
        <Ok emoji="✅">{t('pub.payout.saved', { value: saved })}</Ok>
        <Muted>{t('pub.payout.savedNote')}</Muted>
      </>
    );
  }
  if (details.isLoading) return <Loading />;
  if (details.error || !details.data) return <LinkProblem error={details.error} onRetry={() => void details.refetch()} />;
  const d = details.data;
  const firstName = d.ownerName.trim().split(/\s+/)[0] ?? '';

  const cleanUpi = upiId.trim();
  const cleanIfsc = ifsc.trim().toUpperCase();
  const valid = method === 'upi' ? UPI_PATTERN.test(cleanUpi) : ACCOUNT_PATTERN.test(account) && IFSC_PATTERN.test(cleanIfsc);

  const save = async (typed: string) => {
    if (!requestId || typed.length !== 6 || !valid) return;
    setBusy(true);
    setError(null);
    const chosen: PayoutDetails = method === 'upi' ? { method: 'upi', upiId: cleanUpi } : { method: 'bank', accountNumber: account, ifsc: cleanIfsc };
    try {
      const result = await payoutApi.submit(token, requestId, typed, chosen);
      setUpiId('');
      setAccount('');
      setSaved(result.maskedValue);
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
      <Muted>{firstName ? t('pub.payout.intro', { name: firstName }) : t('pub.payout.introNoName')}</Muted>
      <fieldset className="lb-pub-fieldset">
        <legend className="lbl">{t('pub.payout.method')}</legend>
        <Choice type="radio" name="payout-method" checked={method === 'upi'} onChange={() => setMethod('upi')} title={t('pub.payout.methodUpi')} />
        <Choice type="radio" name="payout-method" checked={method === 'bank'} onChange={() => setMethod('bank')} title={t('pub.payout.methodBank')} />
      </fieldset>
      <div className="fld">
        {method === 'upi' ? (
          <>
            <label htmlFor={ids.upi}>{t('pub.payout.upiLabel')}</label>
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
            <label htmlFor={ids.account}>{t('pub.payout.accountLabel')}</label>
            <input
              id={ids.account}
              value={account}
              inputMode="numeric"
              autoComplete="off"
              maxLength={18}
              onChange={(e) => setAccount(e.target.value.replace(/\D/g, '').slice(0, 18))}
              aria-invalid={account.length > 0 && !ACCOUNT_PATTERN.test(account) ? true : undefined}
            />
            <label htmlFor={ids.ifsc}>{t('pub.payout.ifscLabel')}</label>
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
        sendLabel={t('pub.payout.send')}
        checkBeforeSend={() => (valid ? null : t('pub.payout.fillFirst'))}
        hint={t('pub.payout.hint')}
        onComplete={(typed) => void save(typed)}
        submitting={busy}
        submittingLabel={t('pub.payout.saving')}
      />
      <ActionError error={error} />
      <Muted>{t('pub.payout.safe')}</Muted>
    </>
  );
}
