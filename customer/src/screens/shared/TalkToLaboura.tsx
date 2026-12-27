import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Icon, Text } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius } from '@/theme';
import { ContactSheet } from './ContactSheet';
import { callUrl, openUrl, useSupport } from './useSupport';

/**
 * "Talk to Laboura" (7 Dec 2026 redesign, every role, at the foot of Home and other screens): a blue
 * card with Call us (the dialler) and Email us (the Contact sheet: pick a topic, then the mail app),
 * "Tell us your ID: <code>" and "More help ›" to Help. Phone and email come from GET /config
 * `support`: a tile whose contact is not set is hidden; with neither, only the ID and More help show.
 *   <TalkToLaboura code={home.code ?? ''} />
 */
export function TalkToLaboura({ code }: { code: string }) {
  const { t } = useI18n();
  const support = useSupport();
  const [sheet, setSheet] = useState(false);
  return (
    <View style={styles.wrap} testID="talk-to-laboura">
      <View style={styles.card}>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Text style={styles.title} accessibilityRole="header">
              {t('talk.title')}
            </Text>
            <Text style={styles.sub}>{t('talk.sub')}</Text>
          </View>
        </View>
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
                <Icon name="phone" size={22} color={colors.white} />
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
                <Icon name="mail" size={22} color={colors.white} />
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
      </View>
      <ContactSheet visible={sheet} onClose={() => setSheet(false)} code={code} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {},
  // A navy plate, flat.
  card: { borderRadius: radius.card, backgroundColor: colors.navy, paddingVertical: 16, paddingHorizontal: 18 },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontFamily: fonts.body700, fontSize: 21, lineHeight: 26, color: colors.white },
  sub: { fontFamily: fonts.body500, fontSize: 15, lineHeight: 20, color: colors.navSoft },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  tile: { flexGrow: 1, flexBasis: 130, minHeight: 54, gap: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 2, borderColor: colors.white },
  pressed: { transform: [{ translateY: 2 }] },
  tileTitle: { fontFamily: fonts.body700, fontSize: 17, color: colors.white },
  tileSub: { fontFamily: fonts.body500, fontSize: 14, lineHeight: 18, color: colors.navSoft, marginTop: 2 },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12 },
  footText: { flex: 1, fontFamily: fonts.body500, fontSize: 15, color: colors.navSoft },
  code: { fontFamily: fonts.body700, color: colors.white, letterSpacing: 0.5 },
  more: { minHeight: 48, justifyContent: 'center' },
  moreText: { fontFamily: fonts.body700, fontSize: 16, color: colors.white, textDecorationLine: 'underline' },
});
