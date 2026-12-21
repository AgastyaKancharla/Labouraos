import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { isApiError, ApiError } from '../../../lib/api/errors';
import { useLiveEvent } from '../../../lib/live/liveChannel';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { fill, inboxText as w } from '../../../i18n/inbox';
import { useCallActions } from '../_lib/useCallActions';
import { OutcomeChips } from '../CA18-WhatsApp/OutcomeChips';
import { StartWhatsAppButton } from '../_lib/StartWhatsApp';
import { last4, recordToCall } from '../CA18-WhatsApp/helpers';
import { fetchOlder, inboxKeys, postPresence, useInboxConfig, useInboxItem, useInboxList, useTake, type InboxTab, type TimelineEvent } from './api';
import { InboxList } from './InboxList';
import { Timeline } from './Timeline';
import './inbox.css';

const TABS: readonly InboxTab[] = ['todo', 'waiting', 'done', 'pile'];

/** The new Inbox for call agents (behind the inbox_screen switch). The old WhatsApp and Call tabs stay as they are. */
export default function InboxScreen() {
  const config = useInboxConfig();
  if (config.isLoading) return <SkeletonCard />;
  if (!config.data?.screen) {
    return (
      <div className="lb-page lb-ca">
        <TopBar icon="callCenter" iconTone="good" title={w.title} subtitle={w.subtitle} />
        <EmptyState title={w.off} />
      </div>
    );
  }
  return <InboxBody />;
}

function InboxBody() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get('tab') as InboxTab) ? params.get('tab') : 'todo') as InboxTab;
  const selected = params.get('i');
  const now = useNow();
  const qc = useQueryClient();
  const list = useInboxList(tab);
  const rows = useMemo(() => list.data?.pages.flatMap((p) => p.rows) ?? [], [list.data]);
  const counts = list.data?.pages[0]?.counts;

  // Live: a new message, a hand-out or a call change refreshes. The 15-second poll is the fallback.
  const refresh = () => void qc.invalidateQueries({ queryKey: inboxKeys.all });
  useLiveEvent('whatsapp_message', refresh);
  useLiveEvent('whatsapp_update', refresh);
  useLiveEvent('work_assigned', refresh);
  useLiveEvent('call_status', refresh);

  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    setParams(p, { replace: true });
  };

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="callCenter" iconTone="good" title={w.title} subtitle={w.subtitle} />
      <div className="ib-app">
        <div className="ib-left">
          <div className="ib-tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ib-tab${tab === t ? ' on' : ''}`} onClick={() => set({ tab: t, i: null })}>
                {w.tabs[t]}
                {counts ? ` (${counts[t]})` : ''}
              </button>
            ))}
          </div>
          {list.isLoading && <SkeletonCard />}
          {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
          {list.data && rows.length === 0 && <p className="ib-empty">{w.empty[tab]}</p>}
          {rows.length > 0 && <InboxList rows={rows} selected={selected} now={now} onPick={(id) => set({ i: id })} />}
          {list.hasNextPage && (
            <Button onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>
              {w.loadMore}
            </Button>
          )}
        </div>
        <div className="ib-right">{selected ? <ItemPane id={selected} /> : <p className="ib-empty">{w.pickOne}</p>}</div>
      </div>
    </div>
  );
}

