import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ChatMessage, ChatPage, ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { fonts } from '@/theme';
import { asTyped, t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { rich } from '../i18n/rich';
import { Tight, useKeyboardRoom } from '../keyboard';
import { Pic } from '../pictures';
import { Btn, C, Card, Chip, Col, Header, Icon, NOTE_FG, Note, Row, Txt } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { plainError } from './jobSeekerForm';

/**
 * Chat with Laboura. The assistant (a computer) answers at once, day and night, but only after the person has read what it
 * is and where the question goes, and said yes; "Talk to a person" is always there. A person of the team takes over when it
 * is asked for, about money, or when the assistant is not sure; that answer also comes as a phone notification. Each answer
 * of the assistant can be reported (the app stores ask for it).
 */

/** Something to tap instead of typing, for the first question. */
const FIRST: Record<ProfileKind | 'none', readonly string[]> = {
  job_seeker: ['How do I get an interview?', 'What is left in my registration?', 'When do I pay?'],
  business: ['How do I find people?', 'When do I pay?', 'What happens after the interview?'],
  referral_partner: ['When do I get my money?', 'How do I share my code?', 'What is left in my registration?'],
  none: ['Is Laboura free?', 'How do I register?', 'What is Laboura?'],
};

const MAX = 1000;
const SEND = 'M4 12l16-8-6 16-3-7zM11 13l9-9';

export default function LiveX5Chat() {
  const api = useCustomerApi();
  const { t, language } = useI18n();
  const { activeProfile } = useAuth();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const room = useKeyboardRoom();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [text, setText] = useState('');
  /** Chosen on this page and sent with the first message: ask the assistant, or go straight to a person. */
  const [way, setWay] = useState<'assistant' | 'person' | null>(null);

  const page = useQuery({
    queryKey: queryKeys.chat,
    queryFn: () => api.chat(),
    // While a person of the team has it, their answer shows by itself.
    refetchInterval: (query) => (['waiting', 'with_staff'].includes(query.state.data?.chat?.status ?? '') ? 5_000 : false),
  });
  const keep = (next: ChatPage) => queryClient.setQueryData(queryKeys.chat, next);
  const send = useMutation({
    mutationFn: (words: string) => api.sendChat({ text: words, profileId: activeProfile?.id ?? null, language, ...(way === 'person' ? { toTeam: true } : way === 'assistant' ? { assistantAgreed: true } : {}) }),
    onMutate: () => setText(''),
    onSuccess: keep,
    // Nothing typed is ever lost: it goes back into the box.
    onError: (_e, words) => setText((now) => now || words),
  });
  const person = useMutation({ mutationFn: () => api.chatPerson(), onSuccess: keep });
  const close = useMutation({ mutationFn: () => api.chatClose(), onSuccess: keep });
  const report = useMutation({ mutationFn: (id: string) => api.reportAnswer(id), onSuccess: keep });

  const data = page.data;
  const unread = data?.unread ?? 0;
  useEffect(() => {
    if (unread === 0) return;
    void api
      .chatRead()
      .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.chatUnread }))
      .catch(() => undefined);
  }, [unread, api, queryClient]);

  const chat = data?.chat ?? null;
  const open = chat && chat.status !== 'closed' ? chat : null;
  const messages = chat?.messages ?? [];
  // The assistant has to be allowed once; until then, or without it, a message goes to the team.
  const askFirst = Boolean(data?.assistant.on && !data.assistant.agreed && way === null && !open);
  const withAssistant = Boolean(data?.assistant.on) && way !== 'person' && (open ? open.status === 'assistant' : true);
  const go = (words: string) => {
    const clean = words.trim().slice(0, MAX);
    if (clean && !send.isPending) send.mutate(clean);
  };
  const ready = text.trim().length > 0 && !send.isPending;

  return (
    <View style={styles.page} testID="x5-chat">
      <Tight.Provider value={room === 'tight'}>
        <Header back title="Chat with Laboura" sub={withAssistant ? 'Our assistant answers at once.' : 'Our team answers here.'} />
      </Tight.Provider>
      <ScrollView
        ref={scroller}
        style={styles.flex}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
        testID="x5-messages"
      >
        {page.isLoading ? <LoadingBody /> : null}
        {page.isError && !data ? <ErrorBody error={page.error} onRetry={() => void page.refetch()} /> : null}
        {data ? (
          <>
            {messages.map((m, i) => (
              <Bubble key={m.id} message={m} day={i === 0 || formatDayIst(messages[i - 1]!.at) !== formatDayIst(m.at)} onReport={() => report.mutate(m.id)} />
            ))}
            {send.isPending ? (
              <>
                <View style={[styles.bubble, styles.mine]}>
                  <Txt color={C.white}>{asTyped(send.variables)}</Txt>
                </View>
                <Row gap={8} style={{ paddingVertical: 4 }}>
                  <ActivityIndicator color={C.blue} />
                  <Txt v="small" muted>{withAssistant ? 'Writing an answer…' : 'Sending…'}</Txt>
                </Row>
              </>
            ) : null}

            {askFirst ? (
              <Card variant="lift" gap={12} testID="x5-ask-first">
                <Row gap={10}>
                  <Pic name="chat" size={44} />
                  <Txt v="title" style={styles.flex}>Ask our assistant first?</Txt>
                </Row>
                <Txt v="small" muted>{rich('It is a <b>computer</b>, not a person. It answers at once, day and night, in your language.')}</Txt>
                <Txt v="small" muted>
                  {rich('To write an answer it gets your <b>question</b>, your first name and how far your registration is. The computer belongs to {company}, a company outside India. We never send it your number, address or ID.', { company: data.assistant.company })}
                </Txt>
                <Btn label="Yes, ask the assistant" onPress={() => setWay('assistant')} testID="x5-agree" />
                <Btn label="Talk to a person" variant="line" onPress={() => setWay('person')} testID="x5-person-first" />
              </Card>
            ) : null}

            {!open && !askFirst && !send.isPending ? (
              <Col gap={10}>
                <Txt v="h2">{chat ? 'This chat is closed. Write to start a new one.' : 'How can we help?'}</Txt>
                <Row wrap gap={8}>
                  {FIRST[activeProfile?.kind ?? 'none'].map((q) => (
                    <Chip key={q} label={q} onPress={() => go(t2(q))} />
                  ))}
                </Row>
              </Col>
            ) : null}

            {open?.status === 'waiting' || (way === 'person' && !open) ? (
              <Note tone="info">
                <Txt v="note" color={NOTE_FG.info} testID="x5-waiting">{waitingWords(data, open !== null)}</Txt>
              </Note>
            ) : null}
            {send.isError || person.isError || close.isError || report.isError ? (
              <Note tone="bad">
                <Txt v="note" color={NOTE_FG.bad} testID="x5-error">{plainError(t, send.error ?? person.error ?? close.error ?? report.error)}</Txt>
              </Note>
            ) : null}
            {open && messages.length > 0 && !send.isPending ? (
              <Row wrap gap={8}>
                {open.status === 'assistant' ? <Chip label="Talk to a person" onPress={() => person.mutate()} /> : null}
                <Chip label="My question is solved" onPress={() => close.mutate()} />
              </Row>
            ) : null}
          </>
        ) : null}
      </ScrollView>
      {data && !askFirst ? (
        <View style={[styles.bar, { paddingBottom: room === 'closed' ? 10 + insets.bottom : 8 }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t2('Write here')}
            accessibilityLabel={t2('Your message')}
            placeholderTextColor="#6B7CA0"
            multiline
            maxLength={MAX}
            style={styles.input}
            testID="x5-input"
          />
          <Pressable onPress={ready ? () => go(text) : undefined} accessibilityRole="button" accessibilityLabel={t2('Send')} accessibilityState={{ disabled: !ready }} style={[styles.send, ready ? null : { backgroundColor: C.line }]} testID="x5-send">
            <Icon d={SEND} size={22} color={ready ? C.white : C.grey} sw={2} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** Who answers and when, in true words: a person is there Monday to Saturday, 9 AM to 7 PM. */
function waitingWords(data: ChatPage, sent: boolean): string {
  if (data.team.open) return sent ? t2('Our team has your message. A person answers here. You can close the app: your phone tells you when we answer.') : t2('Write your question. A person of our team answers here.');
  const when = data.team.nextOpensAt ? `${formatDayIst(data.team.nextOpensAt)}, ${formatTimeIst(data.team.nextOpensAt)}` : '';
  return sent ? t2('Our team is away now. A person answers from {when}. Your message is saved.', { when }) : t2('Our team is away now. Write your question, and a person answers from {when}.', { when });
}

function Bubble({ message: m, day, onReport }: { message: ChatMessage; day: boolean; onReport: () => void }) {
  const mine = m.sender === 'customer';
  const who = mine ? null : m.sender === 'assistant' ? t2('Assistant (computer)') : m.name ? t2('{name} from Laboura', { name: m.name }) : 'Laboura';
  return (
    <>
      {day ? <Txt v="tiny" muted center>{asTyped(formatDayIst(m.at))}</Txt> : null}
      <Col gap={4} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%' }}>
        {who ? <Txt v="tiny" muted w={600}>{asTyped(who)}</Txt> : null}
        <View style={[styles.bubble, mine ? styles.mine : m.sender === 'staff' ? styles.staff : null]}>
          <Txt color={mine ? C.white : C.navy}>{asTyped(m.text)}</Txt>
        </View>
        <Row gap={12} style={{ alignSelf: mine ? 'flex-end' : 'flex-start' }}>
          <Txt v="cap" muted>{asTyped(formatTimeIst(m.at))}</Txt>
          {m.sender === 'assistant' ? (
            m.reported ? (
              <Txt v="cap" muted testID={`x5-reported-${m.id}`}>Reported. Thank you.</Txt>
            ) : (
              <Pressable onPress={onReport} accessibilityRole="button" hitSlop={12} style={styles.report} testID={`x5-report-${m.id}`}>
                <Txt v="cap" w={700} color={C.blue}>Report this answer</Txt>
              </Pressable>
            )
          ) : null}
        </Row>
      </Col>
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  flex: { flex: 1 },
  body: { padding: 16, gap: 12, paddingBottom: 20 },
  bubble: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 18, borderTopLeftRadius: 6, paddingVertical: 10, paddingHorizontal: 14 },
  report: { paddingVertical: 10 },
  mine: { alignSelf: 'flex-end', backgroundColor: C.blue, borderColor: C.blue, borderTopLeftRadius: 18, borderTopRightRadius: 6 },
  staff: { backgroundColor: C.blue100, borderColor: C.blueLine },
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12, paddingTop: 10, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line },
  input: { flex: 1, minHeight: 48, maxHeight: 130, borderWidth: 1.5, borderColor: C.blueLine, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 11, fontFamily: fonts.body600, fontSize: 16, color: C.navy, backgroundColor: C.white },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: C.blue },
});
