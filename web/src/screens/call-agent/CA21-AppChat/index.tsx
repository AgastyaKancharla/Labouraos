import { useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { useNow } from '../../../lib/useNow';
import { Avatar } from '../CA18-WhatsApp/Parts';
import { listTime, waitedText } from '../CA18-WhatsApp/helpers';
import { APP_CHAT_TABS, useAppChatList, type AppChatRow, type AppChatTab } from './api';
import { AppChatPane, ChatTags } from './ChatPane';
import { isSeniorRole } from './helpers';
import '../_lib/console.css';
import '../CA18-WhatsApp/whatsapp.css';
import './appchat.css';

/** After this long a waiting chat's time turns red (as in the WhatsApp inbox). */
const LONG_WAIT_MINUTES = 15;

/**
 * App chats (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md). The chats customers start in the Laboura app
 * (Contact us → Chat with us): a bot answers first with buttons, and "Talk to a person" (or a refund, fraud or a
 * locked detail) hands the chat to the office. Built like the WhatsApp inbox the agents know: the list on the left
 * (Waiting / Mine / All), the whole chat on the right with the bot's messages in English, a reply box, Take, Close,
 * and for Team Leads, Managers and the CEO "Give this chat to". The server scopes every list (own and unassigned
 * waiting chats for a call agent, the team, the tree, everyone). The customer's phone number is never shown here.
 */
export default function AppChatScreen() {
  const t = useT();
  const { session } = useAuth();
  const role = session?.staff.role;
  const senior = isSeniorRole(role);
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('s');
  const tab: AppChatTab = rawTab && (APP_CHAT_TABS as readonly string[]).includes(rawTab) ? (rawTab as AppChatTab) : 'waiting';
  const selected = params.get('c');
  const select = (next: { s?: AppChatTab; c?: string | null }) => {
    const p = new URLSearchParams(params);
    if (next.s) {
      if (next.s === 'waiting') p.delete('s');
      else p.set('s', next.s);
    }
    if (next.c === null) p.delete('c');
    else if (next.c) p.set('c', next.c);
    setParams(p, { replace: true });
  };

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="chat" iconTone="good" title={t('ac.title')} subtitle={t(senior ? 'ac.subSenior' : 'ac.sub')} />
      <div className={`wa-app ac-app${selected ? ' has-thread' : ''}`}>
        <div className="card wa-list">
          <div className="wa-list-head">
            <div className="wa-chips" role="tablist" aria-label={t('ac.title')}>
              {APP_CHAT_TABS.map((key) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} className={`wa-chip${tab === key ? ' on' : ''}`} onClick={() => select({ s: key, c: null })}>
                  {t(`ac.tab.${key}` as MessageKey)}
                </button>
              ))}
            </div>
          </div>
          <ChatRows tab={tab} selected={selected} onSelect={(c) => select({ c })} />
        </div>
        <div className="wa-right">
          {selected ? (
            <AppChatPane id={selected} onBack={() => select({ c: null })} viewer={{ role, staffId: session?.staff.id }} />
          ) : (
            <div className="card wa-pick">
              <span className="wa-pick-icon" aria-hidden="true">💬</span>
              <p className="sub">{t('ac.pick')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ChatRows({ tab, selected, onSelect }: { tab: AppChatTab; selected: string | null; onSelect: (id: string) => void }) {
  const t = useT();
  const list = useAppChatList(tab);
  const now = useNow(60_000);
  const rows = list.data ?? [];
  return (
    <div className="wa-rows-scroll" role="tabpanel" aria-label={t(`ac.tab.${tab}` as MessageKey)}>
      {list.error && !list.data && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {!list.data && !list.error && <SkeletonCard height={240} />}
      {list.data && rows.length === 0 && <EmptyState emoji="💬" title={t(`ac.empty.${tab}` as MessageKey)} />}
      <ul className="wa-rows">
        {rows.map((r) => (
          <li key={r.id}>
            <ChatRow row={r} selected={selected === r.id} onSelect={() => onSelect(r.id)} now={now} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChatRow({ row: r, selected, onSelect, now }: { row: AppChatRow; selected: boolean; onSelect: () => void; now: Date }) {
  const t = useT();
  const name = r.displayName ?? t('ac.noName');
  const at = r.lastMessageAt;
  const waitingFrom = r.status === 'waiting' ? r.waitingSince ?? r.handoffAt : r.waitingSince;
  const waited = waitedText(waitingFrom, now);
  const minutes = waitingFrom ? (now.getTime() - new Date(waitingFrom).getTime()) / 60_000 : 0;
  const agent = r.assignedTo ? r.assignedTo.name || r.assignedTo.code || t('ac.someAgent') : null;
  return (
    <button type="button" className={`wa-row ac-row${selected ? ' on' : ''}`} onClick={onSelect} aria-current={selected || undefined}>
      <Avatar name={name} />
      <span className="wa-row-main">
        <span className="wa-row-top">
          <span className="nm">
            {r.profileCode && <span className="ac-code">{r.profileCode}</span>} {name}
          </span>
          {at && <span className={`wa-time${r.unreadCount > 0 ? ' unread' : ''}`}>{listTime(at, now, t('ac.yesterday'))}</span>}
        </span>
        <span className="wa-row-mid">
          <span className="wa-preview">{r.lastMessage}</span>
          {r.unreadCount > 0 && (
            <span className="wa-badge" role="img" aria-label={t('ac.unreadCount', { n: r.unreadCount })}>{r.unreadCount > 99 ? '99+' : r.unreadCount}</span>
          )}
        </span>
        <span className="wa-row-tags">
          <ChatTags chat={r} />
          {waited ? (
            <span className={`tag ${minutes >= LONG_WAIT_MINUTES ? 'tr' : 'ta'}`}>{t('ac.waitingFor', { time: waited })}</span>
          ) : (
            <span className="tag tn">{t(`ac.status.${r.status}` as MessageKey)}</span>
          )}
          <span className="sub">{agent ? t('ac.with', { name: agent }) : t('ac.unassigned')}</span>
        </span>
      </span>
    </button>
  );
}