function ItemPane({ id }: { id: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const to = useScreenPath();
  const query = useInboxItem(id);
  const take = useTake();
  const { call } = useCallActions();
  const [older, setOlder] = useState<TimelineEvent[]>([]);
  const [olderBefore, setOlderBefore] = useState<string | null>(null);
  const [more, setMore] = useState<boolean | null>(null);
  const [others, setOthers] = useState<string[]>([]);
  const [text, setText] = useState('');

  useEffect(() => {
    setOlder([]);
    setOlderBefore(null);
    setMore(null);
    setText('');
  }, [id]);

  // "Looking" marker: every 30 seconds while the item is open. Soft only, never ownership.
  useEffect(() => {
    let live = true;
    const ping = () =>
      postPresence(id)
        .then((r) => live && setOthers(r.others.map((o) => o.name)))
        .catch(() => undefined);
    void ping();
    const timer = setInterval(() => void ping(), 30_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id]);

  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : w.failed);
  const reply = useMutation({
    mutationFn: (conversationId: string) => api.post(`/whatsapp/conversations/${encodeURIComponent(conversationId)}/reply`, { text }),
    onSuccess: () => {
      setText('');
      toast.success(w.reply.sent);
      void qc.invalidateQueries({ queryKey: inboxKeys.all });
    },
    onError: fail,
  });
  // Call: a record goes through POST /calls; a chat with no record through the chat call; a number with only missed rings through the call tab.
  const callNew = useMutation({
    mutationFn: (path: string) => api.post<{ known?: boolean; subjectType?: 'job_seeker' | 'business' | 'referral'; subjectId?: string }>(path, {}),
    onSuccess: (r) => {
      if (r?.known && r.subjectType && r.subjectId) call({ subjectType: r.subjectType, subjectId: r.subjectId, purpose: 'general' });
      else toast.success(w.calling);
    },
    onError: (e) => {
      const record = recordToCall(e);
      if (record) call({ ...record, purpose: 'general' });
      else fail(e);
    },
  });

  if (query.isLoading) return <SkeletonCard />;
  if (query.isError || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const { item } = query.data;
  const events = [...older, ...query.data.timeline];
  const hasMore = more ?? query.data.hasMore;
  const before = olderBefore ?? query.data.olderBefore;
  const canCall = Boolean((item.subjectType && item.subjectId) || item.conversationId || item.openCallbackTaskId);
  const mine = item.owner !== null;
  const showOthers = [...new Set([...others, ...query.data.others.map((o) => o.name)])];

  const doCall = () => {
    if (item.subjectType && item.subjectId) call({ subjectType: item.subjectType as 'job_seeker' | 'business' | 'referral', subjectId: item.subjectId, purpose: 'general' });
    else if (item.conversationId) callNew.mutate(`/whatsapp/conversations/${encodeURIComponent(item.conversationId)}/call`);
    else if (item.openCallbackTaskId) callNew.mutate(`/call-tab/missed/${encodeURIComponent(item.openCallbackTaskId)}/call`);
  };
  const doTake = () =>
    take.mutate(id, {
      onSuccess: () => toast.success(w.taken),
      onError: (e) => {
        const code = e instanceof ApiError ? (e.details as { code?: string } | undefined)?.code : undefined;
        toast.error(code === 'NOT_YOURS' ? w.notYours : code === 'NOTHING_TO_TAKE' ? w.nothingToTake : isApiError(e) ? e.message : w.failed);
      },
    });
  const loadOlder = async () => {
    if (!before) return;
    try {
      const r = await fetchOlder(id, before);
      setOlder((prev) => [...r.timeline, ...prev]);
      setOlderBefore(r.olderBefore);
      setMore(r.hasMore);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div>
      <div className="ib-head">
        <strong>{item.name ?? `${w.newNumber} ${last4(item.phone)}`}</strong>
        <span className={`ib-chip s-${item.state}`}>{w.state[item.state as keyof typeof w.state] ?? item.state}</span>
        {item.business && <span className="ib-badge">{w.badge.business}</span>}
        {item.paid && <span className="ib-badge">{w.badge.paid}</span>}
        {!mine && (
          <Button onClick={doTake} loading={take.isPending}>
            {take.isPending ? w.taking : w.take}
          </Button>
        )}
        {canCall && (
          <Button onClick={doCall} loading={callNew.isPending}>
            📞 {w.call}
          </Button>
        )}
      </div>
      {showOthers.length > 0 && <p className="ib-note">{fill(w.looking, { names: showOthers.join(', ') })}</p>}
      <Timeline events={events} hasMore={hasMore} onOlder={() => void loadOlder()} />
      {item.conversationId && <OutcomeChips conversationId={item.conversationId} suggested={null} noReply48h={false} />}
      <ReplyBox
        conversationId={item.conversationId}
        windowOpen={item.windowOpen}
        mine={mine}
        text={text}
        setText={setText}
        sending={reply.isPending}
        onSend={() => item.conversationId && reply.mutate(item.conversationId)}
        record={item.subjectType && item.subjectId ? { kind: item.subjectType as 'job_seeker' | 'business' | 'referral', id: item.subjectId } : null}
        openChatTo={item.conversationId ? `${to('CA18-WhatsApp')}?c=${encodeURIComponent(item.conversationId)}` : null}
      />
    </div>
  );
}

function ReplyBox(p: {
  conversationId: string | null;
  windowOpen: boolean;
  mine: boolean;
  text: string;
  setText: (v: string) => void;
  sending: boolean;
  onSend: () => void;
  record: { kind: 'job_seeker' | 'business' | 'referral'; id: string } | null;
  openChatTo: string | null;
}) {
  if (!p.conversationId) {
    // No chat yet: the existing "Start WhatsApp" for a person in our records.
    return p.record ? (
      <div className="ib-reply">
        <StartWhatsAppButton kind={p.record.kind} id={p.record.id} />
      </div>
    ) : (
      <p className="ib-note">{w.reply.none}</p>
    );
  }
  if (!p.mine) return <p className="ib-note">{w.reply.notYours}</p>;
  if (!p.windowOpen) {
    return (
      <p className="ib-note">
        {w.reply.closed} {p.openChatTo && <Link to={p.openChatTo}>{w.reply.openChat}</Link>}
      </p>
    );
  }
  return (
    <div className="ib-reply">
      <textarea aria-label={w.reply.label} placeholder={w.reply.placeholder} value={p.text} onChange={(e) => p.setText(e.target.value)} />
      <Button onClick={p.onSend} disabled={!p.text.trim()} loading={p.sending}>
        {p.sending ? w.reply.sending : w.reply.send}
      </Button>
    </div>
  );
}
