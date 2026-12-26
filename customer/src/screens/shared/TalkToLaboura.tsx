import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useAuth } from '@/auth/AuthProvider';
import { Icon, Text } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { colors, fonts } from '@/theme';
import { ContactSheet } from './ContactSheet';
import { callUrl, openUrl, useSupport } from './useSupport';

/**
 * "Talk to Laboura" (7 Dec 2026 redesign, every role, at the foot of Home and other screens): a blue
 * card with Call us (the dialler) and Email us (the Contact sheet: pick a topic, then the mail app),
 * "Tell us your ID: <code>" and "More help ›" to Help. Phone and email come from GET /config
 * `support`: a tile whose contact is not set is hidden; with neither, only the ID and More help show.
 * In-app chat (21 Dec 2026): "Chat with us" above the tiles opens the chat (only with a profile to chat about).
 *   <TalkToLaboura code={home.code ?? ''} />
 */
export function TalkToLaboura({ code }: { code: string }) {
  const { t } = useI18n();
  const support = useSupport();
  const { activeProfile } = useAuth();
  const [sheet, setSheet] = useState(false);
  return (
    <View style={styles.wrap} testID="talk-to-laboura">
      <LinearGradient colors={[colors.blue, colors.navy]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <View style={styles.glow} pointerEvents="none" />
        <View style={styles.head}>
          <View style={styles.headIcon}>
            <Icon name="headset" size={24} color={colors.white} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.title} accessibilityRole="header">
              {t('talk.title')}
            </Text>
            <Text style={styles.sub}>{t('talk.sub')}</Text>
          </View>
        </View>
        {activeProfile ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t('talk.chat')}, ${t('talk.chatSub')}`}
            onPress={() => router.push(routes.chat)}
            style={({ pressed }) => [styles.chatTile, pressed && styles.pressed]}
            testID="talk-chat"
          >
            <View style={styles.tileIcon}>
              <Icon name="chat" size={20} color={colors.blue} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.tileTitle}>{t('talk.chat')}</Text>
              <Text style={styles.tileSub}>{t('talk.chatSub')}</Text>
            </View>
          </Pressable>
        ) : null}
        {support.phone || support.email ? (
          <View style={styles.tiles}>
            {support.phone ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t('talk.call')}, ${support.phone}`}
                onPress={() => openUrl(callUrl(support.phone!))}
                style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
                testID="talk-call"
              >
                <View style={styles.tileIcon}>
                  <Icon name="phone" size={20} color={colors.blue} />
                </View>
                <View>
                  <Text style={styles.tileTitle}>{t('talk.call')}</Text>
                  <Text style={styles.tileSub} numberOfLines={1}>
                    {support.phone}
                  </Text>
                </View>
              </Pressable>
            ) : null}
            {support.email ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('talk.email')} onPress={() => setSheet(true)} style={({ pressed }) => [styles.tile, pressed && styles.pressed]} testID="talk-email">
                <View style={styles.tileIcon}>
                  <Icon name="mail" size={20} color={colors.blue} />
                </View>
                <View>
                  <Text style={styles.tileTitle}>{t('talk.email')}</Text>
                  <Text style={styles.tileSub}>{t('talk.emailSub')}</Text>
                </View>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <View style={styles.foot}>
          {code ? (
            <Text style={styles.footText} testID="talk-code">
              {t('talk.yourId')} <Text style={styles.code}>{code}</Text>
            </Text>
          ) : (
            <View style={styles.flex} />
          )}
          <Pressable accessibilityRole="link" onPress={() => router.push(routes.help)} style={styles.more} hitSlop={6} testID="talk-more-help">
            <Text style={styles.moreText}>{t('talk.moreHelp')}</Text>
          </Pressable>
        </View>
      </LinearGradient>
      <ContactSheet visible={sheet} onClose={() => setSheet(false)} code={code} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 24, boxShadow: '0 12px 28px rgba(3,43,115,0.25)' },
  card: { borderRadius: 24, padding: 18, overflow: 'hidden' },
  glow: { position: 'absolute', top: -90, right: -90, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(2,208,248,0.30)' },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.display700, fontSize: 18, color: colors.white },
  sub: { fontFamily: fonts.body400, fontSize: 13, color: '#CFE0FF' },
  tiles: { flexDirection: 'row', gap: 10, marginTop: 16 },
  tile: { flex: 1, minHeight: 44, gap: 10, padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  pressed: { opacity: 0.8 },
  chatTile: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, minHeight: 52, padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  tileIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { fontFamily: fonts.body700, fontSize: 16, color: colors.white },
  tileSub: { fontFamily: fonts.body400, fontSize: 12, color: '#CFE0FF', marginTop: 2 },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.18)' },
  footText: { flex: 1, fontFamily: fonts.body400, fontSize: 13, color: '#CFE0FF' },
  code: { fontFamily: fonts.body700, color: colors.white, letterSpacing: 0.5 },
  more: { minHeight: 44, justifyContent: 'center' },
  moreText: { fontFamily: fonts.body600, fontSize: 14, color: colors.white },
});
