import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { t2Join } from '../i18n';
import { useNav } from '../nav';
import { Btn, Header, NOTE_FG, Note, Screen, Side, SideLink, Txt } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { ALREADY_ASKED, BlockerRows, TOO_LATE, deleteProblem } from './deletionParts';
import { HOME_SCREEN } from './liveScreens';

/**
 * A person who asked to delete the account logs in again while it waits: Home is not opened (owner, 28 Dec 2026).
 * One page says it is waiting, what is still in the way, and the ways on. The sign-in page draws it.
 */
export default function LiveDeletionWaiting() {
  const nav = useNav();
  const router = useRouter();
  const { t } = useI18n();
  const api = useCustomerApi();
  const { account, activeProfile, refreshAccount, setActiveProfileId, signOut } = useAuth();
  const info = useQuery({ queryKey: ['deletion-info'], queryFn: () => api.deletionInfo() });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const canTakeBack = info.data?.canTakeBack === true;

  const keep = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.cancelDeletion();
      const fresh = await refreshAccount();
      const profiles = (fresh ?? account)?.profiles ?? [];
      const profile = activeProfile ?? profiles[0];
      if (profile) {
        setActiveProfileId(profile.id);
        nav.replace(HOME_SCREEN[profile.kind]);
      }
    } catch (err) {
      const started = isApiError(err) && err.status === 409;
      setProblem(started ? TOO_LATE : deleteProblem(t, err));
      if (started) void info.refetch();
    } finally {
      setBusy(false);
    }
  };

  const leave = async (): Promise<void> => {
    await signOut();
    router.replace(routes.start);
  };

  return (
    <Screen testID="deletion-waiting" header={<Header title="Delete my account" />}>
      <Txt v="big">Your account is waiting to be deleted</Txt>
      {info.isLoading ? <LoadingBody /> : null}
      {info.isError ? <ErrorBody error={info.error} onRetry={() => void info.refetch()} /> : null}
      {info.data ? (
        <>
          {info.data.blockers?.length ? (
            <BlockerRows blockers={info.data.blockers} />
          ) : (
            <Note tone="info">
              <Txt v="note" color={NOTE_FG.info}>
                {t2Join([ALREADY_ASKED, canTakeBack ? null : 'If you changed your mind, talk to Laboura from Help.'], ' ')}
              </Txt>
            </Note>
          )}
          {info.data.canDeleteNow ? <Btn label="Delete now" variant="danger" onPress={() => nav.go('X3Delete', { now: '1' })} testID="waiting-delete-now" /> : null}
          {canTakeBack ? <Btn label={busy ? 'One moment…' : 'Keep my account'} disabled={busy} onPress={() => void keep()} testID="waiting-keep" /> : null}
        </>
      ) : null}
      {problem ? (
        <Note tone="bad">
          <Txt v="note" color={NOTE_FG.bad} testID="waiting-problem">
            {problem}
          </Txt>
        </Note>
      ) : null}
      <Side>
        <SideLink label="Help" onPress={() => nav.go('X2Help')} testID="waiting-help" />
        <SideLink label="Sign out" onPress={() => void leave()} testID="waiting-sign-out" />
      </Side>
    </Screen>
  );
}
