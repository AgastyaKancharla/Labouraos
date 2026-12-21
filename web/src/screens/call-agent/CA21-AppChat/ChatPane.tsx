import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { SelectField } from '../../../components/fields/TextField';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { useWhatsAppOverview } from '../CA18-WhatsApp/api';
import { Avatar } from '../CA18-WhatsApp/Parts';
import { dayLabel } from '../CA18-WhatsApp/helpers';
import { REPLY_MAX, useAppChat, useAppChatAction, type AppChatDetail, type AppChatMessage } from './api';
import { buttonLabel, isSeniorRole, languageChip, languageName, tappedLabel, topicKey } from './helpers';

const NEAR_BOTTOM_PX = 80;
const COMPOSER_MAX_PX = 120;

/** Where a senior opens the customer's record (the same screens the WhatsApp inbox links to). */
const SENIOR_PROFILE: Record<'job_seeker' | 'business' | 'referral', string> = {
  job_seeker: 'C-JobSeeker',
  business: 'C-Business',
  referral: 'C-Partner',
};

export interface Viewer {
  role: string | undefined;
  staffId: string | undefined;
}

export function AppChatPane({ id, onBack, viewer }: { id: string; onBack: () => void; viewer: Viewer }) {
  const t = useT();
  const chat = useAppChat(id);
  if (chat.error && !chat.data) return <div className="card wa-chat"><ErrorState error={chat.error} onRetry={() => void chat.refetch()} /></div>;
  if (!chat.data) return <div className="card wa-chat"><SkeletonCard height={320} /></div>;
  return <ChatView key={chat.data.id} chat={chat.data} onBack={onBack} backLabel={t('ac.backToList')} viewer={viewer} />;
}

/** The language, topic and status tags shared by the list rows and the chat header. */
export function ChatTags({ chat }: { chat: Pick<AppChatDetail, 'language' | 'handoffTopic' | 'status' | 'profileKind'> }) {
  const t = useT();
  const topic = topicKey(chat.handoffTopic);
  return (
    <>
      <span className="tag tn ac-lang" title={t('ac.lang.title', { name: languageName(chat.language) })} aria-label={t('ac.lang.title', { name: languageName(chat.language) })}>
        {languageChip(chat.language)}
      </span>
      {topic && <span className={`tag ${topic === 'fraud' || topic === 'refund' ? 'tr' : 'tc'}`}>{t(`ac.topic.${topic}` as MessageKey)}</span>}
      {chat.profileKind && <span className="tag tg">{t(`ac.kind.${chat.profileKind}` as MessageKey)}</span>}
    </>
  );
}

function MessageItem({ m, messages, index }: { m: AppChatMessage; messages: readonly AppChatMessage[]; index: number }) {
  const t = useT();
  const time = formatTimeIST(m.createdAt);
  if (m.sender === 'system') {
    return (
      <li className="wa-day ac-sys" data-message-id={m.id}>
        <span>
          {m.englishText ?? m.body ?? m.textKey ?? ''} <span className="ac-sys-time">· {time}</span>
        </span>
      </li>
    );
  }
  const tapped = m.sender === 'customer' ? tappedLabel(messages, index) : null;
  const text = m.sender === 'bot' ? m.englishText ?? m.body ?? m.textKey : m.body;
  const sender =
    m.sender === 'customer' ? t('ac.sender.customer') : m.sender === 'bot' ? t('ac.sender.bot') : m.staffName ? t('ac.sender.agentNamed', { name: m.staffName }) : t('ac.sender.agent');
  const side = m.sender === 'customer' ? 'in' : 'out';
  return (
    <li data-message-id={m.id} className={`wa-msg ${side} ac-msg ac-${m.sender}${m.sender === 'bot' ? ' bot' : ''}`}>
      <span className="wa-bubble">
        <span className="wa-sender">{sender}</span>
        {tapped && <span className="ac-tapped">{t('ac.tapped', { label: tapped })}</span>}
        {text}
        {m.sender === 'bot' && m.buttons.length > 0 && (
          <ul className="ac-offered" aria-label={t('ac.offered')}>
            {m.buttons.map((b) => (
              <li key={b.id} className="ac-offered-btn">{buttonLabel(b)}</li>
            ))}
          </ul>
        )}
        <span className="wa-meta"><span>{time}</span></span>
      </span>
    </li>
  );
}

