/**
 * Rendered once inside the signed-in layout (app/(app)/_layout.tsx). It:
 * - explains, then asks for notification permission at the right moment:
 *   after sign-in with a verified mobile, never on the first screen, and
 *   again at most once a week after "Not now";
 * - registers this phone's push token with the server (PUT /me/device) and
 *   keeps it up to date; sign-out removes it on the server (POST /auth/sign-out);
 * - shows a push that arrives while the app is open, and refreshes the inbox;
 * - opens the right screen when a notification is tapped (deepLinks.ts),
 *   switching to the profile it is about, and marks the message read.
 * It renders nothing except the explanation sheet, when it is shown.
 */
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { Modal, Platform, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useQueryClient } from '@tanstack/react-query';
import { numberReady, type ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { secureStorage, type KeyValueStore } from '@/lib/storage';
import { colors, space } from '@/theme';
import { targetFor } from './deepLinks';
import { defaultPushApi, type PushApi } from './pushApi';
import { askPermission, currentPermission, ensureAndroidChannels, registerDevice } from './registration';
import { pushText } from './strings';
import { INBOX_QUERY_KEY } from './unread';

export const PROMPT_LATER_KEY = 'laboura_push_prompt_later';
const ASK_AGAIN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
export { INBOX_QUERY_KEY };

// While the app is open a push still shows as a banner (promotions stay silent).
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const category = (notification.request.content.data as Record<string, unknown> | undefined)?.category;
    return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: category !== 'promotions', shouldSetBadge: false };
  },
});

interface Props {
  api?: PushApi;
  storage?: KeyValueStore;
  /** False while it is not the moment to ask (the middle of a sign-up); the phone is registered all the same. */
  mayAsk?: boolean;
  /** The remade app opens its own page for a tapped notification. */
  onOpen?: (kind: string, role: ProfileKind | null) => void;
  /** The remade app draws the question itself. */
  Prompt?: ComponentType<{ allow: () => void; later: () => void }>;
}

export function PushBridge({ api = defaultPushApi(), storage = secureStorage, mayAsk = true, onOpen, Prompt }: Props) {
  const { account, setActiveProfileId } = useAuth();
  const { language } = useI18n();
  const queryClient = useQueryClient();
  const [prompt, setPrompt] = useState(false);
  const handled = useRef(new Set<string>());
  const lastToken = useRef<unknown>(null);
  const ready = Boolean(account && numberReady(account)) && Platform.OS !== 'web';
  const profileIds = account?.profiles.map((p) => p.id).join(',') ?? '';

  const openFromNotification = useCallback(
    (response: Notifications.NotificationResponse) => {
      const id = response.notification.request.identifier;
      if (handled.current.has(id)) return;
      handled.current.add(id);
      const data = (response.notification.request.content.data ?? {}) as Record<string, unknown>;
      const role = account?.profiles.find((p) => p.id === data.profileId)?.kind ?? null;
      const target = targetFor(data, role);
      if (target.profileId && profileIds.split(',').includes(target.profileId)) setActiveProfileId(target.profileId);
      if (typeof data.messageId === 'string') void api.markRead(data.messageId).catch(() => undefined);
      void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      if (onOpen) onOpen(typeof data.kind === 'string' ? data.kind : '', role);
      else router.push(target.route);
    },
    [account, api, onOpen, profileIds, queryClient, setActiveProfileId],
  );

  // Permission and token, once signed in with a verified mobile.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      await ensureAndroidChannels(language).catch(() => undefined);
      const state = await currentPermission().catch(() => 'undetermined' as const);
      if (cancelled) return;
      if (state === 'undetermined') {
        const later = Number((await storage.getItem(PROMPT_LATER_KEY)) ?? 0);
        if (!cancelled && Date.now() - later >= ASK_AGAIN_AFTER_MS) setPrompt(true);
        await registerDevice(api, 'undetermined');
        return;
      }
      await registerDevice(api, state);
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, api, storage, language]);

  // Arrivals, taps and token changes.
  useEffect(() => {
    if (!ready) return;
    const received = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
    });
    const tapped = Notifications.addNotificationResponseReceivedListener(openFromNotification);
    // Reading the phone's token sends this event too: the token that came is used, never read again, or it would go round without end.
    const tokenChanged = Notifications.addPushTokenListener((token) => {
      if (lastToken.current === token.data) return;
      lastToken.current = token.data;
      void registerDevice(api, 'granted', null, token);
    });
    // The tap that opened the app from closed.
    void Notifications.getLastNotificationResponseAsync()
      .then((last) => {
        if (last) {
          openFromNotification(last);
          Notifications.clearLastNotificationResponse?.();
        }
      })
      .catch(() => undefined);
    return () => {
      received.remove();
      tapped.remove();
      tokenChanged.remove();
    };
  }, [ready, api, queryClient, openFromNotification]);

  const allow = async () => {
    setPrompt(false);
    const state = await askPermission().catch(() => 'undetermined' as const);
    await registerDevice(api, state);
  };

  const later = async () => {
    setPrompt(false);
    await storage.setItem(PROMPT_LATER_KEY, String(Date.now()));
  };

  if (!prompt || !mayAsk) return null;
  if (Prompt) return <Prompt allow={() => void allow()} later={() => void later()} />;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => void later()}>
      <View style={styles.overlay} testID="push-prompt">
        <Card>
          <View style={styles.body}>
            <Text variant="h2">{pushText(language, 'prompt.title')}</Text>
            <Text>{pushText(language, 'prompt.body')}</Text>
            <Button label={pushText(language, 'prompt.allow')} onPress={() => void allow()} fullWidth testID="push-allow" />
            <Button label={pushText(language, 'prompt.later')} variant="secondary" onPress={() => void later()} fullWidth testID="push-later" />
          </View>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', padding: space.xl, backgroundColor: colors.overlay },
  body: { gap: space.md },
});
