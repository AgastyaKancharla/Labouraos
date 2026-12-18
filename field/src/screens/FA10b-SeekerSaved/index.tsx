import { StyleSheet, View } from 'react-native';
import { Banner, Screen } from '@/components';
import { useI18n } from '@/i18n';
import { colors } from '@/theme';
import { AppHeader } from '../_shared/AppHeader';
import { useParam } from '../_selling';
import { RegistrationPanel } from '../_selling/RegistrationPanel';

/**
 * FA10b-SeekerSaved — the registration status panel (just saved: send the one registration link).
 * The same panel and endpoints as the call agent's (CA08b/CA08c).
 */
export default function ScreenFA10B() {
  const { t } = useI18n();
  const id = useParam('id');
  // 18 Dec 2026: FA10 saved him but not the optional extra details (FA10 adds ?extras=failed).
  const extrasFailed = useParam('extras') === 'failed';
  return (
    <View style={styles.flex}>
      <AppHeader title={t('fa03.headerTitle')} subtitle={t('fa10.subtitle')} />
      <Screen testID="screen-FA10b">
        {extrasFailed ? <Banner tone="warn" message={t('fa10b.extrasFailed')} testID="fa10b-extras-failed" /> : null}
        <RegistrationPanel jobSeekerId={id} variant="saved" />
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
});
