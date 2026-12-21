import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { CallbackRequestItem, ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Icon, IconTile, Screen, StatusChip, Text, type IconName } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { useReferralReward } from '@/lib/useReferralReward';
import { routes } from '@/navigation/routes';
import { formatDayIst } from '@/lib/format';
import { colors, fonts, radius, type Accent } from '@/theme';
import { ContactSheet, type ContactTopic } from '../shared/ContactSheet';
import { callUrl, openUrl, shownWhatsapp, useSupport, whatsappUrl } from '../shared/useSupport';
import { AboutLaboura, GrievanceOfficer } from '../shared/CompanyInfo';

/** "Problem with this?" buttons send the older call-back topic names: they pick the Contact sheet's topic. */
const CONTACT_TOPIC: Record<string, ContactTopic> = { registration: 'details', payment: 'payment', interview: 'interview', refund: 'payment', business: 'vacancy', referral: 'referral', profile_change: 'details', other: 'other' };
const STATUS_TONE: Record<CallbackRequestItem['status'], 'amber' | 'cyan' | 'green' | 'neutral'> = { open: 'amber', assigned: 'cyan', done: 'green', cancelled: 'neutral' };
type Faq = [MessageKey, MessageKey, IconName, Accent];
/**
 * Each short answer gets its own colour and drawn icon (the words carry the
 * meaning). App v3 (6 Dec 2026): each role gets its own questions — a
 * partner's about ₹150 and UPI, a business's about ₹499 vs 15% and
 * replacements.
 */
const FAQ_BY_KIND: Record<ProfileKind | 'none', Faq[]> = {
  job_seeker: [
    ['help.faq1q', 'help.faq1a', 'rupee', 'good'],
    ['faq.js.startQ', 'faq.js.startA', 'calendar', 'royal'],
    ['faq.js.offerQ', 'faq.js.offerA', 'briefcase', 'gold'],
    ['help.faq3q', 'help.faq3a', 'briefcase', 'orange'],
    ['faq.js.hitsQ', 'faq.js.hitsA', 'clock', 'cyan'],
    ['faq.js.pausedQ', 'faq.js.pausedA', 'clock', 'orange'],
    ['help.faq2q', 'help.faq2a', 'refund', 'royal'],
    ['faq.js.detailsQ', 'faq.js.detailsA', 'user', 'navy'],
  ],
  business: [
    ['help.faq4q', 'help.faq4a', 'shield', 'cyan'],
    ['faq.biz.planQ', 'faq.biz.planA', 'rupee', 'good'],
    ['faq.biz.feeWhenQ', 'faq.biz.feeWhenA', 'calendar', 'royal'],
    ['faq.biz.firstBackQ', 'faq.biz.firstBackA', 'refund', 'gold'],
    ['faq.biz.resultQ', 'faq.biz.resultA', 'calendar', 'orange'],
    ['faq.biz.replaceQ', 'faq.biz.replaceA', 'users', 'royal'],
    ['faq.biz.directQ', 'faq.biz.directA', 'shield', 'orange'],
    ['faq.biz.closeQ', 'faq.biz.closeA', 'briefcase', 'navy'],
  ],
  referral_partner: [
    ['faq.ref.earnQ', 'faq.ref.earnA', 'rupee', 'good'],
    ['faq.ref.whenQ', 'faq.ref.whenA', 'calendar', 'royal'],
    ['faq.ref.notPaidQ', 'faq.ref.notPaidA', 'clock', 'gold'],
    ['faq.ref.upiQ', 'faq.ref.upiA', 'refund', 'orange'],
    ['faq.ref.leadQ', 'faq.ref.leadA', 'users', 'cyan'],
    ['faq.ref.namesQ', 'faq.ref.namesA', 'shield', 'navy'],
  ],
  none: [
    ['help.faq1q', 'help.faq1a', 'rupee', 'good'],
    ['help.faq4q', 'help.faq4a', 'shield', 'cyan'],
  ],
};
/**
 * In-app chat (owner, 21 Dec 2026): "Chat with us" is the first row of the contact card (the bot first, then our
 * team), shown when there is a profile to chat about.
 *
 * Contact us (owner, 21 Dec 2026): Help is now called Contact us (same address, /help), with Call us (the
 * toll-free number in SUPPORT_PHONE), Chat on WhatsApp (WHATSAPP_DISPLAY_NUMBER, his ID typed in the first
 * message, the chat lands in the office WhatsApp inbox), Email us and more common questions per role.
 *
 * Help (7 Dec 2026 redesign, prototype Help): Call us and Email us (our own team answers; no call-back
 * request), My requests (the last few, with their status), quick answers for the role, and the
 * fraud note. Phone and email come from GET /config `support`; one that is not set is hidden.
 */
