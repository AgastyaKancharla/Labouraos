import { useCallback } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { usePathname } from 'expo-router';
import type { ProfileKind } from '@/api/types';
import { useI18n } from '@/i18n';
import { secureStorage, type KeyValueStore } from '@/lib/storage';
import { PROMPT_LATER_KEY, PushBridge } from '@/push/PushBridge';
import { defaultPushApi, type PushApi } from '@/push/pushApi';
import { askPermission, registerDevice } from '@/push/registration';
import { pushText } from '@/push/strings';
import { go } from '../nav';
import { isBuilt } from '../registry';
import { Btn, Sheet, Txt } from '../ui';
import { alertTarget } from './alerts';
import { HOME } from './session';

const HOMES = new Set(Object.values(HOME).map((name) => `/b/${name}`));

/** Can a notification reach this app file at all? On Android only when it was made with Firebase's file (app.config.js). */
export function phoneAlertsPossible(): boolean {
  if (Platform.OS !== 'android') return Platform.OS === 'ios';
  return (Constants.expoConfig?.extra as { androidPush?: boolean } | undefined)?.androidPush === true;
}

/** For the "Allow alerts" page (S10): asks the phone and tells the server. True = allowed. */
export async function allowAlerts(api: PushApi = defaultPushApi()): Promise<boolean> {
  const state = await askPermission().catch(() => 'undetermined' as const);
  await registerDevice(api, state);
  return state === 'granted';
}

/** "Not now" on that page: Home asks again after a week, not before. */
export const alertsLater = (storage: KeyValueStore = secureStorage): Promise<void> => storage.setItem(PROMPT_LATER_KEY, String(Date.now()));

function Question({ allow, later }: { allow: () => void; later: () => void }) {
  const { language } = useI18n();
  return (
    <Sheet
      open
      raw
      title={pushText(language, 'prompt.title')}
      onClose={later}
      foot={
        <>
          <Btn raw label={pushText(language, 'prompt.allow')} onPress={allow} testID="push-allow" />
          <Btn raw kind="ghost" label={pushText(language, 'prompt.later')} onPress={later} testID="push-later" />
        </>
      }
    >
      <Txt raw v="sub">
        {pushText(language, 'prompt.body')}
      </Txt>
    </Sheet>
  );
}

/**
 * Phone notifications: this phone is registered after sign-in, the question comes only on Home (never in a sign-up), and a
 * tapped notification opens the page it is about.
 */
export function BluePush(props: { api?: PushApi; storage?: KeyValueStore }) {
  const atHome = HOMES.has(usePathname());
  const open = useCallback((kind: string, role: ProfileKind | null, data: Record<string, unknown>) => {
    const target = alertTarget(kind, role, data);
    // A page that is not built yet is never opened from a message.
    if (isBuilt(target.name) || !role) go(target.name, target.params);
    else go(HOME[role]);
  }, []);
  if (!phoneAlertsPossible()) return null;
  return <PushBridge {...props} mayAsk={atHome} onOpen={open} Prompt={Question} />;
}
