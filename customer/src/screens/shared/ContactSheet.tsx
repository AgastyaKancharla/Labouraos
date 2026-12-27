import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import type { ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { Icon, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius } from '@/theme';
import { BottomSheet } from './BottomSheet';
import { callUrl, emailUrl, openUrl, useSupport } from './useSupport';

/** What the person writes about. `en` goes into the email subject (the team reads English). */
export type ContactTopic = 'interview' | 'payment' | 'hit' | 'details' | 'vacancy' | 'staff' | 'referral' | 'earnings' | 'fraud' | 'other';

const TOPIC: Record<ContactTopic, { label: MessageKey; en: string }> = {
  interview: { label: 'contact.topic.interview', en: 'My interview' },
  payment: { label: 'contact.topic.payment', en: 'Payment or refund' },
  hit: { label: 'contact.topic.hit', en: 'A hit' },
  details: { label: 'contact.topic.details', en: 'My details' },
  vacancy: { label: 'contact.topic.vacancy', en: 'My vacancy' },
  staff: { label: 'contact.topic.staff', en: 'My staff' },
  referral: { label: 'contact.topic.referral', en: 'A referral' },
  earnings: { label: 'contact.topic.earnings', en: 'My earnings' },
  fraud: { label: 'contact.topic.fraud', en: 'Report a fraud' },
  other: { label: 'contact.topic.other', en: 'Something else' },
};

const TOPICS_BY_KIND: Record<ProfileKind | 'none', ContactTopic[]> = {
  job_seeker: ['interview', 'payment', 'hit', 'details', 'other'],
  business: ['vacancy', 'interview', 'staff', 'payment', 'details', 'other'],
  referral_partner: ['referral', 'earnings', 'details', 'other'],
  none: ['details', 'other'],
};

/** "<topic> · <code>" — the email subject the app writes for him. */
export function contactSubject(topic: ContactTopic, code: string): string {
  return code ? `${TOPIC[topic].en} · ${code}` : TOPIC[topic].en;
}

/**
 * "Contact Laboura" (7 Dec 2026 redesign, every role): his ID with Copy, what it is about, then
 * Call (the dialler) or Email (the mail app, subject "<topic> · <ID>"). Phone and email come from
 * the server (GET /config `support`); one that is not set is not shown, and with neither the sheet
 * points to Help. No call-back request here (that stays in Help).
 */
export function ContactSheet({ visible, onClose, code, topic: startTopic }: { visible: boolean; onClose: () => void; code: string; topic?: ContactTopic }) {
  const { t } = useI18n();
  const { activeProfile } = useAuth();
  const support = useSupport();
  const topics = TOPICS_BY_KIND[activeProfile?.kind ?? 'none'];
  const [topic, setTopic] = useState<ContactTopic>(startTopic ?? topics[0]);
  const [copied, setCopied] = useState(false);
  // Each opening starts on its own topic (state reset while rendering, not in an effect).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setTopic(startTopic ?? topics[0]);
      setCopied(false);
    }
  }
  const shownTopics = topics.includes(topic) ? topics : [topic, ...topics];

  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('contact.title')} testID="contact-sheet">
      <Text variant="muted">{t('contact.intro')}</Text>
      {code ? (
        <View style={styles.idBox}>
          <View style={styles.flex}>
            <Text variant="tiny">{t('contact.yourId')}</Text>
            <Text style={styles.id} testID="contact-code">
              {code}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copied ? t('contact.copied') : t('contact.copy')}
            onPress={() => void Clipboard.setStringAsync(code).then(() => setCopied(true))}
            style={styles.copy}
            testID="contact-copy"
          >
            <Icon name={copied ? 'check' : 'copy'} size={18} color={colors.navy} />
            <Text style={styles.copyText}>{copied ? t('contact.copied') : t('contact.copy')}</Text>
          </Pressable>
        </View>
      ) : null}

      {support.email ? (
        <View style={styles.gap}>
          <Text variant="bodyStrong">{t('contact.about')}</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {shownTopics.map((k) => {
              const on = k === topic;
              return (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => setTopic(k)}
                  style={[styles.chip, on && styles.chipOn]}
                  testID={`contact-topic-${k}`}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{t(TOPIC[k].label)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text variant="tiny">{t('contact.emailNote')}</Text>
        </View>
      ) : null}

      {support.phone ? (
        <Pressable accessibilityRole="button" onPress={() => openUrl(callUrl(support.phone!))} style={[styles.action, styles.callAction]} testID="contact-call">
          <Icon name="phone" size={20} color={colors.navy} />
          <Text style={styles.actionTextOn}>{t('contact.callNumber', { phone: support.phone })}</Text>
        </Pressable>
      ) : null}
      {support.email ? (
        <Pressable accessibilityRole="button" onPress={() => openUrl(emailUrl(support.email!, contactSubject(topic, code)))} style={[styles.action, styles.mailAction]} testID="contact-email">
          <Icon name="mail" size={20} color={colors.navy} />
          <Text style={styles.actionText}>{t('contact.emailAddress', { email: support.email })}</Text>
        </Pressable>
      ) : null}
      {!support.phone && !support.email ? (
        <Text variant="muted" testID="contact-none">
          {t('contact.none')}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="link"
        onPress={() => {
          onClose();
          router.push(routes.help);
        }}
        style={styles.link}
        testID="contact-more-help"
      >
        <Text style={styles.linkText}>{t('talk.moreHelp')}</Text>
      </Pressable>

      <View style={styles.fraud}>
        <Icon name="shield" size={18} color={colors.amber} />
        <Text variant="small" style={styles.flex}>
          {t('contact.fraud')}
        </Text>
        {support.email && topic !== 'fraud' ? (
          <Pressable accessibilityRole="button" onPress={() => setTopic('fraud')} style={styles.reportBtn} testID="contact-report">
            <Text style={styles.linkText}>{t('contact.report')}</Text>
          </Pressable>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 10 },
  idBox: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.neutral100, borderRadius: radius.md, padding: 14 },
  id: { fontFamily: fonts.display700, fontSize: 20, color: colors.navy, letterSpacing: 0.6 },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.navy },
  copyText: { fontFamily: fonts.body700, fontSize: 16, color: colors.navy },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 2, borderColor: colors.navy, justifyContent: 'center', backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.navy },
  chipText: { fontFamily: fonts.body600, fontSize: 16, color: colors.ink },
  chipTextOn: { fontFamily: fonts.body700, color: colors.white },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 54, borderRadius: radius.md, borderWidth: 2, borderColor: colors.navy, paddingHorizontal: 16 },
  callAction: { backgroundColor: colors.gold },
  mailAction: { backgroundColor: colors.surface },
  actionTextOn: { fontFamily: fonts.body700, fontSize: 18, color: colors.navy },
  actionText: { fontFamily: fonts.body700, fontSize: 18, color: colors.navy },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: fonts.body700, fontSize: 16, color: colors.navy, textDecorationLine: 'underline' },
  fraud: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.amber100, borderRadius: radius.md, padding: 12 },
  reportBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6 },
});
