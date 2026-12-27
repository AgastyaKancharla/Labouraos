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

/** The drawing in front of a sheet row. It stands on the sheet itself: no shape behind it (`bg` is kept for the older callers). */
export function SheetIcon({ name, color = colors.navy }: { name: Parameters<typeof Icon>[0]['name']; color?: string; bg?: string }) {
  return (
    <View style={styles.icon}>
      <Icon name={name} size={24} color={color} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderTopWidth: 2, borderColor: colors.navy, paddingTop: 10 },
  grip: { alignSelf: 'center', width: 40, height: 4, backgroundColor: colors.navy, marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 12 },
  title: { flex: 1, fontFamily: fonts.body700, fontSize: 22, lineHeight: 27, color: colors.navy },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 18, color: colors.navy },
  body: { paddingHorizontal: 20, paddingTop: 12, gap: 14 },
  icon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
});
