import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { apiBaseUrl } from '@/api/config';
import { Banner, Button, Card, ErrorState, ListRow, LoadingState, Text, TextField } from '@/components';
import { Checkbox } from '@/components/form';
import { useI18n } from '@/i18n';
import { formatStampIst } from '@/v2/i18n/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { stepErrorText } from '@/verify/errors';
import { LegalBox } from '@/verify/LegalBox';
import { useReadGate } from '@/v2/live/consentParts';
import { t2 } from '@/v2/i18n';
import { useStepsApi } from '@/verify/StepsApiProvider';
import { agreementCopyUrl, isLinkUsed, openWithoutCode } from '@/verify/stepsApi';
import type { AgreementDetails, OwnerPhotoState, SignedAgreement } from '@/verify/types';
import { useRun } from '@/verify/useRun';
import type { FlowProps } from './JobSeekerSteps';
import { OtpCodeCard } from '../shared/OtpCodeCard';
import { OwnerPhotos } from './OwnerPhotos';

/**
 * The business agreement inside the app (P04 / P04b). The owner signs on
 * their own phone by a code sent to the business's number for this link —
 * never the field agent. The numbers are the ones frozen on the link. Their
 * name and three ticks (terms, authority, call recording; v1.1) come first;
 * "Send code to sign" sends the code and typing it signs (rev 193: one
 * button). After signing it shows when, and the signed copy. When the server opened the link without
 * a code (its page gate), "Sign the agreement" signs at once, as on the link page.
 */
const noCodeToAsk = () => undefined;

type Row = [string, string];
/** `planRows`: what a business pays, in this app's own words, in place of the first hire and the fee after it. */
type AgreementProps = FlowProps & { planRows?: (d: AgreementDetails) => Row[] };

