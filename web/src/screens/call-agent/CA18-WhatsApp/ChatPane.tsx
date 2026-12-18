import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { SelectField } from '../../../components/fields/TextField';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useClock, useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionsDrawer } from './ActionsDrawer';
import { fetchOlderMessages, sendTyping, useConversationAction, useMarkRead, useRetryMessage, useThread, type BotDetails, type Thread, type ThreadMessage } from './api';
import { MediaPreview } from './MediaPreview';
import { AttachPreview } from './AttachPreview';
import { VoiceRecorder, canRecordVoice } from './VoiceRecorder';
import { ACCEPT } from './mediaSend';
import { Avatar, Ticks } from './Parts';
import { dayLabel, googleMapsUrl, last4, windowEndText } from './helpers';

const MAX_LENGTH = 1000;
const TYPING_EVERY_MS = 20_000;
const NEAR_BOTTOM_PX = 80;
const COMPOSER_MAX_PX = 120; // about 5 lines

/** The profile page of the linked person: the call agent's CA04, or the senior portals' own profile screens. */
const SENIOR_PROFILE: Record<'job_seeker' | 'business' | 'referral', string> = {
  job_seeker: 'C-JobSeeker',
  business: 'C-Business',
  referral: 'C-Partner',
};

export function ThreadPanel({ id, onBack, senior }: { id: string; onBack: () => void; senior: boolean }) {
  const t = useT();
  const thread = useThread(id);
  if (thread.error && !thread.data) return <div className="card wa-chat"><ErrorState error={thread.error} onRetry={() => void thread.refetch()} /></div>;
  if (!thread.data) return <div className="card wa-chat"><SkeletonCard height={320} /></div>;
  return <ThreadView key={thread.data.id} thread={thread.data} onBack={onBack} backLabel={t('wa.backToList')} senior={senior} />;
}

