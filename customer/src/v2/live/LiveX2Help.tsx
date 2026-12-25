import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { CallbackRequest, CallbackRequestItem, CallbackTopic, ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { useCompany } from '@/screens/shared/useCompany';
import { callUrl, emailUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { t2 } from '../i18n';
import { formatDayIst, formatShiftTime, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Btn, Card, Chip, Col, Header, Icon, Li, List, NOTE_FG, Note, Panel, Pill, Row, Screen, Sec, Seg, Sheet, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { plainError } from './jobSeekerForm';

/**
 * "Help", connected (the remade X2Help on Laboura's real server). Laboura's own phone and email come
 * from the server (GET /config `support`): Call opens the dialler, Email opens the mail app, and one
 * the server does not give is not shown. "Ask us to call you back" is a real request (POST
 * /me/callback-requests) and the person's own requests show with the state the server keeps.
 * Chat, "Report a problem" and the sample's questions are left out: none of them is on the server.
 */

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
  const company = useCompany();
  const [sheet, setSheet] = useState(false);
  const [topic, setTopic] = useState<CallbackTopic | null>(null);
  const [when, setWhen] = useState<string>(NOW);
  const [slot, setSlot] = useState<string | null>(null);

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
    ask.mutate({ profileId: activeProfile?.id ?? null, topic, when: callWindow ? 'later' : 'now', from: callWindow?.from ?? null, to: callWindow?.to ?? null, note: null });
  };

  const officer = company.grievanceOfficer;
  const officerLine = [officer.name, officer.email, officer.phone].filter(Boolean).join(' · ');
  const companyLine = [company.cin ? `CIN ${company.cin}` : null, company.registeredOffice].filter(Boolean).join('\n');
  // Only what the server sent about the company: with none of it, nothing is drawn.
  const showCompany = companyLine !== '' || officerLine !== '';

  return (
    <Screen
      testID="x2-help-live"
      header={<Header back title="Help" />}
      sheet={
        <Sheet
          visible={sheet}
          title="We will call you back"
          onClose={() => setSheet(false)}
          actions={<Btn label={ask.isPending ? 'Sending…' : 'Request call back'} disabled={!ready || ask.isPending} onPress={send} testID="x2-request-callback" />}
        >
          <Txt v="lbl">What do you need help with?</Txt>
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
      <Card variant="lift" gap={12}>
        <Txt v="title">Talk to Laboura</Txt>
        {code ? (
          <Panel style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Txt v="tiny" muted>Tell them your ID</Txt>
            <Txt v="h2" style={{ letterSpacing: 1 }} testID="x2-code">{code}</Txt>
          </Panel>
        ) : null}
        {phone || email ? (
          <List>
            {phone ? (
              <Li
                left={
                  <Tile tone="blue" size={40}>
                    <Icon d={ic.phone} size={20} color={tileFg('blue')} sw={2} />
                  </Tile>
                }
                title="Call Laboura"
                sub={phone}
                right={<Btn label="Call" variant="line" size="sm" onPress={() => openUrl(callUrl(phone))} testID="x2-call" />}
                last={!email}
                testID="x2-phone"
              />
            ) : null}
            {email ? (
              <Li
                left={
                  <Tile tone="blue" size={40}>
                    <Icon d={ic.mail} size={20} color={tileFg('blue')} sw={2} />
                  </Tile>
                }
                title="Email Laboura"
                sub={email}
                right={<Btn label="Email" variant="line" size="sm" onPress={() => openUrl(emailUrl(email, code ? `Help · ${code}` : 'Help'))} testID="x2-email" />}
                last
                testID="x2-mail"
              />
            ) : null}
          </List>
        ) : null}

        {waiting ? (
          <Note tone="info">
            <Txt v="note" color={NOTE_FG.info} testID="x2-waiting">
              You have asked for a call. Our team has your request and will call you.
            </Txt>
          </Note>
        ) : ask.isSuccess ? (
          <Note tone="ok">
            <Txt v="note" color={NOTE_FG.ok} testID="x2-callback-done">
              We have your request. A Laboura agent will call you back.
            </Txt>
          </Note>
        ) : (
          <Btn label="Ask us to call you back" variant={phone || email ? 'line' : 'primary'} d={ic.phone} onPress={() => setSheet(true)} testID="x2-callback" />
        )}
      </Card>

      <Sec title="Your requests" />
      {requests.isLoading ? <Txt v="note" testID="x2-requests-loading">Loading…</Txt> : null}
      {requests.isError ? (
        <>
          <Note tone="bad">{plainError(t, requests.error)}</Note>
          <Btn label="Try again" variant="line" size="sm" onPress={() => void requests.refetch()} testID="x2-requests-retry" />
        </>
      ) : null}
      {requests.data && items.length === 0 ? <Txt v="small" muted testID="x2-requests-none">You have not asked for a call yet.</Txt> : null}
      {items.length > 0 ? (
        <List>
          {items.map((r, i) => (
            <Li key={r.id} title={TOPIC_WORDS[r.topic]} sub={requestLine(r)} right={<Pill tone={STATUS[r.status].tone}>{STATUS[r.status].words}</Pill>} last={i === items.length - 1} testID={`x2-request-${r.id}`} />
          ))}
        </List>
      ) : null}

      <Txt v="tiny" muted center>We never ask you to pay anyone for a job. If someone asks you for money, tell us.</Txt>

      {showCompany ? (
        <Card variant="soft" gap={4} testID="x2-company">
          <Txt v="small" w={700}>{company.legalName}</Txt>
          {companyLine ? <Txt v="tiny" muted>{companyLine}</Txt> : null}
          {officerLine ? <Txt v="tiny" muted>{t2('Grievance Officer: {who}', { who: officerLine })}</Txt> : null}
        </Card>
      ) : null}
      <Txt v="link" onPress={() => nav.go('X4Privacy')} testID="x2-privacy">Privacy ›</Txt>
    </Screen>
  );
}
