import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import type { CallbackTopic, ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, IconTile, Screen, Text, type IconName } from '@/components';
import { RadioGroup, SelectField, TimeField, formatClock } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { useReferralReward } from '@/lib/useReferralReward';
import { routes } from '@/navigation/routes';
import type { Accent } from '@/theme';

const TOPICS: CallbackTopic[] = ['registration', 'payment', 'interview', 'refund', 'business', 'referral', 'profile_change', 'other'];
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
    ['help.faq2q', 'help.faq2a', 'refund', 'royal'],
    ['help.faq3q', 'help.faq3a', 'briefcase', 'orange'],
    ['faq.js.hitsQ', 'faq.js.hitsA', 'clock', 'cyan'],
  ],
  business: [
    ['help.faq4q', 'help.faq4a', 'shield', 'cyan'],
    ['faq.biz.planQ', 'faq.biz.planA', 'rupee', 'good'],
    ['faq.biz.replaceQ', 'faq.biz.replaceA', 'users', 'royal'],
    ['faq.biz.resultQ', 'faq.biz.resultA', 'calendar', 'orange'],
  ],
  referral_partner: [
    ['faq.ref.earnQ', 'faq.ref.earnA', 'rupee', 'good'],
    ['faq.ref.whenQ', 'faq.ref.whenA', 'calendar', 'royal'],
    ['faq.ref.upiQ', 'faq.ref.upiA', 'refund', 'orange'],
    ['faq.ref.leadQ', 'faq.ref.leadA', 'users', 'cyan'],
  ],
  none: [
    ['help.faq1q', 'help.faq1a', 'rupee', 'good'],
    ['help.faq4q', 'help.faq4a', 'shield', 'cyan'],
  ],
};
/**
 * Help with "Call me back" (proposal section 6, idea 2): turns a confused
 * person into a call task for an agent instead of a lost sign-up. Any time of
 * day may be asked for (owner decision, 5 Dec 2026: no calling window).
 */
export default function Help() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const reward = useReferralReward();
  // "Problem with this?" buttons open Help on their topic (app v3).
  const params = useLocalSearchParams<{ topic?: string }>();
  const startTopic = (TOPICS as string[]).includes(params.topic ?? '') ? (params.topic as CallbackTopic) : '';
  const [topic, setTopic] = useState<CallbackTopic | ''>(startTopic);
  const faq = FAQ_BY_KIND[activeProfile?.kind ?? 'none'];
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!topic || (when === 'later' && (!from || !to || to <= from))) {
      setProblem(t('form.fixMarked'));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api.requestCallback({ profileId: activeProfile?.id ?? null, topic, when, from: when === 'later' ? from : null, to: when === 'later' ? to : null });
      setDone(true);
    } catch (e) {
      setProblem(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.flex} testID="help">
      <AppHeader title={t('help.title')} onBack={() => router.back()} showAccountActions />
      <Screen>
        <Card title={t('help.callMeBack')} accent="royal" emoji="📞">
          {done ? (
            <Banner
              tone="ok"
              title={t('help.doneTitle')}
              message={when === 'later' ? t('help.doneLater', { from: formatClock(from), to: formatClock(to) }) : t('help.doneNow')}
              testID="help-done"
            />
          ) : (
            <View style={styles.gap}>
              <Text variant="muted">{t('help.callHours')}</Text>
              <SelectField label={t('help.topic')} value={topic} choices={TOPICS.map((v) => ({ value: v, label: t(`topic.${v}`) }))} onChange={setTopic} required testID="help-topic" />
              <RadioGroup
                value={when}
                onChange={setWhen}
                options={[
                  { value: 'now', label: t('help.whenNow') },
                  { value: 'later', label: t('help.whenLater') },
                ]}
                testID="help-when"
              />
              {when === 'later' ? (
                <>
                  <TimeField label={t('help.from')} value={from} onChange={setFrom} from="00:00" to="23:00" step={30} required testID="help-from" />
                  <TimeField label={t('help.to')} value={to} onChange={setTo} from="00:30" to="23:30" step={30} required testID="help-to" />
                </>
              ) : null}
              {problem ? <Banner tone="error" message={problem} testID="help-problem" /> : null}
              <Button label={t('help.submit')} onPress={() => void submit()} loading={busy} testID="help-submit" />
            </View>
          )}
        </Card>
        <Button label={t('requests.title')} variant="secondary" onPress={() => router.push(routes.requests)} testID="help-requests" />
        <Card title={t('help.faqTitle')} accent="gold" emoji="💬" testID={`help-faq-${activeProfile?.kind ?? 'none'}`}>
          <View style={styles.gap}>
            {faq.map(([q, a, icon, accent]) => (
              <View key={q} style={styles.faqRow}>
                <IconTile icon={icon} accent={accent} size={32} round />
                <View style={styles.faq}>
                  <Text variant="bodyStrong">{t(q, { amount: rupees(reward) })}</Text>
                  <Text>{t(a, { amount: rupees(reward) })}</Text>
                </View>
              </View>
            ))}
          </View>
        </Card>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, gap: { gap: 14 }, faqRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 }, faq: { flex: 1, gap: 4 } });
