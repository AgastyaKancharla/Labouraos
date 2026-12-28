import { useCallback } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { usePathname } from 'expo-router';
import type { ProfileKind } from '@/api/types';
import { useI18n } from '@/i18n';
import { PushBridge } from '@/push/PushBridge';
import type { PushApi } from '@/push/pushApi';
import { pushText } from '@/push/strings';
import type { KeyValueStore } from '@/lib/storage';
import { useNav } from '../nav';
import { Btn, Sheet, Txt } from '../ui';
import { CHAT_ALERT, alertScreen } from './LiveX1Alerts';
import { HOME_SCREEN } from './liveScreens';

const HOMES = new Set(Object.values(HOME_SCREEN).map((screen) => `/v2/${screen}`));

/** Can a notification reach this app file at all? On Android only when it was made with Firebase's file (app.config.js). */
export function phoneAlertsPossible(): boolean {
  if (Platform.OS !== 'android') return Platform.OS === 'ios';
  return (Constants.expoConfig?.extra as { androidPush?: boolean } | undefined)?.androidPush === true;
}

/** Apple: a page before its own permission question may only lead on to that question, so an iPhone gets no "Not now". */
function Question({ allow, later }: { allow: () => void; later: () => void }) {
  const { language } = useI18n();
  return (
    <Sheet
      visible
      title={pushText(language, 'prompt.title')}
      onClose={Platform.OS === 'ios' ? allow : later}
      actions={
        <>
          <Btn label={pushText(language, 'prompt.allow')} size="lg" onPress={allow} testID="push-allow" />
          {Platform.OS === 'ios' ? null : <Btn label={pushText(language, 'prompt.later')} variant="ghost" onPress={later} testID="push-later" />}
        </>
      }
    >
      <Txt>{pushText(language, 'prompt.body')}</Txt>
    </Sheet>
  );
}

/**
 * Phone notifications in the remade app: asks once the person is on their Home (never in the middle of a sign-up), and a
 * tapped notification opens the same page as the same message under Alerts.
 */
export function V2Push(props: { api?: PushApi; storage?: KeyValueStore }) {
  const nav = useNav();
  const atHome = HOMES.has(usePathname());
  const open = useCallback((kind: string, role: ProfileKind | null) => nav.go(role ? alertScreen(kind, role) : kind.toLowerCase() === CHAT_ALERT ? 'X5Chat' : 'X1Alerts'), [nav]);
  if (!phoneAlertsPossible()) return null;
  return <PushBridge {...props} mayAsk={atHome} onOpen={open} Prompt={Question} />;
}
