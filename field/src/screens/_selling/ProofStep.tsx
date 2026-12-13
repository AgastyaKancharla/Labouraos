import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useEndpoints } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { useServerFeatures } from '@/api/serverFeatures';
import { Banner, Button, Text } from '@/components';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import { formatTimeIst } from '@/lib/format';

const isValidMobile = (digits: string) => /^[6-9]\d{9}$/.test(digits);
const maskNumber = (digits: string) => `******${digits.slice(-4)}`;
/** Laboura's number from /health (91 and 10 digits) as "+91 98450 12345", or null when it is not known. */
export function displayWhatsappNumber(raw: string | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  const m = /^91(\d{5})(\d{5})$/.exec(digits);
  return m ? `+91 ${m[1]} ${m[2]}` : null;
}

/** Ask again this often while waiting for the "Hi" (the Check button also works by hand). */
export const PROOF_POLL_MS = 4000;
/** Stops asking by itself after this long. */
export const PROOF_POLL_MAX_MS = 10 * 60_000;

/**
 * NO_CODE_PROOF (13 Dec 2026), Laboura Field: proving a number without a code. The owner or job
 * seeker is in front of the agent: "send Hi to the Laboura WhatsApp number from your phone". A Check
 * button asks the server (which only reads what WhatsApp told it) and does so again by itself every
 * few seconds. The agent never ticks for the person.
 *
 * A recorded call is NOT offered here: a call from Laboura Field goes only to a business already on
 * file (FA18), never to a new person's number. No WhatsApp on that phone means paper, said plainly.
 */
export function ProofStep({ phone, purpose, onProved, testID = 'proof' }: {
  /** The number the link goes to: the WhatsApp number when one was typed, else the mobile (10 digits). */
  phone: string;
  /** Counts the lookup server-side (job_seeker, business_contact, referral). */
  purpose: string;
  onProved: (proof: { method: 'whatsapp_inbound'; provedAt: string | null; phone: string }) => void;
  testID?: string;
}) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  const laboura = displayWhatsappNumber(useServerFeatures().data?.whatsappNumber);
  const [busy, setBusy] = useState(false);
  const [notYet, setNotYet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(true);
  const inFlight = useRef(false);
  // A Check pressed while the automatic check is still out is answered by that same answer.
  const manualWaiting = useRef(false);
  const alive = useRef(true);
  const onProvedRef = useRef(onProved);
  const ready = isValidMobile(phone);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    onProvedRef.current = onProved;
  });

  const check = useCallback(
    async (manual: boolean) => {
      if (!ready) return;
      if (inFlight.current) {
        if (manual) {
          manualWaiting.current = true;
          setBusy(true);
        }
        return;
      }
      inFlight.current = true;
      if (manual) setBusy(true);
      try {
        const answer = await queue.live(() => selling.checkNumberProof(phone, purpose));
        if (!alive.current) return;
        if (answer.whatsapp.proved) {
          onProvedRef.current({ method: 'whatsapp_inbound', provedAt: answer.whatsapp.provedAt, phone });
          return;
        }
        setError(null);
        // An automatic answer never wipes the "Not yet" the agent asked for by pressing Check.
        if (manual || manualWaiting.current) setNotYet(true);
      } catch (e) {
        if (alive.current && (manual || manualWaiting.current)) setError(isApiError(e) ? e.message : t('proof.error'));
      } finally {
        manualWaiting.current = false;
        inFlight.current = false;
        if (alive.current) setBusy(false);
      }
    },
    [ready, phone, purpose, queue, selling, t],
  );

  useEffect(() => {
    if (!ready || !polling) return;
    const first = setTimeout(() => void check(false), 0);
    const every = setInterval(() => void check(false), PROOF_POLL_MS);
    const stop = setTimeout(() => setPolling(false), PROOF_POLL_MAX_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      clearTimeout(stop);
    };
    // The loop restarts only for another number or purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, polling, phone, purpose]);

  if (!ready) return <Text variant="small" testID={`${testID}-need-number`}>{t('proof.needNumber')}</Text>;
  return (
    <View style={styles.box} testID={`${testID}-ask`}>
      <Text>{t('proof.askHi', { number: maskNumber(phone) })}</Text>
      {laboura ? (
        <Button
          variant="secondary"
          label={t('proof.openWhatsapp', { number: laboura })}
          onPress={() => void Linking.openURL(`https://wa.me/${laboura.replace(/\D/g, '')}?text=Hi`)}
          testID={`${testID}-whatsapp`}
        />
      ) : null}
      <Button label={t('proof.check')} loading={busy} onPress={() => void check(true)} testID={`${testID}-check`} />
      <Text variant="muted" accessibilityLiveRegion="polite" testID={`${testID}-status`}>
        {notYet ? t('proof.notYet') : polling ? t('proof.autoRefresh') : t('proof.stopped')}
      </Text>
      <Text variant="muted" testID={`${testID}-paper`}>{t('proof.paper')}</Text>
      {error ? <Banner tone="error" message={error} testID={`${testID}-error`} /> : null}
    </View>
  );
}

/** The green line once the number is proved: "Number proved: WhatsApp message received 10:42". */
export function ProofGreen({ provedAt, testID = 'proof-green' }: { provedAt: string | null; testID?: string }) {
  const { t } = useI18n();
  return <Banner tone="ok" message={t('proof.green', { time: provedAt ? formatTimeIst(provedAt) : '' }).trim()} testID={testID} />;
}

const styles = StyleSheet.create({
  box: { gap: 10 },
});
