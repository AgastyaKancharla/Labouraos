import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { BusinessInterview } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { Button, Icon, StatusChip, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { routes } from '@/navigation/routes';
import { colors, radius } from '@/theme';
import { AskTimeChange } from '../Home/AskTimeChange';
import { Avatar, kitStyles } from '../bp/kit';
import { isTodayIst } from './dates';

export interface CandidateInfo {
  firstName: string;
  age: number | null;
  trade: string | null;
  years: number | null;
  languages: string[];
  photoUrl: string | null;
}

const REASON: Record<string, MessageKey> = {
  skills: 'ivResult.reason.skills',
  experience: 'ivResult.reason.experience',
  communication: 'ivResult.reason.communication',
  salary_expectation: 'ivResult.reason.salary_expectation',
  not_suitable: 'ivResult.reason.not_suitable',
  other: 'ivResult.reason.other',
};

/** The words for a result already given ("Selected", "Not selected (Experience)", "Didn't come"). */
export function resultLabel(t: ReturnType<typeof useI18n>['t'], iv: Pick<BusinessInterview, 'result' | 'resultReason'>): string {
  if (iv.result === 'selected') return t('ivCard.sentSelected');
  if (iv.result === 'candidate_no_show') return t('ivCard.sentNoShow');
  return t('ivCard.sentNotSelected', { reason: iv.resultReason && REASON[iv.resultReason] ? t(REASON[iv.resultReason]!) : '—' });
}

/**
 * Redesign (7 Dec 2026), "candidate & result" sheet: first name, age, trade, years and languages
 * only (never a surname or phone), the interview, and the owner's result in the app — Selected /
 * Not selected / Didn't come open the existing result screen (P05 rules, confirmed by a code) with
 * that choice picked. "Didn't come" only once the slot is over, as the server allows it.
 */
export function BizCandidate({
  visible,
  onClose,
  profileId,
  interview,
  candidate,
  now: nowProp,
}: {
  visible: boolean;
  onClose: () => void;
  profileId: string;
  interview: BusinessInterview | null;
  candidate: CandidateInfo | null;
  now?: number;
}) {
  const { t } = useI18n();
  const tick = useNow();
  const now = nowProp ?? tick;
  const api = useCustomerApi();
  const agreement = useQuery({ queryKey: v3bQueryKeys.agreement(profileId), queryFn: () => api.agreement(profileId), enabled: visible && Boolean(profileId), staleTime: 10 * 60_000 });
  const c: CandidateInfo | null =
    candidate ??
    (interview
      ? { firstName: interview.candidate.firstName, age: interview.candidate.age, trade: interview.candidate.trade, years: interview.candidate.yearsExperience, languages: interview.candidate.languages, photoUrl: interview.candidate.photoUrl }
      : null);
  if (!c) return null;
  const iv = interview;
  const name = c.firstName;
  const facts = [c.trade, c.years !== null ? t('bp.cand.years', { count: c.years }) : null].filter(Boolean).join(' · ');
  const go = (pick: 'selected' | 'not_selected' | 'no_show') => {
    if (!iv) return;
    onClose();
    router.push(routes.interviewResultPick(profileId, iv.id, pick));
  };
  const slotOver = iv ? now >= Date.parse(iv.endsAt) : false;
  const months = agreement.data?.summary.bypassMonths ?? null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.flex} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} testID="biz-cand-backdrop" />
        <View style={styles.sheet} testID="biz-cand">
          <View style={styles.grab} />
          <ScrollView contentContainerStyle={kitStyles.gap}>
            <View style={kitStyles.row}>
              <Avatar name={name} photoUrl={c.photoUrl} size={56} />
              <View style={kitStyles.flex}>
                <Text variant="h1" testID="biz-cand-name">
                  {c.age ? t('bp.cand.nameAge', { name, age: c.age }) : name}
                </Text>
                {facts ? <Text variant="muted">{facts}</Text> : null}
              </View>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close} testID="biz-cand-close">
                <Icon name="back" size={20} color={colors.soft} />
              </Pressable>
            </View>
            {c.languages.length ? (
              <View style={kitStyles.wrap} testID="biz-cand-languages">
                {c.languages.map((l) => (
                  <StatusChip key={l} label={l} tone="blue" />
                ))}
              </View>
            ) : null}

            {iv ? (
              <View style={styles.box} testID="biz-cand-interview">
                <Text variant="muted">{t('bp.cand.interview')}</Text>
                <Text variant="bodyStrong">
                  {isTodayIst(iv.startsAt, now)
                    ? t('bp.cand.today', { time: formatTimeIst(iv.startsAt) })
                    : t('bp.cand.on', { day: formatDayIst(iv.startsAt), time: formatTimeIst(iv.startsAt) })}
                </Text>
                {iv.state === 'waiting_for_candidate' ? <StatusChip label={t('ivCard.waitingCandidate', { name })} tone="amber" dot /> : null}
              </View>
            ) : null}

            {iv?.state === 'result_due' ? (
              <View style={kitStyles.gap} testID="biz-cand-result">
                <Text variant="h2">{t('bp.cand.howDidItGo')}</Text>
                <Text variant="muted">{t('bp.cand.resultBy')}</Text>
                <Button label={t('bp.result.selected')} variant="success" onPress={() => go('selected')} testID="biz-cand-selected" />
                <View style={styles.pair}>
                  <Button label={t('bp.result.notSelected')} variant="secondary" style={kitStyles.flex} onPress={() => go('not_selected')} testID="biz-cand-not-selected" />
                  {slotOver ? <Button label={t('bp.result.noShow')} variant="secondary" style={kitStyles.flex} onPress={() => go('no_show')} testID="biz-cand-no-show" /> : null}
                </View>
              </View>
            ) : null}
            {iv && (iv.state === 'upcoming' || iv.state === 'waiting_for_candidate') ? (
              <View style={kitStyles.gap} testID="biz-cand-later">
                <Text variant="muted">{t('ivCard.resultLater', { time: formatTimeIst(iv.resultOpensAt) })}</Text>
                <AskTimeChange profileId={profileId} interviewId={iv.id} canAsk={iv.canAskTimeChange} requested={iv.timeChangeRequested} testID="biz-cand-ask-time" />
              </View>
            ) : null}
            {iv?.state === 'result_sent' ? <StatusChip label={resultLabel(t, iv)} tone={iv.result === 'selected' ? 'green' : 'neutral'} icon="check" testID="biz-cand-sent" /> : null}

            <Text variant="muted" testID="biz-cand-privacy">
              {months ? t('bp.cand.privacyMonths', { months }) : t('bp.cand.privacy')}
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, padding: 20, paddingBottom: 32, maxHeight: '88%' },
  grab: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 12 },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-90deg' }] },
  box: { backgroundColor: colors.neutral100, borderRadius: radius.md, padding: 14, gap: 4 },
  pair: { flexDirection: 'row', gap: 10 },
});
