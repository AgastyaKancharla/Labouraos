import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { JourneyHit } from '@/api/types';
import { Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { colors, fonts, radius } from '@/theme';
import { BottomSheet } from '../shared/BottomSheet';
import { ContactSheet } from '../shared/ContactSheet';

export const HIT_LONG: Record<JourneyHit['reason'], MessageKey> = {
  no_pickup: 'jobs.hit.no_pickup',
  offer_declined: 'jobs.hit.offer_declined',
  offer_no_reply: 'jobs.hit.offer_no_reply',
  interview_no_show: 'jobs.hit.interview_no_show',
};
export const HIT_SHORT: Record<JourneyHit['reason'], MessageKey> = {
  no_pickup: 'hits.short.no_pickup',
  offer_declined: 'hits.short.offer_declined',
  offer_no_reply: 'hits.short.offer_no_reply',
  interview_no_show: 'hits.short.interview_no_show',
};

/** The hits that count (not reversed), oldest first: hit 1, hit 2, hit 3. */
export function liveHits(hits: JourneyHit[]): JourneyHit[] {
  return hits.filter((h) => !h.reversed).sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * The three hit slots (Home's hits card and the sheet): a used slot is orange with its date and
 * reason, a free one dashed. `count` is the server's count (Home), so the slots are right even
 * before the journey (with the dates) has loaded.
 */
export function HitSlots({ hits, count, max, compact = false }: { hits: JourneyHit[]; count: number; max: number; compact?: boolean }) {
  const { t } = useI18n();
  const live = liveHits(hits);
  return (
    <View style={styles.slots} testID="hit-slots">
      {Array.from({ length: max }, (_, i) => {
        const used = i < count;
        const hit = live[i];
        return used ? (
          <View key={i} style={[styles.slot, styles.slotUsed]} testID={`hit-slot-${i + 1}-used`}>
            <Text style={styles.slotTitle} numberOfLines={1}>
              {hit ? t('hits.slotDay', { n: i + 1, day: formatDayIst(hit.at) }) : t('hits.slot', { n: i + 1 })}
            </Text>
            {hit && compact ? (
              <Text style={styles.slotBody} numberOfLines={2}>
                {t(HIT_SHORT[hit.reason])}
              </Text>
            ) : null}
          </View>
        ) : (
          <View key={i} style={[styles.slot, styles.slotFree]} testID={`hit-slot-${i + 1}-free`}>
            <Text style={styles.freeText}>{t('hits.free')}</Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * "Your hits" (7 Dec 2026 redesign): the 3 slots, what is left, what happened (date and reason;
 * a reversed hit says so), "Think this is wrong? Ask us to check" (the Contact sheet, topic "A hit")
 * and how to avoid hits. The rules are the guide's (AGENTS.md §6); the app only shows them.
 */
export function HitsSheet({ visible, onClose, hits, count, max, amountPaise, code }: {
  visible: boolean;
  onClose: () => void;
  hits: JourneyHit[];
  count: number;
  max: number;
  amountPaise: number | null;
  code: string;
}) {
  const { t } = useI18n();
  const [contact, setContact] = useState(false);
  const newestFirst = [...hits].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <BottomSheet visible={visible} onClose={onClose} title={t('hits.title')} testID="hits-sheet">
        <HitSlots hits={hits} count={count} max={max} />
        <Text testID="hits-rule">{amountPaise ? t('hits.rule', { left: Math.max(0, max - count), amount: rupees(amountPaise) }) : t('hits.rulePlain', { left: Math.max(0, max - count) })}</Text>
        {newestFirst.length ? (
          <View style={styles.gap}>
            <Text variant="label">{t('hits.what')}</Text>
            {newestFirst.map((h) => (
              <View key={h.id} style={[styles.what, h.reversed && styles.whatReversed]} testID={`hits-item-${h.id}`}>
                <Text variant="bodyStrong" style={h.reversed ? styles.struck : undefined}>
                  {t(HIT_LONG[h.reason])}
                </Text>
                <Text variant="muted">{h.reversed ? `${formatDayIst(h.at)} · ${t('hits.reversed')}` : formatDayIst(h.at)}</Text>
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                setContact(true);
              }}
              style={styles.link}
              testID="hits-ask"
            >
              <Text style={styles.linkText}>{t('hits.askCheck')}</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.how}>
          <Text variant="h2">{t('hits.howTitle')}</Text>
          {(['hits.how1', 'hits.how2', 'hits.how3'] as const).map((k, i) => (
            <View key={k} style={styles.howRow}>
              <View style={styles.num}>
                <Text style={styles.numText}>{i + 1}</Text>
              </View>
              <Text style={styles.flex}>{t(k)}</Text>
            </View>
          ))}
          <Text variant="muted">{t('hits.howNote')}</Text>
        </View>
      </BottomSheet>
      <ContactSheet visible={contact} onClose={() => setContact(false)} code={code} topic="hit" />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 10 },
  slots: { flexDirection: 'row', gap: 8 },
  slot: { flex: 1, minHeight: 52, borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 10, justifyContent: 'center' },
  slotUsed: { backgroundColor: colors.crit100, borderWidth: 2, borderColor: colors.orangeRaw },
  slotFree: { borderWidth: 2, borderStyle: 'dashed', borderColor: '#C7D2E6', alignItems: 'center' },
  slotTitle: { fontFamily: fonts.body700, fontSize: 12, color: colors.crit },
  slotBody: { fontFamily: fonts.body400, fontSize: 12, color: colors.ink, marginTop: 2 },
  freeText: { fontFamily: fonts.body400, fontSize: 12, color: colors.soft },
  what: { backgroundColor: colors.crit100, borderRadius: radius.md, padding: 12, gap: 2 },
  whatReversed: { backgroundColor: colors.neutral100 },
  struck: { textDecorationLine: 'line-through', color: colors.soft },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontFamily: fonts.body600, color: colors.blue },
  how: { gap: 10, backgroundColor: colors.neutral100, borderRadius: radius.md, padding: 14 },
  howRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: fonts.body700, color: colors.white, fontSize: 13 },
});
