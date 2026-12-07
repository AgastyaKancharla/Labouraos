import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { Journey, JourneyEntry } from '@/api/types';
import { Banner, Button, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { countdown } from '@/lib/countdown';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { colors, fonts, radius } from '@/theme';
import { BottomSheet } from '../shared/BottomSheet';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/** "₹16,000 – ₹18,000 a month" (or one amount). */
export function salaryRange(e: Pick<JourneyEntry, 'salaryMinPaise' | 'salaryMaxPaise' | 'salaryPeriod'>, t: T): string | null {
  if (!e.salaryMinPaise && !e.salaryMaxPaise) return null;
  const per = e.salaryPeriod === 'daily' ? t('form.perDayShort') : t('form.perMonthShort');
  const range = e.salaryMinPaise && e.salaryMaxPaise && e.salaryMaxPaise !== e.salaryMinPaise ? `${rupees(e.salaryMinPaise)} – ${rupees(e.salaryMaxPaise)}` : rupees((e.salaryMinPaise || e.salaryMaxPaise) as number);
  return `${range}${per}`;
}

/** The interview's time and kind: "Wed 9 Dec · 11:00 AM · walk-in". */
export function interviewWhen(e: Pick<JourneyEntry, 'startsAt' | 'interviewType'>, t: T): string | null {
  if (!e.startsAt) return null;
  const kind = e.interviewType === 'phone' ? t('offer.phone') : e.interviewType === 'in_person' ? t('offer.walkIn') : null;
  return [formatDayIst(e.startsAt), formatTimeIst(e.startsAt), kind].filter(Boolean).join(' · ');
}

/**
 * Yes / No to an offer (7 Dec 2026 redesign, the offer link's rules, POST …/reply). No is sent as it
 * is; when the server answers 409 CONFIRM_HIT (a "no" to a suitable offer is a hit) the sheet shows
 * "Saying No is a hit" with the server's count, and only "Say No anyway" sends it with confirmHit.
 * Never the business name (no-bypass): that comes after Yes.
 */
export function useOfferReply(profileId: string, entry: JourneyEntry | null, onDone?: (answer: 'yes' | 'no') => void) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState<{ now: number; max: number } | null>(null);
  const reply = useMutation({
    mutationFn: (input: { answer: 'yes' | 'no'; confirmHit?: boolean }) => api.replyToOffer(profileId, entry!.interviewId as string, input),
    onSuccess: (journey: Journey, input) => {
      client.setQueryData(queryKeys.journey(profileId), journey);
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
      setConfirm(null);
      onDone?.(input.answer);
    },
    onError: (err) => {
      if (isApiError(err) && err.code === 'CONFIRM_HIT') {
        const now = err.field<number>('hitsNow');
        const max = err.field<number>('hitsMax');
        setConfirm({ now: (typeof now === 'number' ? now : 0) + 1, max: typeof max === 'number' ? max : 3 });
      }
    },
  });
  const error = reply.error && !(isApiError(reply.error) && reply.error.code === 'CONFIRM_HIT') ? reply.error : null;
  return { reply, confirm, setConfirm, error };
}

/** "No makes it hit 2 of 3 and ends your ₹499 refund." (the amount only when Home has told us it). */
export function hitBody(t: T, confirm: { now: number; max: number }, refundPaise: number | null): string {
  return refundPaise ? t('offer.hitBody', { now: confirm.now, max: confirm.max, amount: rupees(refundPaise) }) : t('offer.hitBodyPlain', { now: confirm.now, max: confirm.max });
}

export function OfferSheet({ visible, onClose, profileId, entry, refundPaise }: { visible: boolean; onClose: () => void; profileId: string; entry: JourneyEntry | null; refundPaise: number | null }) {
  const { t } = useI18n();
  const now = useNow();
  const { reply, confirm, setConfirm, error } = useOfferReply(profileId, entry, () => onClose());
  if (!entry) return null;
  const left = countdown(entry.replyDueAt, now);
  const salary = salaryRange(entry, t);
  const when = interviewWhen(entry, t);
  const close = () => {
    setConfirm(null);
    onClose();
  };
  const rows: [MessageKey, string | null][] = [
    ['offer.job', entry.trade],
    ['offer.salary', salary],
    ['offer.area', entry.area],
    ['offer.interview', when],
  ];
  return (
    <BottomSheet visible={visible} onClose={close} testID="offer-sheet">
      {confirm ? (
        <View style={styles.gap} testID="offer-confirm-hit">
          <View style={styles.warnIcon}>
            <Text style={styles.warnMark}>!</Text>
          </View>
          <Text variant="h1">{t('offer.hitTitle')}</Text>
          <Text>{hitBody(t, confirm, refundPaise)}</Text>
          {error ? <Banner tone="error" message={errorText(t, error)} /> : null}
          <View style={styles.row}>
            <Button label={t('offer.goBack')} variant="secondary" onPress={() => setConfirm(null)} style={styles.flex} testID="offer-go-back" />
            <Button label={t('offer.noAnyway')} variant="danger" loading={reply.isPending} onPress={() => reply.mutate({ answer: 'no', confirmHit: true })} style={styles.flex} testID="offer-no-anyway" />
          </View>
        </View>
      ) : (
        <View style={styles.gap}>
          {entry.replyDueAt ? (
            <View style={styles.due} testID="offer-reply-by">
              <Text style={styles.dueText}>
                {[t('offer.replyBy', { day: formatDayIst(entry.replyDueAt), time: formatTimeIst(entry.replyDueAt) }), left ? t(left.key, left.params) : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ) : null}
          <Text variant="h1">{t('offer.title')}</Text>
          <Text variant="muted">{t('offer.intro')}</Text>
          <View style={styles.table}>
            {rows
              .filter(([, v]) => !!v)
              .map(([k, v], i, all) => (
                <View key={k} style={[styles.tr, i < all.length - 1 && styles.trLine]}>
                  <Text variant="muted" style={styles.th}>
                    {t(k)}
                  </Text>
                  <Text variant="bodyStrong" style={styles.flex}>
                    {v}
                  </Text>
                </View>
              ))}
          </View>
          <Banner tone="ok" message={t('offer.matches')} />
          <Text variant="muted">{t('offer.afterYes')}</Text>
          {error ? <Banner tone="error" message={errorText(t, error)} testID="offer-error" /> : null}
          {entry.canReply && entry.interviewId ? (
            <View style={styles.row}>
              <Button label={t('offer.yes')} loading={reply.isPending && reply.variables?.answer === 'yes'} disabled={reply.isPending} onPress={() => reply.mutate({ answer: 'yes' })} style={styles.grow} testID="offer-yes" />
              <Button label={t('offer.no')} variant="secondary" loading={reply.isPending && reply.variables?.answer === 'no'} disabled={reply.isPending} onPress={() => reply.mutate({ answer: 'no' })} style={styles.flex} testID="offer-no" />
            </View>
          ) : null}
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  grow: { flex: 2 },
  due: { alignSelf: 'flex-start', backgroundColor: colors.amber100, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
  dueText: { fontFamily: fonts.body600, fontSize: 13, color: colors.amber },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14 },
  tr: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  trLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  th: { width: 84 },
  warnIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.crit100, alignItems: 'center', justifyContent: 'center' },
  warnMark: { fontFamily: fonts.display800, fontSize: 26, color: colors.crit },
});