/** "Details from the bot": what a new person answered the WhatsApp details bot, so the agent knows who they are before calling. */
function BotDetailsCard({ details: d }: { details: BotDetails }) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const rows: Array<[string, string | null]> = [
    [t('wa.botCard.lookingFor'), d.lookingFor ? t(`wa.botCard.${d.lookingFor}` as MessageKey) : null],
    [t('wa.botCard.name'), d.name],
    [t(d.lookingFor === 'staff' ? 'wa.botCard.business' : 'wa.botCard.work'), d.workOrBusiness],
    [t('wa.botCard.staffNeeded'), d.staffNeeded],
    [t('wa.botCard.area'), d.area],
  ];
  return (
    <section className="wa-botcard" aria-label={t('wa.botCard.title')}>
      <div className="wa-botcard-head">
        <div className="lbl">{t('wa.botCard.title')}</div>
        <button type="button" className="wa-link-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {t(open ? 'wa.botCard.hide' : 'wa.botCard.show')}
        </button>
      </div>
      {open && (
        <>
          <dl>
            {rows.filter(([, value]) => value).map(([label, value]) => (
              <div key={label} style={{ display: 'contents' }}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {!d.finished && <p className="sub">{t('wa.botCard.asking')}</p>}
        </>
      )}
    </section>
  );
}

function MessageBubble({ m, canRetry, retrying, onRetry }: { m: ThreadMessage; canRetry: boolean; retrying: boolean; onRetry: () => void }) {
  const t = useT();
  const sender = m.kind === 'auto' ? t('wa.auto') : m.kind === 'bot' ? t('wa.bot') : m.direction === 'out' && m.by ? t('wa.by', { name: m.by }) : '';
  const hideText = Boolean(m.location) && /^(📍 Location|\[location\])$/.test(m.text.trim());
  const failed = m.direction === 'out' && m.status === 'failed';
  return (
    <li className={`wa-msg ${m.direction}${m.kind === 'auto' ? ' auto' : ''}${m.kind === 'bot' ? ' bot' : ''}${failed ? ' failed' : ''}`}>
      <span className="wa-bubble">
        {sender && <span className="wa-sender">{sender}</span>}
        {m.forwarded && <span className="wa-forwarded">↪ {t('wa.forwarded')}</span>}
        {m.replyTo && <blockquote className="wa-quote">{m.replyTo.text}</blockquote>}
        {m.location && (
          <a className="wa-location" href={googleMapsUrl(m.location.latitude, m.location.longitude)} target="_blank" rel="noopener noreferrer">
            📍 {m.location.name ?? t('wa.location')}
            {m.location.address ? <span className="sub"> · {m.location.address}</span> : null}
            <span className="sub"> · {t('wa.openInMaps')}</span>
          </a>
        )}
        {!hideText && m.text}
        {m.media ? <MediaPreview message={m} /> : null}
        <span className="wa-meta">
          <span>{formatTimeIST(m.at)}</span>
          {m.direction === 'out' && <Ticks status={m.status} />}
        </span>
        {failed && (
          <span className="wa-failed-row">
            <strong className="wa-failed">{t('wa.failed')}</strong>
            {m.errorText ? <span className="wa-failed"> · {m.errorText}</span> : null}
            {canRetry && (
              <button type="button" className="wa-link-btn" disabled={retrying} onClick={onRetry}>
                {t('wa.retry')}
              </button>
            )}
          </span>
        )}
      </span>
      {m.reaction && <span className="wa-reaction" aria-label={t('wa.reactedWith', { emoji: m.reaction })}>{m.reaction}</span>}
    </li>
  );
}

function ThreadView({ thread: c, onBack, backLabel, senior }: { thread: Thread; onBack: () => void; backLabel: string; senior: boolean }) {
  const t = useT();
  const toast = useToast();
  const to = useScreenPath();
  const clock = useClock();
  const now = useNow(60_000);
  const [text, setText] = useState('');
  const [template, setTemplate] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [older, setOlder] = useState<ThreadMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [newCount, setNewCount] = useState(0);
  // 18 Dec 2026: a photo or file picked to send (shown before it goes), and the voice note bar.
  const [picked, setPicked] = useState<File | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const micOk = useMemo(() => canRecordVoice(), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const reply = useConversationAction<{ text: string }>(c.id, 'reply');
  const sendTemplate = useConversationAction<{ template: string }>(c.id, 'template');
  const take = useConversationAction<Record<string, never>>(c.id, 'take');
  const retry = useRetryMessage();
  const markRead = useMarkRead(c.id);
  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server'));
  const name = c.displayName ?? c.person?.name ?? c.profileName ?? t('wa.newContact', { last4: last4(c.phone) });

  const listRef = useRef<HTMLOListElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const prevNewest = useRef<string | null>(null);
  const anchor = useRef<number | null>(null);
  const loadingRef = useRef(false);
  const lastTyping = useRef<number | null>(null);

  // The newest page the server gave plus any older pages loaded by scrolling up.
  const messages = useMemo(() => {
    const seen = new Set(c.messages.map((m) => m.id));
    return [...older.filter((m) => !seen.has(m.id)), ...c.messages];
  }, [older, c.messages]);
  const hasOlder = olderHasMore ?? Boolean(c.hasMore);
  const assigned = c.canAct && !senior;
  const lastIncomingId = useMemo(() => [...messages].reverse().find((m) => m.direction === 'in')?.id ?? null, [messages]);

  const scrollToBottom = () => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setNewCount(0);
  };

  // Opens at the newest message; follows new ones while the agent is at the bottom, else counts them.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (anchor.current !== null) {
      // An older page was added on top: keep what the agent was reading where it was.
      el.scrollTop += el.scrollHeight - anchor.current;
      anchor.current = null;
      return;
    }
    const newest = messages.length ? messages[messages.length - 1]!.id : null;
    if (newest === prevNewest.current) return;
    const first = prevNewest.current === null;
    const prevIndex = prevNewest.current ? messages.findIndex((m) => m.id === prevNewest.current) : -1;
    prevNewest.current = newest;
    if (first || atBottom.current) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    const added = messages.slice(prevIndex + 1).filter((m) => m.direction === 'in').length;
    if (added > 0) setNewCount((n) => n + added);
  }, [messages]);

  const loadOlder = async () => {
    const oldest = messages[0];
    if (!oldest || loadingRef.current || !hasOlder) return;
    loadingRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await fetchOlderMessages(c.id, oldest.id);
      anchor.current = listRef.current?.scrollHeight ?? null;
      setOlder((prev) => [...page.messages, ...prev]);
      setOlderHasMore(Boolean(page.hasMore));
    } catch (e) {
      fail(e);
      setOlderHasMore(false);
    } finally {
      loadingRef.current = false;
      setLoadingOlder(false);
    }
  };

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (atBottom.current && newCount > 0) setNewCount(0);
    if (el.scrollTop < 60 && hasOlder) void loadOlder();
  };

  // A short thread that doesn't fill the window can't be scrolled: load the earlier page by itself.
  useEffect(() => {
    const el = listRef.current;
    if (el && el.clientHeight > 0 && el.scrollHeight <= el.clientHeight && hasOlder && !loadingRef.current) void loadOlder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, hasOlder]);

  // Reading: only the assigned agent, only while the chat is open and visible, on open and for each new message.
  useEffect(() => {
    if (!assigned || !lastIncomingId) return;
    const run = () => {
      if (document.visibilityState === 'visible') markRead();
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [assigned, lastIncomingId, markRead]);

  // The composer grows with the text, up to 5 lines.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, COMPOSER_MAX_PX)}px`;
  }, [text]);

  const onType = (value: string) => {
    setText(value);
    if (!assigned || !c.windowOpen || !value.trim()) return;
    const at = clock().getTime();
    if (lastTyping.current === null || at - lastTyping.current >= TYPING_EVERY_MS) {
      lastTyping.current = at;
      sendTyping(c.id);
    }
  };

  const submit = () => {
    const body = text.trim();
    if (!body || reply.isPending) return;
    reply.mutate(
      { text: body },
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

  const hoursLeft = c.windowEndsAt ? (new Date(c.windowEndsAt).getTime() - now.getTime()) / 3_600_000 : null;
  const labels = { today: t('wa.today'), yesterday: t('wa.yesterday') };
  const hasActions = c.canAct || (senior && c.status === 'open');

  return (
    <div className="card wa-chat">
      <div className="wa-chat-head">
        <button type="button" className="wa-back" onClick={onBack}>← {backLabel}</button>
        <Avatar name={name} initials={c.initials} />
        <div className="wa-chat-id">
          <div className="nm">{name}</div>
          <div className="sub">
            {c.person ? (
              <Link to={senior ? to(SENIOR_PROFILE[c.person.type], { id: c.person.id }) : to('CA04-Profile', { id: c.person.code })}>{t('wa.openProfile', { code: c.person.code })}</Link>
            ) : (
              <span className="tag tc">{t('wa.new')}</span>
            )}
            {' · '}
            {c.phone}
            {' · '}
            {c.assignedTo ? t('wa.with', { name: c.assignedTo.name }) : t('wa.unassigned')}
            {c.ad && <span className="tag tn wa-ad">{c.ad.headline ?? t('wa.fromAd')}</span>}
          </div>
        </div>
        {c.canTake && (
          <Button variant="primary" className="lb-ca-small" loading={take.isPending} onClick={() => take.mutate({}, { onSuccess: () => toast.success(t('wa.taken')), onError: fail })}>
            {t('wa.take')}
          </Button>
        )}
        {hasActions && (
          <button type="button" className={`wa-actions-btn${drawer ? ' on' : ''}`} aria-label={t('wa.actions')} aria-expanded={drawer} onClick={() => setDrawer((v) => !v)}>
            <span aria-hidden="true">ⓘ</span> <span className="wa-actions-text">{t('wa.actions')}</span>
          </button>
        )}
      </div>

      {c.botDetails && <BotDetailsCard details={c.botDetails} />}

      <div className="wa-scroll-wrap">
        <ol className="wa-messages" aria-label={name} ref={listRef} onScroll={onScroll}>
          {loadingOlder && <li className="wa-day" aria-live="polite"><span>{t('wa.loadingOlder')}</span></li>}
          {messages.map((m, i) => {
            const newDay = i === 0 || istDateKey(m.at) !== istDateKey(messages[i - 1]!.at);
            return (
              <Fragment key={m.id}>
                {newDay && <li className="wa-day"><span>{dayLabel(m.at, now, labels)}</span></li>}
                <MessageBubble m={m} canRetry={c.canAct} retrying={retry.isPending} onRetry={() => retry.mutate(m.id, { onSuccess: () => toast.success(t('wa.retried')), onError: fail })} />
              </Fragment>
            );
          })}
        </ol>
        {newCount > 0 && (
          <button type="button" className="wa-new-btn" onClick={scrollToBottom}>
            {t('wa.newMessages', { n: newCount })}
          </button>
        )}
      </div>

      {c.status === 'closed' && (
        <p className="wa-closed">{t('wa.closedAs', { outcome: c.outcome ? t(`wa.outcome.${c.outcome}` as MessageKey) : '' })}{c.outcomeNote ? ` · ${c.outcomeNote}` : ''}</p>
      )}

      {c.canAct && (
        c.windowOpen ? (
          <div className="wa-composer-wrap">
            {c.windowEndsAt && (
              <div className={`wa-bar${hoursLeft !== null && hoursLeft <= 2 ? ' warn' : ''}`}>
                {t('wa.freeUntil', { when: windowEndText(c.windowEndsAt, now, { today: t('wa.when.today'), tomorrow: t('wa.when.tomorrow') }) })}
              </div>
            )}
            {picked && <AttachPreview conversationId={c.id} file={picked} onClose={() => { setPicked(null); boxRef.current?.focus(); }} />}
            {voiceOpen ? (
              <VoiceRecorder conversationId={c.id} onClose={() => { setVoiceOpen(false); boxRef.current?.focus(); }} />
            ) : (
            <form className="wa-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <button type="button" className="wa-icon-btn" aria-label={t('wa.media.attach')} title={t('wa.media.attach')} disabled={Boolean(picked)} onClick={() => fileRef.current?.click()}>
                <span aria-hidden="true">📎</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                hidden
                accept={ACCEPT}
                data-testid="wa-file-input"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (chosen) setPicked(chosen);
                }}
              />
              <textarea
                ref={boxRef}
                rows={1}
                aria-label={t('wa.replyLabel')}
                placeholder={t('wa.replyPlaceholder')}
                maxLength={MAX_LENGTH}
                value={text}
                onChange={(e) => onType(e.target.value)}
                onKeyDown={onKeyDown}
              />
              <button
                type="button"
                className="wa-icon-btn"
                aria-label={micOk ? t('wa.media.mic') : t('wa.media.micUnsupported')}
                title={micOk ? t('wa.media.mic') : t('wa.media.micUnsupported')}
                disabled={!micOk || Boolean(picked)}
                onClick={() => setVoiceOpen(true)}
              >
                <span aria-hidden="true">🎤</span>
              </button>
              <Button type="submit" variant="primary" loading={reply.isPending} disabled={!text.trim()}>{t('wa.send')}</Button>
            </form>
            )}
          </div>
        ) : (
          <div className="wa-composer-wrap">
            <div className="wa-bar closed" role="status">{t('wa.windowClosed')}</div>
            <div className="wa-templates">
              <SelectField label={t('wa.templateLabel')} value={template} onChange={(v) => setTemplate(v)} options={c.templates.map((x) => ({ value: x.name, label: x.label }))} />
              {template && <p className="sub">{c.templates.find((x) => x.name === template)?.text}</p>}
              <Button variant="primary" disabled={!template} loading={sendTemplate.isPending} onClick={() => sendTemplate.mutate({ template }, { onSuccess: () => { setTemplate(''); toast.success(t('wa.sent')); }, onError: fail })}>
                {t('wa.sendTemplate')}
              </Button>
            </div>
          </div>
        )
      )}

      {drawer && hasActions && <ActionsDrawer thread={c} senior={senior} onClose={() => setDrawer(false)} />}
    </div>
  );
}
