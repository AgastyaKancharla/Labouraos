import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import type { ChatButton, ChatConversation, ChatMessage, ChatStep } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Button, EmptyState, ErrorState, Icon, LoadingState, Text } from '@/components';
import { useI18n } from '@/i18n';
import { colors, fonts, fontSize, radius, space, touch } from '@/theme';
import { buttonLabel, hourLabel, mergeMessages, messageText, nextConversation } from './chatText';

/** The app asks for new messages this often while the chat is open and the app is in front (the plan: 5 s). */
export const CHAT_POLL_MS = 5000;
const MAX_TEXT = 1000;

/**
 * Chat with us (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md): opened from Contact us.
 * A button bot answers first (its words come as keys the app translates); "Talk to a person" hands the chat to
 * our team (10 AM to 6 PM; outside those hours it waits for the morning). A route button opens one of the app's
 * own screens. Only the person's own chat, for the profile picked in My profiles. New messages are fetched every
 * 5 seconds while this screen is in front and the app is open.
 */
export default function Chat({ pollMs = CHAT_POLL_MS }: { pollMs?: number } = {}) {
  const { t, language } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const insets = useSafeAreaInsets();
  const profileId = activeProfile?.id ?? '';

  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [starting, setStarting] = useState(true);
  const [startError, setStartError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastId = useRef<string | null>(null);
  const started = useRef(false);
  const polling = useRef(false);
  const statusRef = useRef<ChatConversation['status']>('bot');
  const lastBotRef = useRef<ChatMessage | null>(null);

  // The team's hours (GET /me/chat), kept a few minutes.
  const view = useQuery({ queryKey: queryKeys.chat(profileId), queryFn: () => api.chat(profileId), enabled: !!profileId, staleTime: 5 * 60_000, retry: false });
  const hours = view.data?.hours ?? null;

  useEffect(() => {
    lastId.current = messages.length ? messages[messages.length - 1].id : null;
    lastBotRef.current = [...messages].reverse().find((m) => m.sender === 'bot') ?? null;
  }, [messages]);
  const status = conversation?.status ?? 'bot';
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const apply = useCallback((step: ChatStep) => {
    setMessages((old) => mergeMessages(old, step.messages));
    setConversation((old) => nextConversation(old, step.conversation, step.messages));
  }, []);

  const start = useCallback(
    async (fresh: boolean) => {
      if (!profileId) return;
      setStarting(true);
      setStartError(null);
      setError(null);
      try {
        const step = await api.chatStart(profileId, language);
        setMessages((old) => mergeMessages(fresh ? [] : old, step.messages));
        setConversation(step.conversation);
        started.current = true;
      } catch (err) {
        setStartError(err);
      } finally {
        setStarting(false);
      }
    },
    // The language is the one the chat starts in; changing it later does not start a new chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, profileId],
  );

  useEffect(() => {
    // Started just after the first render (not inside the effect body), so its state updates don't cascade.
    let live = true;
    void Promise.resolve().then(() => {
      if (live) void start(false);
    });
    return () => {
      live = false;
    };
  }, [start]);

  const poll = useCallback(async () => {
    if (!profileId || !started.current || polling.current || statusRef.current === 'closed') return;
    polling.current = true;
    try {
      apply(await api.chatUpdates(profileId, lastId.current));
    } catch {
      // A missed poll is tried again on the next tick.
    } finally {
      polling.current = false;
    }
  }, [api, profileId, apply]);

  // Every 5 s while this screen is in front and the app is open; nothing in the background or on another screen.
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setInterval> | null = null;
      const run = () => {
        if (!timer) timer = setInterval(() => void poll(), pollMs);
      };
      const stop = () => {
        if (timer) clearInterval(timer);
        timer = null;
      };
      // Back on this screen (from a screen a button opened): catch up at once.
      void poll();
      if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') run();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          void poll();
          run();
        } else stop();
      });
      return () => {
        stop();
        sub.remove();
      };
    }, [poll, pollMs]),
  );

  const send = useCallback(
    async (key: string, call: () => Promise<ChatStep>): Promise<boolean> => {
      setBusy(key);
      setError(null);
      try {
        apply(await call());
        return true;
      } catch (err) {
        setError(errorText(t, err));
        if (isApiError(err) && err.code === 'CHAT_BUTTON_STALE') void poll();
        return false;
      } finally {
        setBusy(null);
      }
    },
    [apply, poll, t],
  );

  const onButton = (b: ChatButton) => {
    if (b.kind === 'route') {
      if (b.route) router.push(b.route);
      return;
    }
    void send(b.id, () => api.chatTap(profileId, b.id));
  };
  // "Talk to a person" is one tap away: the server takes it at any time while the bot answers, also mid name change.
  const onTalk = () => void send('talk_to_person', () => api.chatTap(profileId, 'talk_to_person'));
  const onSend = async () => {
    const typed = text.trim();
    if (!typed || busy) return;
    if (await send('send', () => api.chatMessage(profileId, typed.slice(0, MAX_TEXT)))) setText('');
  };

  if (!activeProfile) {
    return (
      <View style={styles.flex} testID="chat">
        <AppHeader title={t('appchat.ui.title')} onBack={() => router.back()} />
        <EmptyState message={t('appchat.ui.noProfile')} />
      </View>
    );
  }

  // The bot's buttons show under its latest message, while the bot is answering and nothing was sent after it.
  const lastBot = [...messages].reverse().find((m) => m.sender === 'bot');
  const lastBotIndex = lastBot ? messages.lastIndexOf(lastBot) : -1;
  const answeredAfter = lastBotIndex >= 0 && messages.slice(lastBotIndex + 1).some((m) => m.sender === 'customer');
  const menuId = status === 'bot' && lastBot && !answeredAfter ? lastBot.id : null;
  const ready = conversation !== null || (!starting && messages.length > 0);
  const agentLabel = conversation?.agentFirstName ? t('appchat.ui.agent', { name: conversation.agentFirstName }) : t('appchat.ui.team');

  return (
    <View style={styles.flex} testID="chat">
      <AppHeader title={t('appchat.ui.title')} onBack={() => router.back()} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {hours ? (
          <View style={styles.hours} testID="chat-hours">
            <Icon name="clock" size={16} color={colors.cyan} />
            <View style={styles.grow}>
              <Text variant="small" color={colors.cyan}>
                {t('appchat.ui.hours', { from: hourLabel(hours.from), to: hourLabel(hours.to) })}
              </Text>
              {!hours.openNow && status === 'bot' ? (
                <Text variant="tiny" testID="chat-offline">
                  {t('appchat.ui.offline')}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        <ScrollView
          ref={scroll}
          style={styles.flex}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          testID="chat-messages"
        >
          {starting && messages.length === 0 ? <LoadingState compact /> : null}
          {startError && messages.length === 0 ? <ErrorState error={startError} onRetry={() => void start(false)} compact /> : null}
          {messages.map((m) => {
            const words = messageText(t, m);
            const chips = m.id === menuId ? (m.buttons ?? []).filter((b) => b.id !== 'talk_to_person') : [];
            return (
              <View key={m.id}>
                {words ? <Bubble message={m} words={words} agentLabel={agentLabel} assistant={t('appchat.ui.assistant')} /> : null}
                {chips.length ? (
                  <View style={styles.chips} testID="chat-buttons">
                    {chips.map((b) => {
                      const label = buttonLabel(t, b);
                      if (!label) return null;
                      return (
                        <Chip key={b.id} button={b} label={label} disabled={!!busy} loading={busy === b.id} onPress={() => onButton(b)} />
                      );
                    })}
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: space.md + insets.bottom }]}>
          {status === 'waiting' ? (
            <Text variant="small" style={styles.status} testID="chat-status">
              {t('appchat.ui.waiting')}
            </Text>
          ) : null}
          {status === 'with_agent' ? (
            <Text variant="small" style={styles.status} testID="chat-status">
              {conversation?.agentFirstName ? t('appchat.ui.withAgent', { name: conversation.agentFirstName }) : t('appchat.ui.withTeam')}
            </Text>
          ) : null}
          {error ? (
            <Text variant="small" color={colors.tomato} accessibilityRole="alert" testID="chat-error">
              {error}
            </Text>
          ) : null}

          {status === 'closed' ? (
            <>
              <Text variant="small" style={styles.status} testID="chat-status">
                {t('appchat.ui.closed')}
              </Text>
              <Button label={t('appchat.ui.newChat')} onPress={() => void start(true)} loading={starting} testID="chat-new" />
            </>
          ) : (
            <>
              {status === 'bot' && ready ? (
                <Button
                  label={t('appchat.ui.talk')}
                  variant="secondary"
                  icon={<Icon name="headset" size={18} color={colors.blue} />}
                  onPress={onTalk}
                  loading={busy === 'talk_to_person'}
                  disabled={!!busy}
                  testID="chat-talk"
                />
              ) : null}
              <View style={styles.composer}>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder={t('appchat.ui.placeholder')}
                  placeholderTextColor={colors.faint}
                  accessibilityLabel={t('appchat.ui.inputLabel')}
                  maxLength={MAX_TEXT}
                  multiline
                  style={styles.input}
                  editable={!startError || messages.length > 0}
                  testID="chat-input"
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('appchat.ui.send')}
                  accessibilityState={{ disabled: !text.trim() || !!busy }}
                  disabled={!text.trim() || !!busy}
                  onPress={() => void onSend()}
                  style={({ pressed }) => [styles.sendButton, (!text.trim() || !!busy) && styles.sendOff, pressed && styles.pressed]}
                  testID="chat-send"
                >
                  <Text style={styles.sendText}>{t('appchat.ui.send')}</Text>
                </Pressable>
              </View>
              {status === 'waiting' || status === 'with_agent' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void send('close', () => api.chatClose(profileId))}
                  disabled={!!busy}
                  style={styles.end}
                  testID="chat-end"
                >
                  <Text style={styles.endText}>{t('appchat.ui.end')}</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** One message: the person's own on the right; the assistant's and the agent's on the left with who wrote it; a system line in the middle. */
function Bubble({ message, words, agentLabel, assistant }: { message: ChatMessage; words: string; agentLabel: string; assistant: string }) {
  if (message.sender === 'system') {
    return (
      <Text variant="small" align="center" style={styles.system} testID={`chat-msg-${message.id}`}>
        {words}
      </Text>
    );
  }
  const mine = message.sender === 'customer';
  const who = message.sender === 'agent' ? agentLabel : message.sender === 'bot' ? assistant : null;
  return (
    <View style={[styles.row, mine ? styles.rowMine : styles.rowTheirs]} testID={`chat-msg-${message.id}`}>
      {who ? (
        <Text variant="tiny" style={styles.who}>
          {who}
        </Text>
      ) : null}
      <View style={[styles.bubble, mine ? styles.mine : message.sender === 'agent' ? styles.agent : styles.bot]}>
        <Text style={mine ? styles.mineText : undefined} selectable>
          {words}
        </Text>
      </View>
    </View>
  );
}

/** A bot button: Confirm is green, Cancel plain, a screen to open has an arrow. */
function Chip({ button, label, disabled, loading, onPress }: { button: ChatButton; label: string; disabled: boolean; loading: boolean; onPress: () => void }) {
  const look = button.kind === 'confirm' ? styles.chipConfirm : button.kind === 'cancel' ? styles.chipCancel : button.kind === 'route' ? styles.chipRoute : styles.chipAction;
  const textLook = button.kind === 'confirm' || button.kind === 'route' ? styles.chipTextLight : button.kind === 'cancel' ? styles.chipTextCancel : styles.chipText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, look, disabled && !loading && styles.chipOff, pressed && styles.pressed]}
      testID={`chat-btn-${button.id}`}
    >
      {button.kind === 'confirm' ? <Icon name="check" size={16} color={colors.white} /> : null}
      <Text style={textLook}>{label}</Text>
      {button.kind === 'route' ? <Icon name="chevron-right" size={16} color={colors.white} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  grow: { flex: 1 },
  hours: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: colors.cyan100 },
  list: { padding: space.lg, gap: 10 },
  row: { maxWidth: '86%', gap: 2 },
  rowMine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  rowTheirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  who: { paddingHorizontal: 4 },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg },
  mine: { backgroundColor: colors.blue, borderBottomRightRadius: 4 },
  mineText: { color: colors.white },
  bot: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  agent: { backgroundColor: colors.green100, borderWidth: 1, borderColor: 'rgba(28,154,108,0.3)', borderBottomLeftRadius: 4 },
  system: { color: colors.soft, paddingHorizontal: space.lg, paddingVertical: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.pill, borderWidth: 1.5 },
  chipAction: { backgroundColor: colors.surface, borderColor: colors.blue },
  chipRoute: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipConfirm: { backgroundColor: colors.green, borderColor: colors.green },
  chipCancel: { backgroundColor: colors.surface, borderColor: colors.border },
  chipOff: { opacity: 0.5 },
  chipText: { fontFamily: fonts.body700, fontSize: fontSize.body, color: colors.blue },
  chipTextLight: { fontFamily: fonts.body700, fontSize: fontSize.body, color: colors.white },
  chipTextCancel: { fontFamily: fonts.body700, fontSize: fontSize.body, color: colors.soft },
  pressed: { opacity: 0.85 },
  footer: { gap: 10, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  status: { color: colors.soft, textAlign: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1,
    minHeight: touch.min,
    maxHeight: 140,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: fonts.body400,
    fontSize: fontSize.input,
  },
  sendButton: { minHeight: touch.min, minWidth: 72, paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.5 },
  sendText: { fontFamily: fonts.body700, fontSize: fontSize.body, color: colors.white },
  end: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  endText: { fontFamily: fonts.body600, fontSize: fontSize.small, color: colors.tomato },
});
