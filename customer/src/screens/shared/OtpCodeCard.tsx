import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import { PIN_PROOF, type OtpProof, type OtpSent } from '@/api/types';
import { Banner, Button, CodeInput, Text, type ButtonVariant } from '@/components';
import { useI18n } from '@/i18n';
import { formatCountdown } from '@/lib/format';
import { useSignInMode } from './useSignInMode';

export const MAX_RESENDS = 3;
const RESEND_AFTER_MS = 30_000;

interface Props {
  /** Send (or resend, with the previous requestId) the code. */
  send: (resendOf?: string) => Promise<OtpSent>;
  /** Use the typed code; throw to show the error and stay. */
  submit: (proof: OtpProof) => Promise<void>;
  sendLabel: string;
  submitLabel: string;
  /** The confirm button's look; `danger` (red) for a destructive action such as deleting the account. */
  submitVariant?: ButtonVariant;
  /** "Code sent to the number ending 4321." */
  sentText: string;
  /** Checked before the first send; return an error message to stop. */
  beforeSend?: () => string | null;
  /** Shown before the first send (the mobile box, the tick). */
  children?: ReactNode;
  /** "Change number" (mobile forms only). */
  onChangeNumber?: () => void;
  disabled?: boolean;
  /** Only the first Send is greyed out (e.g. until the "Laboura may call me" box is ticked). */
  sendDisabled?: boolean;
  /**
   * One button (Master Guide rev 193): the send button is the only button,
   * and typing the sixth digit submits — no separate confirm button. Used
   * where the code signs or confirms something (a vacancy, updated terms).
   */
  codeSubmits?: boolean;
  /** Words for a failed send or check (the link endpoints have their own; default: the contract's codes). */
  describeError?: (err: unknown) => string;
  /**
   * A step-up to the signed-in customer's own number (register, delete account,
   * accept terms, confirm a vacancy). With signInMode "pin" (owner, 10 Dec 2026)
   * no code is sent: the person types their 4-digit PIN and `submit` gets
   * { requestId: PIN_PROOF, code: pin }.
   */
  stepUp?: boolean;
  /** With `stepUp`: the server needs no proof in pin mode (registration) — one button, no PIN box. */
  pinOptional?: boolean;
  testID: string;
}

/**
 * The OTP pattern from the guide's form rules, used for sign-in, the phone
 * of a Google account, every registration (step-up "register"), confirming a
 * vacancy and deleting the account: Send → type the 6 digits → Verify;
 * Resend unlocks after 30 seconds, at most 3 times. Errors in the person's
 * language from the contract's codes.
 */
export function OtpCodeCard(props: Props) {
  if (props.stepUp) return <StepUpCard {...props} />;
  return <CodeCard {...props} />;
}

function StepUpCard(props: Props) {
  const mode = useSignInMode();
  if (mode === 'pin') return <PinCard {...props} />;
  return <CodeCard {...props} />;
}