export function AgreementSteps({ token, onFinished, moneyLater, planRows }: AgreementProps) {
  const { t } = useI18n();
  const api = useStepsApi();
  const details = useQuery({ queryKey: ['verify', 'agreement', token], queryFn: () => api.agreementDetails(token), retry: false });
  const used = isLinkUsed(details.error);
  const signedQuery = useQuery({ queryKey: ['verify', 'agreement-signed', token], queryFn: () => api.agreementSigned(token), enabled: used, retry: false });
  const [signed, setSigned] = useState<SignedAgreement | null>(null);
  // The owner's name from the link is filled in; they can change it.
  const [typedName, setName] = useState<string | null>(null);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreeAuthority, setAgreeAuthority] = useState(false);
  const [agreeRecording, setAgreeRecording] = useState(false);
  const name = typedName ?? details.data?.ownerName ?? '';
  // Rev 211 (B1): the owner's two live photos come first; signing waits for both.
  const [photos, setPhotos] = useState<OwnerPhotoState | null>(null);

  const signing = useRun(noCodeToAsk);
  // The ticks and the signature wait until the end of the agreement was reached.
  const textKey = details.data ? `${details.data.version}:${(details.data.agreementBodyHtml ?? details.data.agreementTermsHtml ?? '').length}` : null;
  const gate = useReadGate(textKey, () => {
    setAgreeTerms(false);
    setAgreeAuthority(false);
    setAgreeRecording(false);
  });

  const done = signed ?? signedQuery.data ?? null;
  if (done) {
    return (
      <View style={styles.gap} testID="agree-signed">
        <Banner tone="ok" title={t('agree.signed', { name: done.signedName })} />
        <Card>
          <ListRow title={t('agree.signedAt')} subtitle={formatStampIst(done.signedAt)} />
          <ListRow title={t('agree.download')} onPress={() => void Linking.openURL(agreementCopyUrl(apiBaseUrl(), token))} last testID="agree-copy" />
        </Card>
        {/* 1–2 Dec 2026: after signing, the ₹499 first hire is the next step (then profiles on WhatsApp). */}
        {moneyLater !== undefined ? (
          moneyLater
        ) : (
          <>
            <Text variant="muted">{t('agree.nextFirstHire')}</Text>
            <Button label={t('agree.toFirstHire')} arrow onPress={() => router.replace(routes.firstHire)} testID="agree-first-hire" />
            <Button label={t('verify.backHome')} variant="secondary" onPress={onFinished} testID="agree-home" />
          </>
        )}
      </View>
    );
  }
  if (details.isLoading || (used && signedQuery.isLoading)) return <LoadingState />;
  if (details.isError || !details.data) return <ErrorState error={signedQuery.error ?? details.error} onRetry={() => void details.refetch()} />;
  const d = details.data;
  const ownerPhotos = photos ?? d.ownerPhotos ?? null;
  const photosDone = !ownerPhotos || (ownerPhotos.selfie && ownerPhotos.shop);
  const ready = gate.read && photosDone && name.trim().length >= 2 && agreeTerms && agreeAuthority && agreeRecording;
  const fee = d.terms.feePercent;
  const gstOn = d.terms.gstPercent > 0;
  const bypassPercent = Math.round(fee * (100 + d.terms.noBypassPenaltyPercent)) / 100;
  // 1 Dec 2026: agreement 1.3+ asks for the ₹499 first hire; GST shows only once Laboura is GST-registered (gstPercent > 0).
  const paidAfterSelecting = (): Row[] => [
    ...(d.firstHire ? ([[t('agree.firstHire'), t('agree.firstHireText', { amount: rupees(d.firstHire.feePaise), days: d.firstHire.refundDays, fee })]] as Row[]) : []),
    [t('agree.fee'), d.firstHire ? (gstOn ? t('agree.feeTextLater', { fee, gst: d.terms.gstPercent }) : t('agree.feeTextLaterNoGst', { fee })) : gstOn ? t('agree.feeText', { fee, gst: d.terms.gstPercent }) : t('agree.feeTextNoGst', { fee })],
  ];
  const items: Row[] = [
    ...(planRows ? planRows(d) : paidAfterSelecting()),
    [d.firstHire ? t('agree.replacementWith', { fee }) : t('agree.replacement'), t('agree.replacementText', { days: d.guarantee.replacementWindowDays, count: d.guarantee.maxFreeReplacements })],
    [t('agree.refund', { days: d.guarantee.replacementSearchDays }), t('agree.refundText')],
    [t('agree.noBypass'), gstOn ? t('agree.noBypassText', { months: d.terms.noBypassMonths, percent: bypassPercent }) : t('agree.noBypassTextNoGst', { months: d.terms.noBypassMonths, percent: bypassPercent })],
    [t('agree.employer'), t('agree.employerText')],
  ];

  return (
    <View style={styles.gap} testID="agree">
      <Text variant="h1">{t('agree.title', { business: d.businessName })}</Text>
      <Card>
        {items.map(([title, text], i) => (
          <ListRow key={title} title={title} subtitle={text} last={i === items.length - 1} />
        ))}
      </Card>
      <LegalBox summaryHtml={d.agreementSummaryHtml} bodyHtml={d.agreementBodyHtml ?? d.agreementTermsHtml} version={d.version} kind="business_agreement" hash={textKey} read={gate.read} onReadEnd={gate.markRead} changed={gate.changed} testID="agree-legal" />
      {ownerPhotos ? <OwnerPhotos token={token} state={ownerPhotos} onChange={setPhotos} /> : null}
      <TextField label={t('agree.name')} value={name} onChangeText={setName} autoComplete="name" maxLength={80} testID="agree-name" />
      <Checkbox label={t('agree.agreeTerms')} checked={agreeTerms} onChange={setAgreeTerms} disabled={!gate.read} testID="agree-tick-terms" />
      <Checkbox label={t('agree.authority')} checked={agreeAuthority} onChange={setAgreeAuthority} disabled={!gate.read} testID="agree-tick-authority" />
      <Checkbox label={t('agree.agreeRecording')} checked={agreeRecording} onChange={setAgreeRecording} disabled={!gate.read} testID="agree-tick-recording" />
      {!ready ? <Text variant="muted">{!gate.read ? t2('Read to the end first') : !photosDone ? t('owner.missing') : t('agree.fillFirst')}</Text> : null}
      {openWithoutCode(d) ? (
        <>
          {signing.error ? <Banner tone="error" message={signing.error} testID="agree-sign-error" /> : null}
          <Button
            label={t('bizHome.signAgreement')}
            disabled={!ready}
            loading={signing.busy}
            onPress={() =>
              void signing.run(async () => {
                const result = await api.signAgreementWithoutCode(token, name.trim());
                setSigned({ signedAt: result.signedAt, signedName: name.trim(), businessName: d.businessName });
              })
            }
            testID="agree-sign"
          />
        </>
      ) : (
        <>
          {ready ? <Text variant="muted">{t('agree.codeSigns', { phone: d.maskedPhone })}</Text> : null}
          <OtpCodeCard
            testID="agree-otp"
            send={() => api.sendLinkOtp(token)}
            submit={async (proof) => {
              if (!ready) throw new Error('NOT_READY');
              const result = await api.signAgreement(token, proof.requestId, proof.code, name.trim());
              setSigned({ signedAt: result.signedAt, signedName: name.trim(), businessName: d.businessName });
            }}
            sendLabel={t('agree.sendToSign')}
            submitLabel={t('agree.sendToSign')}
            sentText={t('agree.codeSigns', { phone: d.maskedPhone })}
            disabled={!ready}
            codeSubmits
            describeError={(err) => stepErrorText(t, err)}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: 14 } });