export default function Help() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const support = useSupport();
  const reward = useReferralReward();
  // "Problem with this?" buttons open Help on their topic (app v3): the Contact sheet opens on it.
  const params = useLocalSearchParams<{ topic?: string }>();
  const startTopic = params.topic ? CONTACT_TOPIC[params.topic] : undefined;
  const [sheet, setSheet] = useState<{ topic?: ContactTopic } | null>(startTopic ? { topic: startTopic } : null);
  const [open, setOpen] = useState<string | null>(null);
  const faq = FAQ_BY_KIND[activeProfile?.kind ?? 'none'];
  const requests = useQuery({ queryKey: queryKeys.callbackRequests, queryFn: () => api.callbackRequests(), retry: false });
  const items = (requests.data ?? []).slice(0, 3);

  return (
    <View style={styles.flex} testID="help">
      <AppHeader title={t('help.title')} onBack={() => router.back()} showAccountActions />
      <Screen>
        <Text variant="muted">{t('contactus.intro')}</Text>
        <View style={styles.card} testID="help-contact">
          {activeProfile ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('appchat.ui.title')}, ${t('appchat.ui.rowSub')}`}
              onPress={() => router.push(routes.chat)}
              style={styles.contact}
              testID="help-chat"
            >
              <View style={[styles.contactIcon, styles.chatIcon]}>
                <Icon name="chat" size={20} color={colors.white} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong">{t('appchat.ui.title')}</Text>
                <Text variant="muted">{t('appchat.ui.rowSub')}</Text>
              </View>
              <Text style={styles.link}>{t('contactus.whatsappWord')}</Text>
            </Pressable>
          ) : null}
          {support.phone ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('talk.call')}, ${support.phone}`} onPress={() => openUrl(callUrl(support.phone!))} style={styles.contact} testID="help-call">
              <View style={styles.contactIcon}>
                <Icon name="phone" size={20} color={colors.blue} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong">{t('talk.call')}</Text>
                <Text variant="muted">{support.phone}</Text>
              </View>
              <Text style={styles.link}>{t('help.callWord')}</Text>
            </Pressable>
          ) : null}
          {support.whatsapp ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('contactus.whatsapp')}, ${shownWhatsapp(support.whatsapp)}`}
              onPress={() => openUrl(whatsappUrl(support.whatsapp!, activeProfile?.code ?? ''))}
              style={styles.contact}
              testID="help-whatsapp"
            >
              <View style={styles.contactIcon}>
                <Icon name="chat" size={20} color={colors.blue} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong">{t('contactus.whatsapp')}</Text>
                <Text variant="muted">{shownWhatsapp(support.whatsapp)}</Text>
              </View>
              <Text style={styles.link}>{t('contactus.whatsappWord')}</Text>
            </Pressable>
          ) : null}
          {support.email ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('talk.email')}, ${support.email}`} onPress={() => setSheet({})} style={styles.contact} testID="help-email">
              <View style={styles.contactIcon}>
                <Icon name="mail" size={20} color={colors.blue} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong">{t('talk.email')}</Text>
                <Text variant="muted">{support.email}</Text>
              </View>
              <Text style={styles.link}>{t('help.writeWord')}</Text>
            </Pressable>
          ) : null}
          {!activeProfile && !support.phone && !support.email && !support.whatsapp ? <Text variant="muted" style={styles.pad}>{t('help.noContact')}</Text> : null}
        </View>

        <View style={styles.card} testID="help-requests-card">
          <Text variant="h2" style={styles.pad}>{t('requests.title')}</Text>
          {items.length === 0 ? (
            <Text variant="muted" style={styles.pad} testID="help-requests-none">{t('requests.none')}</Text>
          ) : (
            items.map((r) => (
              <View key={r.id} style={styles.reqRow} testID={`help-request-${r.id}`}>
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{t(`topic.${r.topic}`)}</Text>
                  <Text variant="muted">{formatDayIst(r.createdAt)}</Text>
                </View>
                <StatusChip label={t(`requests.status.${r.status}`)} tone={STATUS_TONE[r.status]} />
              </View>
            ))
          )}
          <Pressable accessibilityRole="button" onPress={() => router.push(routes.requests)} style={styles.seeAll} testID="help-requests">
            <Text style={styles.link}>{t('jsh.seeAll')} ›</Text>
          </Pressable>
        </View>

        <View style={styles.card} testID={`help-faq-${activeProfile?.kind ?? 'none'}`}>
          <Text variant="h2" style={styles.pad}>{t('help.faqTitle')}</Text>
          {faq.map(([q, a, icon, accent]) => {
            const on = open === q;
            return (
              <View key={q} style={styles.faqBlock}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} onPress={() => setOpen(on ? null : q)} style={styles.faqRow} testID={`help-faq-q-${q}`}>
                  <IconTile icon={icon} accent={accent} size={32} round />
                  <Text variant="bodyStrong" style={styles.flex}>{t(q, { amount: rupees(reward) })}</Text>
                  <Text style={styles.link}>{on ? '⌃' : '›'}</Text>
                </Pressable>
                {on ? <Text style={styles.answer}>{t(a, { amount: rupees(reward) })}</Text> : null}
              </View>
            );
          })}
        </View>

        <Text variant="small" style={styles.fraud} testID="help-fraud">
          {t('help.fraudNote')}{' '}
          <Text style={styles.link} onPress={() => setSheet({ topic: 'fraud' })} accessibilityRole="link">{t('contact.topic.fraud')}</Text>
        </Text>
        <GrievanceOfficer title={t('privacy.grievanceTitle')} fallback={t('privacy.grievanceFallback')} />
        <AboutLaboura />
      </Screen>
      <ContactSheet visible={Boolean(sheet)} topic={sheet?.topic} onClose={() => setSheet(null)} code={activeProfile?.code ?? ''} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: 'hidden', paddingVertical: 6 },
  pad: { paddingHorizontal: 16, paddingVertical: 10 },
  contact: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 64 },
  contactIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  chatIcon: { backgroundColor: colors.blue },
  link: { color: colors.blue, fontFamily: fonts.body700 },
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, minHeight: 56 },
  seeAll: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  faqBlock: { paddingHorizontal: 16 },
  faqRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  answer: { paddingLeft: 44, paddingBottom: 12 },
  fraud: { color: colors.soft, paddingHorizontal: 4 },
});
