import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { useI18n } from '@/i18n';
import { ACCOUNT_PATTERN, IFSC_PATTERN, UPI_PATTERN } from '@/screens/Verify/PartnerSteps';
import { stepErrorText } from '@/verify/errors';
import { useStepsApi } from '@/verify/StepsApiProvider';
import { tokenFromLink } from '@/verify/stepsApi';
import type { PartnerPayout } from '@/verify/types';
import { t2 } from '../i18n';
import { Btn, Input, Note, Seg, Txt } from '../ui';

const UPI = 'UPI ID';
const BANK = 'Bank account';
const RESEND_AFTER_MS = 30_000;
const NOT_SENT = 'We could not send the code on WhatsApp. Check that this number has WhatsApp and try again, or call Laboura.';

/**
 * Where Laboura sends a person's money, typed by the person: a UPI ID or a bank account, saved only with a WhatsApp code
 * to the number on their record. It uses the person's own payout link, so the name check and the 48-hour wait stay the
 * server's. Drawn only while the server sends codes (`pinNeedsCode`); before that the team does it on a call.
 * What is typed is never kept on the phone: after saving only the server's masked copy shows.
 */
export function PayoutForm({ profileId, onSaved, startOpen = false }: { profileId: string; onSaved: () => void; /** Drawn after a "Change" link: the form shows at once, with no button of its own first. */ startOpen?: boolean }) {
  const api = useCustomerApi();
  const steps = useStepsApi();
  const { t } = useI18n();
  const [open, setOpen] = useState(startOpen);
  const [method, setMethod] = useState(UPI);
  const [upiId, setUpiId] = useState('');
  const [account, setAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [againAt, setAgainAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What was wrong with a box is no longer true once the person types in it again.
  const typed = (set: (text: string) => void) => (text: string) => {
    setError(null);
    set(text);
  };
  const [saved, setSaved] = useState<{ maskedValue: string; status: string } | null>(null);

  useEffect(() => {
    if (!requestId) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [requestId]);
  const waitSeconds = Math.max(0, Math.ceil((againAt - now) / 1000));

  const details: PartnerPayout | null =
    method === UPI
      ? UPI_PATTERN.test(upiId.trim())
        ? { method: 'upi', upiId: upiId.trim() }
        : null
      : ACCOUNT_PATTERN.test(account) && IFSC_PATTERN.test(ifsc)
        ? { method: 'bank', accountNumber: account, ifsc }
        : null;

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      // A wrong code leaves the box empty: it takes six digits, so nothing more could be typed.
      if (stepErrorText(t, err) === t('verr.code')) setCode('');
      if (isApiError(err) && err.code === 'CODE_NOT_DELIVERED') setError(NOT_SENT);
      else setError(isApiError(err) && err.isNetworkError ? errorText(t, err) : stepErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const send = () => {
    if (!details) {
      setError(method === UPI ? 'Type your UPI ID, like name@okaxis.' : 'Type the bank account number and the 11-letter IFSC.');
      return;
    }
    void run(async () => {
      const token = link ?? tokenFromLink((await api.payoutLink(profileId)).url);
      if (!token) throw new Error('no payout link');
      setLink(token);
      const sent = await steps.sendPayoutOtp(token);
      setRequestId(sent.requestId);
      setCode('');
      setNow(Date.now());
      setAgainAt(Date.now() + RESEND_AFTER_MS);
    });
  };

  const save = () => {
    if (!details || !link || !requestId || code.length !== 6) return;
    void run(async () => {
      const result = await steps.submitPayout(link, requestId, code, details);
      setUpiId('');
      setAccount('');
      setIfsc('');
      setCode('');
      // The link is used up; another change starts with a new one.
      setLink(null);
      setRequestId(null);
      setSaved(result);
      onSaved();
    });
  };

  if (saved) {
    return (
      <View testID="payout-saved">
        <Note tone={saved.status === 'flagged' ? 'warn' : 'ok'}>
          {saved.status === 'flagged'
            ? "The name on this account is not the name we have. Laboura's finance team will check it and call you."
            : t2('Saved: {value}. For your safety, new details are used 48 hours after you change them.', { value: saved.maskedValue })}
        </Note>
      </View>
    );
  }
  if (!open) return <Btn label="Add or change payout details" variant="line" onPress={() => setOpen(true)} testID="payout-open" />;
  return (
    <View style={{ gap: 12 }} testID="payout-form">
      <Txt v="small" muted>
        It must be in your own name. We check it against your name before any money is sent.
      </Txt>
      {requestId ? (
        <>
          <Txt v="small" testID="payout-code-where">
            We sent a 6-digit code on WhatsApp to your registered number. Type it to save.
          </Txt>
          <Input label="6-digit code" value={code} onChangeText={typed((text) => setCode(text.replace(/\D/g, '').slice(0, 6)))} placeholder="6 digits" keyboardType="number-pad" testID="payout-code" />
        </>
      ) : (
        <>
          <Seg
            options={[UPI, BANK]}
            value={method}
            onChange={(next) => {
              setMethod(next);
              setError(null);
            }}
          />
          {method === UPI ? (
            <Input label="UPI ID" value={upiId} onChangeText={typed(setUpiId)} placeholder="name@okaxis" keyboardType="email-address" maxLength={320} testID="payout-upi" />
          ) : (
            <>
              <Input label="Bank account number" value={account} onChangeText={typed((text) => setAccount(text.replace(/\D/g, '').slice(0, 18)))} keyboardType="number-pad" testID="payout-account" />
              <Input label="IFSC" value={ifsc} onChangeText={typed((text) => setIfsc(text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11)))} placeholder="HDFC0001234" testID="payout-ifsc" />
            </>
          )}
        </>
      )}
      {error ? (
        <View testID="payout-error">
          <Note tone="bad">{error}</Note>
        </View>
      ) : null}
      {requestId ? (
        <>
          <Btn label={busy ? 'Please wait' : 'Save'} onPress={save} disabled={busy || code.length !== 6} testID="payout-save" />
          <Btn label={waitSeconds > 0 ? t2('Send again in {n} seconds', { n: waitSeconds }) : 'Send the code again'} variant="line" onPress={send} disabled={busy || waitSeconds > 0} testID="payout-again" />
        </>
      ) : (
        <Btn label={busy ? 'Please wait' : 'Send a code to save'} onPress={send} disabled={busy} testID="payout-send" />
      )}
    </View>
  );
}
