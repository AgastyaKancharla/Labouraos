import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, CodeInput, Text } from '@/components';
import type { OtpSent } from '@/api/endpoints';
import { useNoCodeProof, WhenSmsCodes, type NoCodeGate } from '@/api/serverFeatures';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import { formatCountdown } from '@/lib/format';
import { colors, fonts, radius, touch } from '@/theme';
import { ErrorBanner } from './index';
import { ProofGreen, ProofStep } from './ProofStep';
import { proofRequestId } from '@/lib/otp-send';

export const RESEND_WAIT_MS = 30_000;
export const MAX_RESENDS = 3;

/**
 * The owner's OTP in the shop: Send → he reads the code out → Verify;
 * Resend unlocks after 30 seconds, at most 3 times (guide, Forms). Needs
 * signal — the owner has to be there. Codes go on WhatsApp first; with Resend,
 * "Send by SMS" asks for the code by SMS instead (rev 211).
 */
export function OtpStep({ send, verify, intro, sendLabel, verifyLabel, codeLabel, testID = 'otp', initial = null, proof }: {
  send: (previousRequestId?: string, channel?: 'sms') => Promise<OtpSent>;
  verify: (requestId: string, code: string) => Promise<unknown>;
  /** Text above the boxes once sent, e.g. "We sent an OTP to Ganesh (owner, ******3310)…". */
  intro: (sent: OtpSent) => string;
  sendLabel: string;
  verifyLabel: string;
  /** The code box's label; default "Code the owner reads out" (29 Nov: a job seeker's form says so itself). */
  codeLabel?: string;
  testID?: string;
  /** A code already sent (e.g. by saving the vacancy). */
  initial?: OtpSent | null;
  /**
   * NO_CODE_PROOF (13 Dec 2026): when the server says the setting is on for `gate`, this step does not send
   * a code. It asks for a WhatsApp "Hi" from `phone` (the number the link goes to), checks by itself, and calls
   * `onProved` with a marker for the form to keep where it kept the code request id (see `withProofBody`).
   * Off, or without this prop, the step is exactly the code step.
   */
  proof?: { gate: NoCodeGate; phone: string; purpose: string; onProved: (requestIdMarker: string) => void };
}) {
  const { t } = useI18n();
  const noCode = useNoCodeProof(proof?.gate);
  const [provedAt, setProvedAt] = useState<string | null | undefined>(undefined);
  const queue = useOfflineQueue();
  const [sent, setSent] = useState<OtpSent | null>(initial);
  const [sentAt, setSentAt] = useState(() => (initial ? Date.now() : 0));
  const [resends, setResends] = useState(0);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [now, setNow] = useState(() => Date.now());
  const [bySms, setBySms] = useState(false);
  const waiting = sent !== null && now - sentAt < RESEND_WAIT_MS;
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [waiting]);

  async function doSend(channel?: 'sms') {
    setBusy(true);
    setError(null);
    try {
      let fresh = false;
      const result = await queue.live(() => (channel ? send(sent?.otpRequestId, channel) : send(sent?.otpRequestId))).catch((e: unknown) => {
        // 29 Nov (browser test): after 5 minutes (or a server restart) the first code is gone and
        // "Resend" was refused ("no longer active; request a new code") with no way on. Ask for a new one.
        if (!sent || !/no longer active/i.test(String((e as { message?: unknown } | null)?.message ?? ''))) throw e;
        fresh = true;
        return queue.live(() => (channel ? send(undefined, channel) : send(undefined)));
      });
      if (fresh) setResends(0);
      else if (sent) setResends((n) => n + 1);
      setBySms(channel === 'sms');
      setSent(result);
      setSentAt(Date.now());
      setNow(Date.now());
      setCode('');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function doVerify(value = code) {
    if (!sent || value.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await queue.live(() => verify(sent.otpRequestId, value));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  if (proof && noCode) {
    if (provedAt !== undefined) return <ProofGreen provedAt={provedAt} testID={`${testID}-proved`} />;
    return (
      <ProofStep
        key={`${proof.phone}:${proof.purpose}`}
        testID={testID}
        phone={proof.phone}
        purpose={proof.purpose}
        onProved={(p) => {
          setProvedAt(p.provedAt);
          proof.onProved(proofRequestId(p.method));
        }}
      />
    );
  }
  if (!sent) {
    return (
      <View style={styles.gap}>
        <Button label={sendLabel} loading={busy} onPress={() => void doSend()} testID={`${testID}-send`} />
        <ErrorBanner error={error} />
      </View>
    );
  }
  return (
    <View style={styles.box} testID={`${testID}-sent`}>
      <Text>{intro(sent)}</Text>
      {bySms ? <Text variant="muted" testID={`${testID}-by-sms`}>{t('otp.sentBySms')}</Text> : null}
      <CodeInput value={code} onChange={setCode} label={codeLabel ?? t('selling.otpCode')} onComplete={(v) => void doVerify(v)} testID={`${testID}-code`} />
      <Text variant="muted" testID={`${testID}-resend-note`}>
        {waiting
          ? t('selling.resendIn', { time: formatCountdown(RESEND_WAIT_MS - (now - sentAt)) })
          : resends >= MAX_RESENDS
            ? t('selling.noMoreResends')
            : ''}
      </Text>
      <View style={styles.row}>
        <Button
          label={t('selling.resend')}
          variant="secondary"
          style={styles.flex}
          disabled={waiting || resends >= MAX_RESENDS || busy}
          onPress={() => void doSend()}
          testID={`${testID}-resend`}
        />
        <Button label={verifyLabel} style={styles.flex} disabled={code.length !== 6} loading={busy} onPress={() => void doVerify()} testID={`${testID}-verify`} />
      </View>
      {!waiting && resends < MAX_RESENDS ? (
        // Only while SMS is on (production 4 Dec: WhatsApp only, SMS_PROVIDER_MODE=off).
        <WhenSmsCodes>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('otp.sendBySms')}
            disabled={busy}
            onPress={() => void doSend('sms')}
            style={styles.sms}
            testID={`${testID}-sms`}
          >
            <Text style={styles.smsText}>{t('otp.sendBySms')}</Text>
          </Pressable>
        </WhenSmsCodes>
      ) : null}
      <ErrorBanner error={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: 10 },
  box: { gap: 10, padding: 14, borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  strong: { fontFamily: fonts.body700 },
  sms: { minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
  smsText: { fontFamily: fonts.body700, fontSize: 13, color: colors.blue, textDecorationLine: 'underline' },
});
