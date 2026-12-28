import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { CallbackRequest, CallbackRequestItem, CallbackTopic, ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { callUrl, emailUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { t2 } from '../i18n';
import { formatDayIst, formatShiftTime, formatTimeIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { Between, Btn, C, Card, Chip, Col, Header, Icon, Li, List, NOTE_FG, Note, Panel, Pill, Row, Screen, Sec, Seg, Sheet, Side, Tabs, TileIcon, Txt, ic, type Tone } from '../ui';
import { Pic } from '../pictures';
import { CompanyCard } from './accountParts';
import { OFFICE_HOURS, officeOpen } from './designPartner';
import { plainError } from './jobSeekerForm';
import { useMeetingsOn } from './payParts';

/**
 * "Help", connected (the remade X2Help on Laboura's real server). Laboura's own phone and email come
 * from the server (GET /config `support`): Call opens the dialler, Email opens the mail app, and one
 * the server does not give is not shown. "Ask us to call you back" is a real request (POST
 * /me/callback-requests) and the person's own requests show with the state the server keeps.
 * Drawn as the design's X2Help. The hours are the company's own office hours. The common questions are only those whose
 * answer is true in this app for everyone, and name no fee. "Report a problem" opens the same call-back request with what
 * is reported as its note for the agent; it shows only while a request can be sent.
 *
 * 27 Dec 2026 (owner): this is the Contact page, the last tab of everyone. The chat (assistant, then our team) is first; an
 * older server has none and the page is what it was.
 */

interface Question { q: string; a: string }

/** Questions of every kind of person, answered with what this app really does. */
const QA: readonly Question[] = [
  { q: 'Can I change my details?', a: 'Yes. Open Me or Account and tap Edit my details. A detail that was checked from your ID or signed in an agreement is fixed. Ask us for a call to change it.' },
  { q: 'Do others see my phone number?', a: 'No. This app does not show your number to a business, a job seeker or a partner.' },
  { q: 'Someone asks me for money. What do I do?', a: 'Do not pay until you check with us. Call Laboura, and we will tell you if it is really from us.' },
  { q: 'I forgot my PIN', a: 'On the log-in page, type your number and tap Forgot PIN.' },
  { q: 'How do I delete my account?', a: 'Open Me or Account and tap Delete my account. Our team finishes it within 30 days.' },
];

/** What each kind of person asks most. `meetings`: true only while interviews are fixed and paid in the app. */
const OWN_QA: Record<ProfileKind, readonly (Question & { meetings?: true })[]> = {
  job_seeker: [
    { q: 'How do I get an interview?', a: 'Tap Interested on a job. When the business is also interested, it offers you times. Pick one, and your interview is fixed.', meetings: true },
    { q: 'When do I pay?', a: 'Only when an interview is waiting for you. Looking at jobs and tapping Interested are free. You see the amount before you pay.', meetings: true },
    { q: 'How long does the ID check take?', a: 'The QR on your Aadhaar card is checked at once. Another ID is checked by our team, Monday to Saturday.' },
    { q: 'Why do I see so few jobs?', a: 'Add more kinds of work, a longer distance or a wider pay range under Edit my details.' },
  ],
  business: [
    { q: 'How do I find people?', a: 'Open a vacancy, then tap Interested on the people you like. When a person is also interested, you offer times for the interview.', meetings: true },
    { q: 'When do I pay?', a: 'Only after you and a person are both interested. Posting vacancies and looking at people are free. You see the amount before you pay.', meetings: true },
    { q: 'Can I change a vacancy?', a: 'Yes. Open Home, then Vacancies. Tap the vacancy and change it.' },
  ],
  referral_partner: [
    { q: 'When do I earn?', a: 'When a person you referred joins a job. Registering alone is not paid.' },
    { q: 'How do I get my money?', a: 'Finish your ID check and add your UPI ID under Payouts. Our team checks and approves each payout.' },
  ],
};

/** What can be reported. The words (in English) go with the call-back request, so the agent knows before calling. */
const REPORTS: readonly { n: string; about: CallbackTopic; tone: Tone; i: string }[] = [
  { n: 'Someone asked me for money', about: 'other', tone: 'red', i: ic.warn },
  { n: 'Fake job or fake person', about: 'other', tone: 'blue', i: 'M12 3l7 3v6c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6zM9 9l6 6M15 9l-6 6' },
  { n: 'Payment or refund problem', about: 'payment', tone: 'blue', i: ic.rupee },
  { n: 'App not working', about: 'other', tone: 'blue', i: 'M7 3h10v18H7zM11 18h2' },
];

const FAKE = REPORTS[1]!;

const TOPIC_WORDS: Record<CallbackTopic, string> = {
  registration: 'Registration',
  payment: 'Payment',
  interview: 'Interview',
  refund: 'Refund',
  business: 'My business',
  referral: 'Referrals and payouts',
  profile_change: 'Change my details',
  other: 'Something else',
};

/** What each kind of person can ask a call about (the server's own topics). */
const TOPICS: Record<ProfileKind | 'none', readonly CallbackTopic[]> = {
  job_seeker: ['registration', 'interview', 'payment', 'refund', 'profile_change', 'other'],
  business: ['registration', 'business', 'interview', 'payment', 'profile_change', 'other'],
  referral_partner: ['registration', 'referral', 'profile_change', 'other'],
  none: ['registration', 'other'],
};

const NOW = 'As soon as possible';
const LATER = 'At a time I choose';
const WHEN = [NOW, LATER] as const;

/** The server keeps a time of day (India time), not a date: these are the times offered. */
export const CALL_WINDOWS: readonly { label: string; from: string; to: string }[] = [
  { label: 'Morning · 9 AM to 12 PM', from: '09:00', to: '12:00' },
  { label: 'Afternoon · 12 PM to 4 PM', from: '12:00', to: '16:00' },
  { label: 'Evening · 4 PM to 9 PM', from: '16:00', to: '21:00' },
];

const STATUS: Record<CallbackRequestItem['status'], { words: string; tone: Tone }> = {
  open: { words: 'Waiting', tone: 'amber' },
  assigned: { words: 'Agent will call', tone: 'blue' },
  done: { words: 'Done', tone: 'green' },
  cancelled: { words: 'Closed', tone: 'grey' },
};

const dayAndTime = (iso: string): string => (Number.isNaN(new Date(iso).getTime()) ? '' : `${formatDayIst(iso)}, ${formatTimeIst(iso)}`);

/** "Asked on Mon 9 Nov, 9:12 AM · call between 10:00 AM and 12:00 PM · done on Tue 10 Nov". */
export function requestLine(r: CallbackRequestItem): string {
  const asked = dayAndTime(r.createdAt);
  const done = r.doneAt && !Number.isNaN(new Date(r.doneAt).getTime()) ? formatDayIst(r.doneAt) : '';
  return [
    asked ? t2('Asked on {when}', { when: asked }) : null,
    r.preferredFrom && r.preferredTo ? t2('call between {from} and {to}', { from: formatShiftTime(r.preferredFrom), to: formatShiftTime(r.preferredTo) }) : null,
    done ? t2('done on {date}', { date: done }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export default function LiveX2Help() {
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const queryClient = useQueryClient();
  const { activeProfile } = useAuth();
  const support = useSupport();
  /** Came from "Report this job" or "Report this person": which one, for the agent. The sheet is open at once. */
  const about = useParams().report ?? '';
  const [sheet, setSheet] = useState(about !== '');
  const [topic, setTopic] = useState<CallbackTopic | null>(about ? 'other' : null);
  const [when, setWhen] = useState<string>(NOW);
  const [slot, setSlot] = useState<string | null>(null);
  /** What is being reported (the note for the agent); null for a plain call back. */
  const [report, setReport] = useState<string | null>(about ? FAKE.n : null);
  const [question, setQuestion] = useState<number | null>(null);
  const [now] = useState(() => Date.now());
  const isOpen = officeOpen(now);
  const tab = useParams().tab === '1';
  const meetings = useMeetingsOn();
  const kind = activeProfile?.kind ?? null;
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const chatOn = config.data?.chat === true;
  const chat = useQuery({ queryKey: queryKeys.chat, queryFn: () => api.chat(), enabled: chatOn, retry: false });
  const going = chat.data?.chat && chat.data.chat.status !== 'closed' ? chat.data.chat : null;
  const unread = chat.data?.unread ?? 0;
  const questions: readonly Question[] = [...(kind ? OWN_QA[kind].filter((x) => !x.meetings || meetings) : []), ...QA];

  const requests = useQuery({ queryKey: queryKeys.callbackRequests, queryFn: () => api.callbackRequests() });
  const ask = useMutation({
    mutationFn: (request: CallbackRequest) => api.requestCallback(request),
    onSuccess: () => {
      setSheet(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.callbackRequests });
    },
  });

  const phone = support.phone;
  const email = support.email;
  const code = activeProfile?.code ?? null;
  const topics = TOPICS[activeProfile?.kind ?? 'none'];
  const items = requests.data ?? [];
  // The server keeps one waiting request for an account: a second one would not be a new request.
  const waiting = items.some((r) => r.status === 'open' || r.status === 'assigned');
  const callWindow = when === LATER ? (CALL_WINDOWS.find((w) => w.label === slot) ?? null) : null;
  const ready = topic !== null && (when === NOW || callWindow !== null);

  const send = () => {
    if (topic === null || ask.isPending) return;
    if (when === LATER && callWindow === null) return;
    ask.mutate({ profileId: activeProfile?.id ?? null, topic, when: callWindow ? 'later' : 'now', from: callWindow?.from ?? null, to: callWindow?.to ?? null, note: report === FAKE.n && about ? `${report} · ${about}`.slice(0, 200) : report });
  };
  const openSheet = (what: (typeof REPORTS)[number] | null) => {
    setReport(what?.n ?? null);
    if (what) setTopic(topics.includes(what.about) ? what.about : 'other');
    ask.reset();
    setSheet(true);
  };
  // One request waits at a time on the server, so nothing more can be sent while one does.
  const canAsk = !waiting && !ask.isSuccess;

  return (
    <Screen
      testID="x2-help-live"
      header={<Header back={!tab} title="Contact us" sub="Answers, chat and our number, in one place." />}
      tabs={tab && kind ? <Tabs kind={kind === 'job_seeker' ? 'js' : kind === 'business' ? 'biz' : 'ref'} active="contact" plain /> : undefined}
      sheet={
        <Sheet
          visible={sheet && canAsk}
          title="We will call you back"
          onClose={() => setSheet(false)}
          actions={<Btn label={ask.isPending ? 'Sending…' : 'Request call back'} disabled={!ready || ask.isPending} onPress={send} testID="x2-request-callback" />}
        >
          {report !== null ? (
            <Note tone="info">
              <Txt v="note" color={NOTE_FG.info} testID="x2-reporting">
                {t2('You are reporting: {what}', { what: t2(report) })}
              </Txt>
            </Note>
          ) : null}
          <Txt v="lbl">How can we help?</Txt>
          <Row wrap gap={8}>
            {topics.map((key) => (
              <Chip key={key} label={TOPIC_WORDS[key]} on={topic === key} onPress={() => setTopic(key)} />
            ))}
          </Row>
          <Txt v="lbl">When</Txt>
          <Seg options={WHEN} value={when} onChange={setWhen} />
          {when === LATER ? (
            <Col gap={8}>
              {CALL_WINDOWS.map((w) => (
                <Chip key={w.label} label={w.label} on={slot === w.label} onPress={() => setSlot(w.label)} block />
              ))}
            </Col>
          ) : null}
          {ask.isError ? (
            <Note tone="bad">
              <Txt v="note" color={NOTE_FG.bad} testID="x2-callback-error">
                {plainError(t, ask.error)}
              </Txt>
            </Note>
          ) : null}
        </Sheet>
      }
    >
      {chatOn ? (
        <Card variant={unread > 0 ? 'focus' : 'lift'} gap={12} testID="x2-chat">
          <Between>
            <Row gap={10} style={styles.shrink}>
              <Pic name="chat" size={44} />
              <Txt v="title" style={styles.shrink}>{unread > 0 ? 'Laboura answered you' : 'Ask us anything'}</Txt>
            </Row>
            {unread > 0 ? <Pill tone="red">{t2('{n} new', { n: unread })}</Pill> : going ? <Pill tone="blue" dot>Chat is open</Pill> : null}
          </Between>
          <Txt v="small" muted>
            {chat.data?.assistant.on ? 'Our assistant answers at once, day and night. A person of our team takes over when you want one.' : 'Write to us. A person of our team answers, Monday to Saturday, 9 AM to 7 PM.'}
          </Txt>
          <Btn label={unread > 0 ? 'Read the answer' : going ? 'Go on with the chat' : 'Start a chat'} d={ic.chat} onPress={() => nav.go('X5Chat')} testID="x2-open-chat" />
        </Card>
      ) : null}

      <Card variant="lift" gap={12}>
        <Between>
          <Row gap={10} style={styles.shrink}>
              <Pic name="talk" size={44} />
              <Txt v="title" style={styles.shrink}>Talk to Laboura</Txt>
            </Row>
          <Pill tone={isOpen ? 'green' : 'grey'} dot>{isOpen ? 'Open now' : 'Closed now'}</Pill>
        </Between>
        <Txt v="small" muted testID="x2-hours">{OFFICE_HOURS}</Txt>
        {code ? (
          <Panel style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Txt v="tiny" muted style={styles.shrink}>Keep your Laboura ID ready</Txt>
            <Txt v="h2" numberOfLines={1} style={{ letterSpacing: 1, flexShrink: 0 }} testID="x2-code">{code}</Txt>
          </Panel>
        ) : null}
        <Side>
          {phone ? (
            <View style={styles.contact} testID="x2-phone">
              <Pic name="phone" size={40} />
              <Txt v="small" w={700} center>Call Laboura</Txt>
              <Txt v="tiny" muted center fit>{phone}</Txt>
              <Btn label="Call" variant="line" size="sm" block onPress={() => openUrl(callUrl(phone))} testID="x2-call" />
            </View>
          ) : null}
          {email ? (
            <View style={styles.contact} testID="x2-mail">
              <Pic name="mail" size={40} />
              <Txt v="small" w={700} center>Email Laboura</Txt>
              <Txt v="tiny" muted center fit>{email}</Txt>
              <Btn label="Email" variant="line" size="sm" block onPress={() => openUrl(emailUrl(email, code ? `Help · ${code}` : 'Help'))} testID="x2-email" />
            </View>
          ) : null}
        </Side>

        {waiting ? (
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info} testID="x2-waiting">
              You have asked for a call. Our team has your request and will call you.
            </Txt>
          </Note>
        ) : ask.isSuccess ? (
          <Note tone="ok">
            <Txt v="note" color={NOTE_FG.ok} testID="x2-callback-done">
              We have your request. Someone from our team will call you.
            </Txt>
          </Note>
        ) : (
          <Btn label="Ask us to call you back" variant={phone || email ? 'line' : 'primary'} d={ic.phone} onPress={() => openSheet(null)} testID="x2-callback" />
        )}
      </Card>

      {items.length > 0 || requests.isLoading || requests.isError ? <Sec title="Your requests" /> : null}
      {requests.isLoading ? <Txt v="note" testID="x2-requests-loading">Loading…</Txt> : null}
      {requests.isError ? (
        <>
          <Note tone="bad">{plainError(t, requests.error)}</Note>
          <Btn label="Try again" variant="line" size="sm" onPress={() => void requests.refetch()} testID="x2-requests-retry" />
        </>
      ) : null}
      {items.length > 0 ? (
        <List>
          {items.map((r, i) => (
            <Li key={r.id} title={TOPIC_WORDS[r.topic]} sub={requestLine(r)} right={<Pill tone={STATUS[r.status].tone}>{STATUS[r.status].words}</Pill>} last={i === items.length - 1} testID={`x2-request-${r.id}`} />
          ))}
        </List>
      ) : null}

      <Sec title="Common questions" />
      <List>
        {questions.map((x, i) => {
          const shown = question === i;
          return (
            <Pressable
              key={x.q}
              onPress={() => setQuestion(shown ? null : i)}
              accessibilityRole="button"
              accessibilityState={{ expanded: shown }}
              style={[styles.faq, i === questions.length - 1 ? { borderBottomWidth: 0 } : null]}
              testID={`x2-faq-${i}`}
            >
              <Between>
                <Txt v="small" w={700} style={styles.faqQ}>{x.q}</Txt>
                <Icon d={shown ? 'M5 12h14' : ic.plus} size={18} color={C.chev} />
              </Between>
              {shown ? <Txt v="small" muted style={{ marginTop: 8 }}>{x.a}</Txt> : null}
            </Pressable>
          );
        })}
      </List>

      {canAsk ? (
        <>
          <Sec title="Report a problem" />
          <List>
            {REPORTS.map((r, i) => (
              <Li key={r.n} left={<TileIcon d={r.i} tone={r.tone} size={38} />} title={r.n} chevron onPress={() => openSheet(r)} last={i === REPORTS.length - 1} testID={`x2-report-${i}`} />
            ))}
          </List>
        </>
      ) : null}
      <Txt v="tiny" muted center>Not sure about a payment? Call us before you pay.</Txt>

      <CompanyCard testID="x2-company" />
      <Txt v="link" onPress={() => nav.go('X4Privacy')} style={{ paddingVertical: 11 }} testID="x2-privacy">Privacy ›</Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  contact: { flexGrow: 1, alignItems: 'center', gap: 4, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  shrink: { flexShrink: 1 },
  faq: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.sep, minHeight: 60, justifyContent: 'center', backgroundColor: C.white },
  faqQ: { flex: 1, paddingRight: 10 },
});
