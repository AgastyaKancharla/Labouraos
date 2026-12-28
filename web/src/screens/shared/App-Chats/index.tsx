import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { sessionStore } from '../../../auth/session';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { Tabs } from '../../../components/Tabs';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { isApiError } from '../../../lib/api/errors';
import { formatDateTimeIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { KIND_LABEL, REASON_LABEL, TOPIC_LABEL, useChat, useChatAction, useChatNumbers, useChats, waitWords, type Chat, type ChatKind, type ChatView } from './api';
import './app-chats.css';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/** Where a person's own page is, for whoever is looking (the first of these the portal has). */
const RECORD: Record<ChatKind, readonly string[]> = {
  job_seeker: ['C-JobSeeker', 'PP-Person', 'CA04-Profile'],
  business: ['C-Business', 'PP-Business', 'CA04-Profile'],
  referral: ['C-Partner', 'CA04-Profile'],
};

/**
 * App chats (owner, 27 Dec 2026): what people write on the Contact page of the Laboura app. The assistant answers first; a chat
 * comes here when a person is asked for, when it is about money, when someone is upset, or when the assistant is not sure.
 * Who waits longest is first. Taking a chat makes it yours; the person's phone rings with every answer. The CEO also sees the
 * numbers: what people ask, how many the assistant solved, how long the others waited, and answers people reported.
 */
export default function AppChats() {
  const ceo = sessionStore.get()?.staff.role === 'ceo';
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<ChatView | 'numbers'>('waiting');
  const open = params.get('c');
  const setOpen = (id: string | null) => setParams((p) => { if (id) p.set('c', id); else p.delete('c'); return p; }, { replace: true });
  return (
    <div className="lb-page">
      <TopBar icon="chat" iconTone="cyan" title="App chats" subtitle="What people write on the Contact page of the Laboura app. Monday to Saturday, 9 AM to 7 PM." />
      <Tabs<ChatView | 'numbers'>
        label="App chats"
        value={view}
        onChange={(v) => { setView(v); setOpen(null); }}
        items={[
          { key: 'waiting', label: 'For us' },
          { key: 'assistant', label: 'With the assistant' },
          { key: 'closed', label: 'Closed' },
          ...(ceo ? [{ key: 'numbers' as const, label: 'Numbers' }] : []),
        ]}
      >
        {view === 'numbers' ? <Numbers onOpen={setOpen} /> : <List view={view} open={open} onOpen={setOpen} />}
        {open ? <OpenChat key={open} id={open} onBack={() => setOpen(null)} /> : null}
      </Tabs>
    </div>
  );
}

function List({ view, open, onOpen }: { view: ChatView; open: string | null; onOpen: (id: string) => void }) {
  const list = useChats(view);
  const now = useNow(30_000);
  if (list.error && !list.data) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  if (!list.data) return <SkeletonCard height={200} />;
  if (!list.data.chats.length) return open ? null : <EmptyState emoji="✅" title={view === 'waiting' ? 'Nobody is waiting' : 'No chats here'} />;
  return (
    <ul className={`ac-list${open ? ' ac-list--behind' : ''}`} data-testid="app-chat-list">
      {list.data.chats.map((c) => (
        <li key={c.id}>
          <button type="button" className="card ac-row" aria-current={open === c.id} onClick={() => onOpen(c.id)}>
            <span className="ac-row__top">
              <strong>{c.person?.name ?? 'Someone who has not registered yet'}</strong>
              {c.waitingSince ? <span className="tag ta">Waiting {waitWords(c.waitingSince, now)}</span> : c.status === 'with_staff' ? <span className="tag tb">We answered</span> : null}
            </span>
            <span className="sub">{[KIND_LABEL[c.kind ?? 'none'], c.person?.code, c.topic ? TOPIC_LABEL[c.topic] : null].filter(Boolean).join(' · ')}</span>
            {c.last ? <span className="ac-row__last">{c.last.sender === 'customer' ? '' : c.last.sender === 'staff' ? 'Us: ' : 'Assistant: '}{c.last.text}</span> : null}
            <span className="sub">{[c.reason ? REASON_LABEL[c.reason] : null, c.assignedTo ? `With ${c.assignedTo.name}` : view === 'waiting' ? 'Nobody has taken it' : null].filter(Boolean).join(' · ')}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function OpenChat({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useChat(id);
  const act = useChatAction();
  const toast = useToast();
  const [text, setText] = useState('');
  const [topic, setTopic] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const count = q.data?.messages.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }); }, [count]);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <SkeletonCard height={300} />;
  const c = q.data;
  const run = (action: 'take' | 'reply' | 'close', body?: Record<string, unknown>, after?: () => void) =>
    act.mutate({ id, action, body }, { onSuccess: after, onError: (e) => toast.error(isApiError(e) ? e.message : 'That did not work. Try again.') });
  const busy = (action: string) => act.isPending && act.variables.action === action;
  const send = () => { if (text.trim()) run('reply', { text: text.trim() }, () => setText('')); };
  return (
    <Card className="ac-chat">
      <div className="ac-chat__head">
        <button type="button" className="btn bs lb-btn" onClick={onBack}>‹ All chats</button>
        <Who chat={c} />
      </div>
      {c.summary ? <p className="ac-note"><strong>Assistant's note:</strong> {c.summary}</p> : null}
      <div className="ac-messages" role="log" aria-label="Messages">
        {c.messages.map((m) => (
          <div key={m.id} className={`ac-msg ac-msg--${m.sender}`}>
            <span className="ac-msg__who">{m.sender === 'customer' ? (c.person?.name ?? 'Customer') : m.sender === 'assistant' ? 'Assistant' : (m.staffName ?? 'Laboura')} · {formatDateTimeIST(m.at)}</span>
            <span className="ac-msg__text">{m.text}</span>
            {m.reported ? <span className="tag tr">Reported by the customer</span> : null}
          </div>
        ))}
        <div ref={end} />
      </div>
      {c.status === 'closed' ? (
        <p className="sub">This chat is closed. When the person writes again, a new chat opens.</p>
      ) : c.status === 'with_staff' && c.mine ? (
        <>
          <textarea
            className="inp ac-write" aria-label="Your answer" placeholder="Write your answer" maxLength={1000} rows={3} value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!act.isPending) send(); } }}
          />
          <div className="ac-actions">
            <Button variant="primary" loading={busy('reply')} disabled={!text.trim()} onClick={send}>Send</Button>
            <SearchSelect className="inp" aria-label="What it was about" value={topic || c.topic || ''} onChange={(e) => setTopic(e.target.value)}>
              <option value="" disabled>What was it about?</option>
              {Object.entries(TOPIC_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </SearchSelect>
            <Button variant="secondary" loading={busy('close')} disabled={!(topic || c.topic)} onClick={() => run('close', { topic: topic || c.topic })}>Solved, close</Button>
          </div>
        </>
      ) : (
        <div className="ac-actions">
          <Button variant="primary" loading={busy('take')} onClick={() => run('take')}>{c.assignedTo ? `Take over from ${c.assignedTo.name}` : 'Take this chat'}</Button>
        </div>
      )}
    </Card>
  );
}

function Who({ chat }: { chat: Chat }) {
  const portal = usePortal();
  const to = useScreenPath();
  const page = chat.kind ? RECORD[chat.kind].find((id) => portal.screens.some((s) => s.id === id)) : undefined;
  return (
    <div>
      <strong>{chat.person?.name ?? 'Someone who has not registered yet'}</strong>
      <div className="sub">
        {KIND_LABEL[chat.kind ?? 'none']}
        {chat.person ? <> · {page ? <Link to={to(page, { id: chat.person.code })}>{chat.person.code}</Link> : chat.person.code}</> : null}
      </div>
    </div>
  );
}

function Numbers({ onOpen }: { onOpen: (id: string) => void }) {
  const [days, setDays] = useState(7);
  const q = useChatNumbers(days, true);
  const d = q.data;
  const share = (n: number) => (d?.chats ? `${Math.round((n / d.chats) * 100)}% of all` : undefined);
  const table = (title: string, rows: { key: string; n: number }[], words: Record<string, string>) => (
    <Card title={title}>
      {rows.length ? <ul className="ac-count">{rows.map((r) => <li key={r.key}><span>{words[r.key] ?? r.key}</span><strong>{r.n}</strong></li>)}</ul> : <p className="sub">Nothing yet.</p>}
    </Card>
  );
  return (
    <div className="ac-numbers">
      <div className="ac-actions" role="group" aria-label="Period">
        {[1, 7, 30, 90].map((n) => <button key={n} type="button" className={`tag ${n === days ? 'tb' : 'tn'}`} aria-pressed={n === days} onClick={() => setDays(n)}>{n === 1 ? 'Last 24 hours' : `Last ${n} days`}</button>)}
      </div>
      {q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      <StatGrid>
        <StatTile counts="Chats waiting for a person from our team." label="Waiting now" value={d?.waiting ?? '—'} tone="orange" loading={q.isPending} />
        <StatTile counts="All chats started in the app." label="Chats" value={d?.chats ?? '—'} tone="royal" loading={q.isPending} />
        <StatTile counts="Chats that never needed our team." label="Solved by the assistant alone" value={d?.solvedByAssistant ?? '—'} detail={d ? share(d.solvedByAssistant) : undefined} tone="good" loading={q.isPending} />
        <StatTile counts="Chats passed to a person." label="Came to our team" value={d?.handedOver ?? '—'} detail={d ? share(d.handedOver) : undefined} tone="violet" loading={q.isPending} />
        <StatTile counts="The middle time until a person answered." label="Usual wait for a person" value={d?.middleWaitMinutes == null ? '—' : `${d.middleWaitMinutes} min`} detail="Nights and Sundays count too" tone="cyan" loading={q.isPending} />
      </StatGrid>
      {d ? (
        <>
          {table('What people ask about', d.topics, TOPIC_LABEL)}
          {table('Why a person was needed', d.reasons, REASON_LABEL)}
          {table('Who writes', d.kinds, KIND_LABEL)}
          <Card title="Answers people reported as wrong">
            {d.reported.length ? <ul className="ac-count">{d.reported.map((r) => <li key={r.id}><span>{r.text}</span><button type="button" className="btn bs lb-btn" onClick={() => onOpen(r.chatId)}>Open</button></li>)}</ul> : <p className="sub">None.</p>}
          </Card>
        </>
      ) : null}
    </div>
  );
}
