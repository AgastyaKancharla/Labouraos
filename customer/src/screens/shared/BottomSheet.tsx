import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text } from '@/components';
import { useI18n } from '@/i18n';
import { colors, fonts, radius } from '@/theme';

/**
 * A sheet that slides up from the bottom (7 Dec 2026 redesign: contact, hits, an offer, one detail).
 * A tap outside, the ✕ or the phone's back button closes it.
 */
export function BottomSheet({ visible, onClose, title, children, testID }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode; testID?: string }) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View style={[styles.sheet, { paddingBottom: 20 + insets.bottom, maxHeight: height * 0.92 }]} testID={testID}>
          <View style={styles.grip} />
          <View style={styles.head}>
            {title ? (
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
            ) : (
              <View style={styles.flex} />
            )}
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close} hitSlop={6} testID={testID ? `${testID}-close` : undefined}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** A round icon in a soft tile, used on sheet rows. */
export function SheetIcon({ name, color = colors.blue, bg = colors.blue100 }: { name: Parameters<typeof Icon>[0]['name']; color?: string; bg?: string }) {
  return (
    <View style={[styles.icon, { backgroundColor: bg }]}>
      <Icon name={name} size={20} color={color} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: 8 },
  grip: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 12 },
  title: { flex: 1, fontFamily: fonts.display700, fontSize: 20, color: colors.navy },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutral100 },
  closeText: { fontSize: 18, color: colors.navy },
  body: { paddingHorizontal: 20, paddingTop: 12, gap: 14 },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
