import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { say } from '../../data/core';
import { useChat, useSupport } from '../../data/useSupport';
import { useFlags } from '../../data/useFlags';
import { dayKey, addDays } from '../../data/when';
import { t } from '../../i18n';
import { day, time } from '../../i18n/format';
import { go, useParams } from '../../nav';
import { C } from '../../theme';
import { Btn, Card, Chip, Foot, IconBtn, Input, Logo, Note, Row, Screen, TextBtn, Top, Txt, Wrong } from '../../ui';
import { Loaded, useWho } from './parts';

const QUESTIONS: Record<string, string[]> = {
  job_seeker: ['Where is my payment?', 'Change my interview time', 'What is a hit?'],
  business: ['Where is my payment?', 'Change my interview time', 'I need a worker replaced'],
  referral_partner: ['Where is my reward?', 'Why is my person not shown?'],
};
/** What another page may open the chat about: the words put into the box, to send or change. */
const ABOUT: Record<string, string> = {
  details: 'I want to change my details.',
  payment: 'I have a question about a payment.',
  interview: 'I have a problem with my interview.',
  money_back: 'I want my money back.',
  copy: 'I want a copy of my details.',
  number: 'I want to change my mobile number.',
  team: 'I want to add or remove a person who can log in.',
  stop: 'I want to stop a permission.',
  restart: 'I want to start again.',
};

/** H04: the chat with our team (and the assistant, only after the person said yes to it). */
export default function H04Chat() {
  const { profileId, role } = useWho();
  const chat = useChat(profileId || null);
  const { ready } = useFlags();
  const support = useSupport();
  const { about } = useParams();
  const [text, setText] = useState(() => (about && ABOUT[about] ? t(ABOUT[about]) : ''));
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const page = chat.data;
  const messages = page?.chat?.messages ?? [];
  const status = page?.chat?.status ?? null;
  const askFirst = chat.askFirst;
  const off = ready && !support.chat;
  useEffect(() => {
    if (off) go('H03-Contact');
  }, [off]);
  const send = async (words: string, to?: 'assistant' | 'team') => {
    const done = await chat.send.run(words, to);
    if (done.ok) setText('');
  };
  const problem = chat.send.error ?? chat.person.error ?? chat.close.error;
  const today = dayKey();
  const label = (at: string) => {
    const key = dayKey(Date.parse(at));
    return key === today ? t('Today') : key === addDays(today, -1) ? t('Yesterday') : day(at);
  };
  return (
    <Screen
      top={<Top title="Live Chat" back="H01-Help" />}
      scroll={false}
      foot={
        page && !askFirst ? (
          <Foot style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 }}>
            <View style={{ flex: 1 }}>
              <Input label="Your message" placeholder="Type here" value={text} onChange={setText} max={1000} onDone={() => void send(text)} testID="chat-box" />
            </View>
            <IconBtn n="send" label="Send" color={C.royal} onPress={() => void send(text)} testID="chat-send" />
          </Foot>
        ) : null
      }
    >
      <Row style={{ paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
        <Logo width={40} />
        <View style={{ flex: 1 }}>
          <Txt v="h3">{status === 'assistant' ? 'Laboura assistant' : 'Laboura team'}</Txt>
          <Txt v="small">{status === 'assistant' ? 'A computer answers' : page && !page.team.open && page.team.nextOpensAt ? t('Our team is back {when}', { when: `${day(page.team.nextOpensAt)}, ${time(page.team.nextOpensAt)}` }) : 'We answer in the app'}</Txt>
        </View>
        {status && status !== 'closed' ? <Btn sm kind="ghost" icon="check" label="Solved" busy={chat.close.pending} onPress={() => void chat.close.run()} testID="chat-solved" /> : null}
      </Row>
      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, gap: 10, padding: 20, paddingTop: 12 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}>
        <Note tone="warn" icon="shield">
          {'<b>Never pay anyone outside this app.</b>'}
        </Note>
        <Loaded of={[chat]}>
          {messages.map((m, i) => {
            const mine = m.sender === 'customer';
            const previous = messages[i - 1];
            return (
              <View key={m.id} style={{ gap: 4 }}>
                {!previous || dayKey(Date.parse(previous.at)) !== dayKey(Date.parse(m.at)) ? (
                  <Txt v="small" raw center style={{ fontWeight: '700' }}>
                    {label(m.at)}
                  </Txt>
                ) : null}
                <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '84%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: mine ? C.royal : C.sky }}>
                  <Txt raw style={{ color: mine ? C.white : C.ink }}>
                    {m.text}
                  </Txt>
                </View>
                {m.sender === 'assistant' && !m.reported ? <TextBtn label="This answer is wrong" tone="soft" size={13} onPress={() => void chat.report.run(m.id)} style={{ alignSelf: 'flex-start' }} /> : null}
              </View>
            );
          })}
          {askFirst && page ? (
            <Card kind="tint">
              <Txt v="b">Who should answer?</Txt>
              <Txt v="small" raw>
                {t('The assistant is a computer made with {company}. It reads what you write here. Our team can answer instead.', { company: page.assistant.company })}
              </Txt>
              <Input label="Your message" placeholder="Type your question" value={text} onChange={setText} max={1000} lines={2} testID="chat-first" />
              <Btn label="Ask our team" busy={chat.send.pending} disabled={!text.trim()} onPress={() => void send(text, 'team')} testID="chat-team" />
              <Btn label="Ask the assistant" kind="ghost" disabled={!text.trim() || chat.send.pending} onPress={() => void send(text, 'assistant')} testID="chat-assistant" />
            </Card>
          ) : null}
          {status === 'assistant' ? <Btn label="Talk to a person" kind="soft" busy={chat.person.pending} onPress={() => void chat.person.run()} testID="chat-person" /> : null}
          {status === 'waiting' ? <Note icon="clock">{page?.team.open ? 'Our team has your message. The answer comes here.' : 'Our team is away now. The answer comes here when they are back.'}</Note> : null}
          {status === 'closed' ? <Note tone="good">This chat is closed. Write again any time.</Note> : null}
          {problem ? <Wrong raw>{say(problem)}</Wrong> : null}
          <View style={{ marginTop: 'auto', alignItems: 'flex-end', gap: 8 }}>
            {!messages.length || status === 'closed' ? (
              <>
                <Txt v="small">Tap a question</Txt>
                {(QUESTIONS[role ?? 'job_seeker'] ?? []).map((q) => (
                  <Chip key={q} onPress={() => setText(t(q))}>
                    {q}
                  </Chip>
                ))}
              </>
            ) : null}
          </View>
        </Loaded>
      </ScrollView>
    </Screen>
  );
}
