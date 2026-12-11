import { StyleSheet, View } from 'react-native';
import { Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { useCompany } from './useCompany';
import { callUrl, emailUrl, openUrl } from './useSupport';

/** The registered name, CIN, registered office and GSTIN (10 Dec 2026); unset lines are hidden. */
export function AboutLaboura() {
  const { t } = useI18n();
  const c = useCompany();
  const rows: [string, string | null, string][] = [
    [t('company.registeredName'), c.legalName, 'name'],
    [t('company.cin'), c.cin, 'cin'],
    [t('company.office'), c.registeredOffice, 'office'],
    [t('company.gstin'), c.gstin, 'gstin'],
  ];
  return (
    <Card title={t('company.aboutTitle')}>
      <View style={styles.gap} testID="company-about">
        {rows
          .filter(([, v]) => !!v)
          .map(([label, value, key]) => (
            <View key={key} testID={`company-${key}`}>
              <Text variant="muted">{label}</Text>
              <Text variant="bodyStrong" selectable>
                {value}
              </Text>
            </View>
          ))}
      </View>
    </Card>
  );
}

/**
 * The Grievance Officer from the server (10 Dec 2026). With none set, `fallback` is shown (the
 * account's grievance contact, or how to reach us).
 */
export function GrievanceOfficer({ fallback, title }: { fallback: string; title: string }) {
  const { t } = useI18n();
  const g = useCompany().grievanceOfficer;
  const any = Boolean(g.name || g.email || g.phone);
  return (
    <Card title={title}>
      <View style={styles.gap} testID="company-grievance">
        {any ? (
          <>
            <Text>{t('company.grievanceIntro')}</Text>
            {g.name ? (
              <Text variant="bodyStrong" testID="company-grievance-name">
                {g.name}
              </Text>
            ) : null}
            {g.email ? <Button label={`${t('company.email')}: ${g.email}`} variant="secondary" onPress={() => openUrl(emailUrl(g.email as string, 'Grievance'))} testID="company-grievance-email" /> : null}
            {g.phone ? <Button label={`${t('company.call')}: ${g.phone}`} variant="secondary" onPress={() => openUrl(callUrl(g.phone as string))} testID="company-grievance-phone" /> : null}
          </>
        ) : (
          <Text testID="privacy-grievance">{fallback}</Text>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ gap: { gap: 10 } });
