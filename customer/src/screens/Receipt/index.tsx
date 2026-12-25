import { useState } from 'react';
import { Linking, Share, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { PaymentsView } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, ErrorState, Icon, LoadingState, Screen, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { formatStampIst } from '@/lib/format';
import { colors, fonts, radius, shadow } from '@/theme';
import { openSecureSheet } from '@/sheet/openSheet';
import { t2 } from '@/v2/i18n';
import { useMeetingsOn } from '@/v2/live/payParts';
import { useSupport } from '../shared/useSupport';
import { companyLines, useCompany } from '../shared/useCompany';
import { receiptHtml, rupeesExact, rupeesInWords, type ReceiptRow } from './receipt';

type Paid = PaymentsView['paid'][number];

const FOR: Record<string, MessageKey> = {
  job_seeker_fee: 'receipt.forJobSeeker',
  first_hire: 'pay.kind.first_hire',
  placement_fee: 'pay.kind.placement_fee',
  guarantee_upgrade: 'pay.kind.guarantee_upgrade',
  replacement_upgrade: 'pay.kind.replacement_upgrade',
};
const FOR_EN: Record<string, string> = {
  job_seeker_fee: 'Registration fee — 30-day job-offer guarantee',
  first_hire: 'First hire',
  placement_fee: 'Hiring fee',
  guarantee_upgrade: 'Guarantee added',
  replacement_upgrade: 'Replacement salary difference',
};

/**
 * The app with paid interviews: what each payment was for, in English (the PDF) and through t2 on the screen. The job
 * seeker's ₹499 is the interview fee with GST inside it (owner, 25 Dec 2026), not the old registration fee and its promise.
 */
const FOR_MEETINGS: Record<string, string> = {
  job_seeker_fee: 'Interview fee, for up to 3 interviews',
  position_fee: 'Interview fee for a position',
};
const GST_INSIDE = 'Included in the fee';
/** How it was paid, never the server's own word for it. */
const METHOD: Record<string, string> = { upi: 'UPI', upi_direct: 'UPI', gateway_card: 'Card', cash: 'Cash', bank_transfer: 'Bank transfer' };

/** "4 Dec 2026, 12:05 AM" (IST, the stamp without "IST"). */
const when = (iso: string) => formatStampIst(iso).replace(/ IST$/, '');

/**
 * One payment's receipt (7 Dec 2026 redesign, prototype Receipt): what was received, from whom, for
 * what, how and its reference ending — only what the payment record holds. GST "Not added" is shown
 * only for the job seeker's ₹499 (flat, no GST, AGENTS.md §6). Download PDF prints it to a file and
 * opens the share sheet (save to Files, WhatsApp…); Share sends the same words as text. The signed
 * receipt page from the server stays one tap away.
 */
export default function Receipt() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { account, activeProfile } = useAuth();
  const params = useLocalSearchParams<{ paymentId?: string }>();
  const profileId = activeProfile?.id ?? '';
  const payments = useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: !!profileId });
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: !!profileId && activeProfile?.kind === 'job_seeker' });
  const support = useSupport();
  const company = useCompany();
  const meetings = useMeetingsOn();
  const [pdfError, setPdfError] = useState(false);
  const [busy, setBusy] = useState(false);
  const p: Paid | undefined = payments.data?.paid.find((x) => x.id === params.paymentId);
  const header = <AppHeader title={t('receipt.title')} onBack={() => router.back()} />;

  if (payments.isError) {
    return (
      <View style={styles.flex}>
        {header}
        <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />
      </View>
    );
  }
  if (!payments.data) {
    return (
      <View style={styles.flex}>
        {header}
        <LoadingState />
      </View>
    );
  }
  if (!p) {
    return (
      <View style={styles.flex} testID="receipt">
        {header}
        <Screen>
          <Banner tone="warn" message={t('receipt.notFound')} testID="receipt-not-found" />
        </Screen>
      </View>
    );
  }

  const name = (typeof details.data?.values.name === 'string' && details.data.values.name) || activeProfile?.displayName || account?.name || '';
  const from = [name, [activeProfile?.code, account?.phoneLast4 ? `+91 ••••••${account.phoneLast4}` : null].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
  const isJs = p.kind === 'job_seeker_fee';
  const forNow = meetings ? FOR_MEETINGS[p.kind] : undefined;
  const method = p.method ? (METHOD[p.method.toLowerCase()] ?? 'Other') : null;
  const rows: { key: string; label: string; value: string; en: string }[] = [
    ...(p.code ? [{ key: 'no', label: t('receipt.laboura'), value: p.code, en: 'Laboura ref.' }] : []),
    { key: 'date', label: t('receipt.date'), value: when(p.paidAt), en: 'Date' },
    ...(from ? [{ key: 'from', label: t('receipt.from'), value: from, en: 'Received from' }] : []),
    { key: 'for', label: t('receipt.for'), value: forNow ? t2(forNow) : FOR[p.kind] ? t(FOR[p.kind]) : t2('Payment to Laboura'), en: forNow ?? FOR_EN[p.kind] ?? 'Payment to Laboura' },
    ...(method ? [{ key: 'method', label: t('receipt.paidBy'), value: t2(method), en: 'Paid by' }] : []),
    ...(p.referenceLast4 ? [{ key: 'ref', label: t('receipt.reference'), value: `••••••••${p.referenceLast4}`, en: 'Reference' }] : []),
    ...(isJs ? [{ key: 'gst', label: t('receipt.gst'), value: meetings ? t2(GST_INSIDE) : t('receipt.gstNone'), en: 'GST' }] : []),
  ];
  const pdfRows: ReceiptRow[] = rows.map((r) => ({ label: r.en, value: r.key === 'for' ? (forNow ?? FOR_EN[p.kind] ?? 'Payment to Laboura') : r.key === 'method' ? (method ?? '') : r.key === 'gst' ? (meetings ? GST_INSIDE : 'Not charged') : r.value.replace('\n', ', ') }));
  const pdf = () =>
    receiptHtml({ brand: company.legalName, brandLines: companyLines(company, { cin: 'CIN', gstin: 'GSTIN' }), title: 'Receipt', received: 'Payment received', amount: rupeesExact(p.amountPaise), words: rupeesInWords(p.amountPaise), rows: pdfRows, notes: [...(support.email ? [support.email] : []), ...(isJs && !meetings ? ['GST is not charged on the registration fee.'] : []), 'Computer-generated receipt; no signature needed.'] });
  const text = [`Laboura · ${t('receipt.received')}`, rupeesExact(p.amountPaise), ...rows.map((r) => `${r.label}: ${r.value.replace('\n', ', ')}`)].join('\n');

  const download = async () => {
    setPdfError(false);
    setBusy(true);
    try {
      const file = await Print.printToFileAsync({ html: pdf() });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: t('receipt.title') });
      else await Linking.openURL(file.uri);
    } catch {
      setPdfError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.flex} testID="receipt">
      {header}
      <Screen>
        <View style={styles.paper}>
          <Text style={styles.brand} testID="receipt-brand">{company.legalName}</Text>
          {companyLines(company, { cin: t('company.cin'), gstin: t('company.gstin') }).map((line) => (
            <Text key={line} variant="small" style={styles.brandLine}>
              {line}
            </Text>
          ))}
          <View style={styles.receivedRow}>
            <Icon name="check" size={18} color={colors.green} />
            <Text style={styles.received}>{t('receipt.received')}</Text>
          </View>
          <Text style={styles.amount} testID="receipt-amount">
            {rupeesExact(p.amountPaise)}
          </Text>
          <Text variant="muted" testID="receipt-words">
            {rupeesInWords(p.amountPaise)}
          </Text>
          <View style={styles.rows}>
            {rows.map((r, i) => (
              <View key={r.key} style={[styles.row, i < rows.length - 1 && styles.rowLine]} testID={`receipt-${r.key}`}>
                <Text variant="muted" style={styles.label}>
                  {r.label}
                </Text>
                <Text variant="bodyStrong" style={styles.value}>
                  {r.value}
                </Text>
              </View>
            ))}
          </View>
          {support.email ? <Text variant="tiny">{support.email}</Text> : null}
          {isJs && !meetings ? <Text variant="tiny">{t('receipt.gstNote')}</Text> : null}
          <Text variant="tiny">{t('receipt.computer')}</Text>
        </View>
        {pdfError ? <Banner tone="error" message={t('receipt.pdfFailed')} testID="receipt-pdf-error" /> : null}
        <View style={styles.buttons}>
          <Button label={t('receipt.download')} icon={<Icon name="download" size={18} color={colors.white} />} loading={busy} onPress={() => void download()} style={styles.flex} testID="receipt-download" />
          <Button label={t('receipt.share')} variant="secondary" icon={<Icon name="share" size={18} color={colors.blue} />} onPress={() => void Share.share({ message: text }).catch(() => undefined)} style={styles.flex} testID="receipt-share" />
        </View>
        {p.receiptUrl ? (
          <Button label={t('receipt.official')} variant="secondary" onPress={() => void openSecureSheet(p.receiptUrl as string).catch(() => Linking.openURL(p.receiptUrl as string))} testID="receipt-official" />
        ) : null}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  paper: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 20, gap: 6, ...shadow.card },
  brand: { fontFamily: fonts.display800, fontSize: 22, color: colors.navy },
  brandLine: { color: colors.soft },
  receivedRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  received: { fontFamily: fonts.body700, color: colors.green },
  amount: { fontFamily: fonts.display800, fontSize: 34, lineHeight: 46, color: colors.navy },
  rows: { marginTop: 12, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  label: { width: 120 },
  value: { flex: 1 },
  buttons: { flexDirection: 'row', gap: 10 },
});
