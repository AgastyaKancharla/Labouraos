import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { v3bQueryKeys, type TeamMember } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, EmptyState, ErrorState, IconTile, ListRow, LoadingState, Screen, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';

/**
 * v3 (6 Dec 2026), from Me for a business: who uses the Laboura app for this business (owner,
 * manager, branch staff). The owner removes someone's access; the owner can't be removed. The server
 * refuses everyone else (owner only), so the button shows only for the owner.
 */
export default function Team() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const isOwner = activeProfile?.kind === 'business' && (activeProfile.businessRole ?? 'owner') === 'owner' && !activeProfile.branchName;
  const team = useQuery({ queryKey: v3bQueryKeys.team(profileId ?? ''), queryFn: () => api.team(profileId!), enabled: Boolean(profileId) });
  const [asking, setAsking] = useState<TeamMember | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const role = (r: string) => {
    const key = `contactRole.${r}` as MessageKey;
    const text = t(key);
    return text === key ? r : text;
  };

  const remove = async () => {
    if (!profileId || !asking) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.removeTeamMember(profileId, asking.profileId);
      setNotice(t('teamTab.removed', { name: asking.firstName }));
      setAsking(null);
      await client.invalidateQueries({ queryKey: v3bQueryKeys.team(profileId) });
    } catch (e) {
      setProblem(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const list = team.data ?? [];
  const others = list.filter((m) => !m.isMe);
  const branches = [...new Set(list.map((m) => m.branchName).filter((b): b is string => Boolean(b)))];
  return (
    <View style={styles.flex} testID="team">
      <AppHeader title={t('bp.team.title')} subtitle={t('bp.team.subtitle')} onBack={() => (asking ? setAsking(null) : router.back())} showAccountActions />
      <Screen onRefresh={() => void team.refetch()} refreshing={team.isRefetching}>
        {!profileId ? <EmptyState message={t('v3b.businessOnly')} /> : null}
        {profileId && team.isLoading ? <LoadingState /> : null}
        {profileId && team.isError ? <ErrorState error={team.error} onRetry={() => void team.refetch()} /> : null}
        {notice ? <Banner tone="ok" message={notice} testID="team-notice" /> : null}
        {asking ? (
          <Card title={t('teamTab.removeTitle', { name: asking.firstName })} accent="orange" testID="team-confirm">
            <View style={styles.gap}>
              <Text variant="muted">{t('teamTab.removeBody', { name: asking.firstName })}</Text>
              {problem ? <Banner tone="error" message={problem} testID="team-problem" /> : null}
              <Button label={t('teamTab.removeConfirm')} variant="danger" onPress={() => void remove()} loading={busy} testID="team-remove-confirm" />
              <Button label={t('common.cancel')} variant="secondary" onPress={() => setAsking(null)} testID="team-remove-cancel" />
            </View>
          </Card>
        ) : null}
        {team.data ? (
          <Card title={t('teamTab.title')} accent="royal" testID="team-list">
            <Text variant="muted">{t('teamTab.intro')}</Text>
            {list.map((m, i) => (
              <ListRow
                key={m.profileId}
                leading={<IconTile icon="user" accent={m.isMe ? 'royal' : 'navy'} size={34} round />}
                title={m.isMe ? `${m.firstName} (${t('teamTab.you')})` : m.firstName}
                subtitle={[role(m.role), m.branchName ?? (m.role === 'owner' ? t('bp.team.allBranches') : null), m.since ? t('teamTab.since', { day: formatDayIst(m.since) }) : null].filter(Boolean).join(' · ')}
                trailing={
                  isOwner && m.canRemove ? (
                    <Button
                      label={t('teamTab.remove')}
                      variant="secondary"
                      onPress={() => {
                        setProblem(null);
                        setNotice(null);
                        setAsking(m);
                      }}
                      testID={`team-remove-${m.profileId}`}
                    />
                  ) : undefined
                }
                last={i === list.length - 1}
                testID={`team-row-${m.profileId}`}
              />
            ))}
            {others.length === 0 ? <EmptyState compact emoji="🙂" message={t('teamTab.none')} /> : null}
            {!isOwner && others.length > 0 ? <Text variant="small" testID="team-owner-only">{t('teamTab.ownerOnly')}</Text> : null}
          </Card>
        ) : null}
        {branches.length > 0 ? (
          <Card title={t('bp.team.branches')} testID="team-branches">
            {branches.map((b, i) => (
              <ListRow
                key={b}
                leading={<IconTile icon="store" accent="cyan" size={34} round />}
                title={b}
                subtitle={t('bp.team.branchPeople', { count: list.filter((m) => m.branchName === b).length })}
                last={i === branches.length - 1}
                testID={`team-branch-${i}`}
              />
            ))}
          </Card>
        ) : null}
        {team.data ? <Text variant="muted" testID="team-foot">{t('bp.team.foot')}</Text> : null}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, gap: { gap: 12 } });