function ChatView({ chat: c, onBack, backLabel, viewer }: { chat: AppChatDetail; onBack: () => void; backLabel: string; viewer: Viewer }) {
  const t = useT();
  const toast = useToast();
  const portal = usePortal();
  const to = useScreenPath();
  const now = useNow(60_000);
  const [text, setText] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const reply = useAppChatAction<{ text: string }>(c.id, 'reply');
  const take = useAppChatAction(c.id, 'take');
  const close = useAppChatAction(c.id, 'close');
  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server'));

  const senior = isSeniorRole(viewer.role);
  const callAgent = viewer.role === 'call_agent';
  const open = c.status !== 'closed';
  const mine = Boolean(c.assignedTo?.id && viewer.staffId && c.assignedTo.id === viewer.staffId);
  // The server decides; these only choose what to show. Its own hints win where it sends them.
  const canTake = callAgent && (c.canTake ?? (open && c.status === 'waiting' && !c.assignedTo));
  const canReply = open && (c.canReply ?? (senior || mine));
  const canClose = open && (c.canClose ?? (senior || mine));
  const canAssign = senior && open && (c.canAssign ?? true);
  const name = c.displayName ?? t('ac.noName');
  const agentName = c.assignedTo ? c.assignedTo.name || c.assignedTo.code || t('ac.someAgent') : null;

  const profileLink = (() => {
    if (senior) {
      if (!c.profileKind || !c.profileId) return null;
      const screen = SENIOR_PROFILE[c.profileKind];
      return portal.screens.some((s) => s.id === screen) ? to(screen, { id: c.profileId }) : null;
    }
    if (!c.profileCode || !portal.screens.some((s) => s.id === 'CA04-Profile')) return null;
    return to('CA04-Profile', { id: c.profileCode });
  })();

  const listRef = useRef<HTMLOListElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const lastSeen = useRef<string | null>(null);
  const newest = c.messages.length ? c.messages[c.messages.length - 1]!.id : null;

  // Opens at the newest message and follows new ones while the agent is at the bottom.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || newest === lastSeen.current) return;
    const first = lastSeen.current === null;
    lastSeen.current = newest;
    if (first || atBottom.current) el.scrollTop = el.scrollHeight;
  }, [newest]);

  // The reply box grows with the text, up to about 5 lines.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, COMPOSER_MAX_PX)}px`;
  }, [text]);

  const trimmed = text.trim();
  const tooLong = trimmed.length > REPLY_MAX;
  const submit = () => {
    if (!trimmed || tooLong || reply.isPending) return;
    reply.mutate(
      { text: trimmed },
      {
        onSuccess: () => {
          setText('');
          atBottom.current = true;
          boxRef.current?.focus();
        },
        onError: fail,
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const labels = { today: t('ac.today'), yesterday: t('ac.yesterday') };

  return (
    <div className="card wa-chat ac-chat">
      <div className="wa-chat-head">
        <button type="button" className="wa-back" onClick={onBack}>← {backLabel}</button>
        <Avatar name={name} />
        <div className="wa-chat-id">
          <div className="nm">
            {name}
            {c.profileCode && (profileLink ? <> · <Link to={profileLink}>{t('ac.openProfile', { code: c.profileCode })}</Link></> : <span className="sub"> · {c.profileCode}</span>)}
          </div>
          <div className="sub wa-row-tags">
            <ChatTags chat={c} />
            <span className="tag tn">{t(`ac.status.${c.status}` as MessageKey)}</span>
            <span>{agentName ? t('ac.with', { name: agentName }) : t('ac.unassigned')}</span>
          </div>
        </div>
        {canTake && (
          <Button variant="primary" className="lb-ca-small" loading={take.isPending} onClick={() => take.mutate(undefined, { onSuccess: () => toast.success(t('ac.taken')), onError: fail })}>
            {t('ac.take')}
          </Button>
        )}
        {canClose && (
          <Button className="lb-ca-small" onClick={() => setConfirmClose(true)}>
            {t('ac.close')}
          </Button>
        )}
      </div>

      {canAssign && <AssignForm conversationId={c.id} current={c.assignedTo?.id ?? null} />}

      <div className="wa-scroll-wrap">
        <ol
          className="wa-messages"
          aria-label={name}
          ref={listRef}
          onScroll={() => {
            const el = listRef.current;
            if (el) atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
          }}
        >
          {c.messages.map((m, i) => {
            const newDay = i === 0 || istDateKey(m.createdAt) !== istDateKey(c.messages[i - 1]!.createdAt);
            return (
              <Fragment key={m.id}>
                {newDay && <li className="wa-day"><span>{dayLabel(m.createdAt, now, labels)}</span></li>}
                <MessageItem m={m} messages={c.messages} index={i} />
              </Fragment>
            );
          })}
        </ol>
      </div>

      {!open && <p className="wa-closed">{t('ac.closedNote')}</p>}
      {open && c.status === 'bot' && <div className="wa-bar">{t('ac.botNote')}</div>}

      {canReply ? (
        <div className="wa-composer-wrap">
          <form className="wa-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <textarea
              ref={boxRef}
              rows={1}
              aria-label={t('ac.replyLabel')}
              placeholder={t('ac.replyPlaceholder')}
              maxLength={REPLY_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              aria-describedby="ac-reply-count"
            />
            <Button type="submit" variant="primary" loading={reply.isPending} disabled={!trimmed || tooLong}>{t('ac.send')}</Button>
          </form>
          <div id="ac-reply-count" className={`wa-bar ac-count${tooLong ? ' warn' : ''}`}>
            {tooLong ? t('ac.tooLong', { max: REPLY_MAX }) : t('ac.count', { n: text.length, max: REPLY_MAX })}
          </div>
        </div>
      ) : (
        open && (
          <div className="wa-composer-wrap">
            <div className="wa-bar" role="status">{canTake ? t('ac.takeFirst') : t('ac.notYours')}</div>
          </div>
        )
      )}

      <Modal
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        title={t('ac.closeTitle')}
        footer={
          <>
            <Button onClick={() => setConfirmClose(false)}>{t('ac.cancel')}</Button>
            <Button
              variant="danger"
              loading={close.isPending}
              onClick={() =>
                close.mutate(undefined, {
                  onSuccess: () => {
                    setConfirmClose(false);
                    toast.success(t('ac.closed'));
                  },
                  onError: fail,
                })
              }
            >
              {t('ac.closeConfirm')}
            </Button>
          </>
        }
      >
        <p>{t('ac.closeBody')}</p>
      </Modal>
    </div>
  );
}

/** Team Lead, Manager, CEO: give the chat to one of their call agents (the list the WhatsApp inbox uses; the server checks the tree). */
function AssignForm({ conversationId, current }: { conversationId: string; current: string | null }) {
  const t = useT();
  const toast = useToast();
  const overview = useWhatsAppOverview(true);
  const assign = useAppChatAction<{ staffId: string }>(conversationId, 'assign');
  const [staffId, setStaffId] = useState('');
  const agents = [...(overview.data?.agents ?? [])]
    .filter((a) => a.id !== current)
    .sort((a, b) => Number(b.onShift) - Number(a.onShift) || a.name.localeCompare(b.name));
  if (overview.data && agents.length === 0) return <p className="sub ac-assign">{t('ac.noAgents')}</p>;
  return (
    <form
      className="wa-inline ac-assign"
      onSubmit={(e) => {
        e.preventDefault();
        if (!staffId) return;
        const agent = agents.find((a) => a.id === staffId);
        assign.mutate(
          { staffId },
          {
            onSuccess: () => {
              toast.success(t('ac.assigned', { name: agent?.name ?? '' }));
              setStaffId('');
            },
            onError: (err) => toast.error(isApiError(err) ? err.message : t('error.server')),
          },
        );
      }}
    >
      <SelectField
        label={t('ac.assignLabel')}
        value={staffId}
        onChange={(v) => setStaffId(v)}
        options={agents.map((a) => ({ value: a.id, label: t('ac.agentOption', { name: a.name, code: a.code, state: t(a.onShift ? 'ac.onShift' : 'ac.offShift') }) }))}
      />
      <Button type="submit" className="lb-ca-small" disabled={!staffId} loading={assign.isPending}>{t('ac.assign')}</Button>
    </form>
  );
}
