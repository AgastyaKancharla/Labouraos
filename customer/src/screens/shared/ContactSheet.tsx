import { Modal, StyleSheet, View } from 'react-native';
import { Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { colors } from '@/theme';

/**
 * PLACEHOLDER (redesign, 7 Dec 2026): the job seeker agent owns the real contact sheet
 * (branch redesign/app-jobseeker); this minimal one keeps the same API and is replaced at merge.
 */
export function ContactSheet({ visible, onClose, code }: { visible: boolean; onClose: () => void; code: string }) {
  const { t } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Card testID="contact-sheet">
          <View style={styles.gap}>
            <Text variant="bodyStrong">{t('bp.talk.title')}</Text>
            {code ? <Text variant="muted">{t('bp.talk.code', { code })}</Text> : null}
            <Button label={t('common.close')} variant="secondary" onPress={onClose} testID="contact-sheet-close" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', padding: 16, backgroundColor: colors.overlay },
  gap: { gap: 8 },
});