/** Pin mode: the 4-digit PIN instead of a WhatsApp code (or, `pinOptional`, just the button). */
function PinCard({ submit, submitLabel, submitVariant = 'primary', children, disabled, sendDisabled, describeError, pinOptional, testID }: Props) {
  const { t } = useI18n();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async (value: string = pin) => {
    if (!pinOptional && value.length !== 4) {
      setError(t('pin.four'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await submit({ requestId: PIN_PROOF, code: pinOptional ? '' : value });
    } catch (err) {
      setError(describeError ? describeError(err) : errorText(t, err));
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap} testID={testID}>
      {children}
      {pinOptional ? null : (
        <>
          <Text variant="muted">{t('pin.confirmTitle')}</Text>
          <CodeInput label={t('pin.enter')} value={pin} onChange={setPin} length={4} secure editable={!busy} testID={`${testID}-pin`} />
        </>
      )}
      <Button
        label={pinOptional ? submitLabel : t('pin.confirm')}
        variant={submitVariant}
        onPress={() => void go()}
        loading={busy}
        disabled={disabled || sendDisabled}
        testID={`${testID}-pin-confirm`}
      />
      {error ? <Banner tone="error" message={error} testID={`${testID}-error`} /> : null}
    </View>
  );
}

/** Mode "otp" (and every code to another person): Send → 6 digits → Verify. */
function CodeCard({ send, submit, sendLabel, submitLabel, submitVariant = 'primary', sentText, beforeSend, children, onChangeNumber, disabled, sendDisabled, codeSubmits, describeError, testID }: Props) {
  const { t } = useI18n();
  const [sent, setSent] = useState<OtpSent | null>(null);
  const [code, setCode] = useState('');
  const [resends, setResends] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resendAt = sent?.resendAvailableAt ? new Date(sent.resendAvailableAt).getTime() : now;
  const waitMs = Math.max(0, resendAt - now);
  const resendsLeft = Math.max(0, Math.min(MAX_RESENDS - resends, sent?.resendsLeft ?? MAX_RESENDS));

  useEffect(() => {
    if (!sent) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sent]);

  const doSend = async (isResend: boolean) => {
    const problem = isResend ? null : (beforeSend?.() ?? null);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy('send');
    setError(null);
    try {
      const result = await send(isResend ? sent?.requestId : undefined);
      setSent({ ...result, resendAvailableAt: result.resendAvailableAt ?? new Date(Date.now() + RESEND_AFTER_MS).toISOString() });
      setNow(Date.now());
      setCode('');
      if (isResend) setResends((n) => n + 1);
    } catch (err) {
      setError(describeError ? describeError(err) : errorText(t, err));
    } finally {
      setBusy(null);
    }
  };

  const doVerify = async (value: string = code) => {
    if (!sent || value.length !== 6) {
      setError(t('otp.enterCode'));
      return;
    }
    setBusy('verify');
    setError(null);
    try {
      await submit({ requestId: sent.requestId, code: value });
    } catch (err) {
      // A wrong code leaves the box empty, ready for the right one.
      const said = describeError ? describeError(err) : errorText(t, err);
      if ((isApiError(err) && err.code === 'OTP_INVALID') || said === t('verr.code')) setCode('');
      setError(said);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap} testID={testID}>
      {!sent ? (
        <>
          {children}
          <Button label={sendLabel} onPress={() => void doSend(false)} loading={busy === 'send'} disabled={disabled || sendDisabled} testID={`${testID}-send`} />
        </>
      ) : (
        <>
          <Text variant="muted">{sentText}</Text>
          <CodeInput label={t('otp.code')} value={code} onChange={setCode} onComplete={(value) => void doVerify(value)} autoFocus testID={`${testID}-code`} />
          {codeSubmits ? (
            busy === 'verify' ? (
              <Text variant="muted" testID={`${testID}-checking`}>
                {t('otp.checking')}
              </Text>
            ) : null
          ) : (
            <Button label={submitLabel} variant={submitVariant} onPress={() => void doVerify()} loading={busy === 'verify'} disabled={disabled} testID={`${testID}-verify`} />
          )}
          <View style={styles.row}>
            {resendsLeft > 0 ? (
              <Button
                label={waitMs > 0 ? t('otp.resendIn', { time: formatCountdown(waitMs) }) : t('otp.resend')}
                variant="secondary"
                disabled={waitMs > 0 || busy !== null}
                onPress={() => void doSend(true)}
                testID={`${testID}-resend`}
                style={styles.flex}
              />
            ) : (
              <Text variant="muted" style={styles.flex} testID={`${testID}-no-resends`}>
                {t('otp.noResendsLeft')}
              </Text>
            )}
            {onChangeNumber ? (
              <Button
                label={t('otp.changeNumber')}
                variant="secondary"
                onPress={() => {
                  setSent(null);
                  setCode('');
                  setError(null);
                  onChangeNumber();
                }}
                testID={`${testID}-change`}
                style={styles.flex}
              />
            ) : null}
          </View>
        </>
      )}
      {error ? <Banner tone="error" message={error} testID={`${testID}-error`} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  flex: { flex: 1 },
});
