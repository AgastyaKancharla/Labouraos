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
import { ChatVacancies } from './ChatVacancies';
import { ActionsDrawer } from './ActionsDrawer';
import { fetchOlderMessages, sendTyping, useConversationAction, useMarkRead, useRetryMessage, useThread, type BotDetails, type Thread, type ThreadMessage } from './api';
import { useRegisterPanel } from './RegisterPanel';
import { MediaPreview } from './MediaPreview';
import { AttachPreview } from './AttachPreview';
import { VoiceRecorder, canRecordVoice } from './VoiceRecorder';
import { ACCEPT } from './mediaSend';
import { Avatar, Ticks } from './Parts';
import { ChatSearch } from './ChatSearch';
import { QuoteBar, ReplyButton, useLongPress } from './ReplyParts';
import { FLASH_MS, fetchAround } from './replySearch';
import { OutcomeChips } from './OutcomeChips';
import { SamePersonHeader } from './SamePersonHeader';
import { BLANK, detailsReplies } from './detailsReply';
import { LabelToggles, QuickReplyBar, composerAfterPick, slashMatches, useQuickReplies, type QuickReply } from './QuickReplies';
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
    // Details bot v2 (owner, 18 Dec 2026).
    [t('wa.botCard.age'), d.age ?? null],
    [t('wa.botCard.stayArea'), d.stayArea ?? null],
    [t('wa.botCard.workArea'), d.workArea ?? null],
    [t('wa.botCard.start'), d.startWhen ? t(`wa.botCard.start.${d.startWhen}` as MessageKey) : d.startText ?? null],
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
          {d.fromAd && <p className="sub">{t('wa.botCard.fromAd')}</p>}
          {d.ended && <p className="sub">{t(`wa.botCard.ended.${d.ended}` as MessageKey)}</p>}
          {!d.finished && <p className="sub">{t('wa.botCard.asking')}</p>}
        </>
      )}
    </section>
  );
}

function MessageBubble({ m, canRetry, retrying, onRetry, chatName, onReply, onOpenQuote, flash }: {
  m: ThreadMessage;
  canRetry: boolean;
  retrying: boolean;
  onRetry: () => void;
  /** 18 Dec 2026: the chat's name, for "who wrote it" on a quote. */
  chatName?: string;
  /** Reply to this message (quote); missing when a reply cannot quote it now. */
  onReply?: () => void;
  /** Opens the quoted message in the thread. */
  onOpenQuote?: (messageId: string) => void;
  /** Opened from search or a quote: highlighted for a moment. */
  flash?: boolean;
}) {
  const t = useT();
  const press = useLongPress(onReply);
  const quoted = m.replyTo;
  const quoteWho = quoted?.direction === 'out' ? t('wa.quote.you') : quoted?.direction === 'in' ? chatName ?? null : null;
  const openQuote = quoted?.id && onOpenQuote ? () => onOpenQuote(quoted.id!) : null;
  const sender = m.kind === 'auto' ? t('wa.auto') : m.kind === 'bot' ? t(m.templateName === 'sales_bot' ? 'wa.salesBot' : 'wa.bot') : m.direction === 'out' && m.by ? t('wa.by', { name: m.by }) : '';
  const hideText = Boolean(m.location) && /^(📍 Location|\[location\])$/.test(m.text.trim());
  const failed = m.direction === 'out' && m.status === 'failed';
  return (
    <li data-message-id={m.id} className={`wa-msg ${m.direction}${m.kind === 'auto' ? ' auto' : ''}${m.kind === 'bot' ? ' bot' : ''}${failed ? ' failed' : ''}${flash ? ' flash' : ''}`}>
      <span className="wa-bubble" {...press}>
        {sender && <span className="wa-sender">{sender}</span>}
        {m.forwarded && <span className="wa-forwarded">↪ {t('wa.forwarded')}</span>}
        {quoted && (
          <blockquote
            className={`wa-quote${openQuote ? ' open' : ''}`}
            {...(openQuote
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': `${t('wa.quote.open')}: ${quoted.text}`,
                  onClick: openQuote,
                  onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openQuote();
                    }
                  },
                }
              : {})}
          >
            {quoteWho && <span className="wa-quote-who">{quoteWho}</span>}
            {quoted.id ? quoted.text : t('wa.quote.older')}
          </blockquote>
        )}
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
      {onReply && <ReplyButton onReply={onReply} />}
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
  const registerPanel = useRegisterPanel();
  const [older, setOlder] = useState<ThreadMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [newCount, setNewCount] = useState(0);
  // 18 Dec 2026: the message a reply quotes, the chat's search box, a page opened further up (search or a quote), and the message to highlight.
  const [quote, setQuote] = useState<ThreadMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [jumped, setJumped] = useState<ThreadMessage[] | null>(null);
  const [flash, setFlash] = useState<{ id: string; n: number } | null>(null);
  // 18 Dec 2026: a photo or file picked to send (shown before it goes), and the voice note bar.
  const [picked, setPicked] = useState<File | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const micOk = useMemo(() => canRecordVoice(), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const reply = useConversationAction<{ text: string; replyToMessageId?: string }>(c.id, 'reply');
  const sendTemplate = useConversationAction<{ template: string }>(c.id, 'template');
  const take = useConversationAction<Record<string, never>>(c.id, 'take');
  const retry = useRetryMessage();
  const markRead = useMarkRead(c.id);
  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server'));
  // 18 Dec 2026: quick replies above the composer, only while free text can go (inside the 24-hour window).
  const quick = useQuickReplies(c.canAct && c.windowOpen);
  // 22 Dec 2026: first, the messages already filled in with what this person told the bot.
  const replies = useMemo(() => {
    const filled = c.canAct && c.windowOpen ? detailsReplies(c.botDetails) : [];
    return [...filled, ...(quick.data ?? [])];
  }, [c.canAct, c.windowOpen, c.botDetails, quick.data]);
  const name = c.displayName ?? c.person?.name ?? c.profileName ?? t('wa.newContact', { last4: last4(c.phone) });

  const listRef = useRef<HTMLOListElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const prevNewest = useRef<string | null>(null);
  const anchor = useRef<number | null>(null);
  const loadingRef = useRef(false);
  const lastTyping = useRef<number | null>(null);
  const jumpTo = useRef<string | null>(null);
  const flashCount = useRef(0);

  // The newest page the server gave (or a page opened further up) plus any older pages loaded by scrolling up.
  const messages = useMemo(() => {
    const shown = jumped ?? c.messages;
    const seen = new Set(shown.map((m) => m.id));
    return [...older.filter((m) => !seen.has(m.id)), ...shown];
  }, [older, c.messages, jumped]);
  const hasOlder = olderHasMore ?? Boolean(c.hasMore);
  const assigned = c.canAct && !senior;
  const lastIncomingId = useMemo(() => [...(jumped ? c.messages : messages)].reverse().find((m) => m.direction === 'in')?.id ?? null, [jumped, c.messages, messages]);
  const canReply = c.canAct && c.windowOpen;

  const scrollToBottom = () => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setNewCount(0);
  };

  const scrollToMessage = (messageId: string) => {
    const target = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-message-id]') ?? []).find((n) => n.dataset.messageId === messageId);
    target?.scrollIntoView?.({ block: 'center' });
  };

  // Opens at the newest message; follows new ones while the agent is at the bottom, else counts them.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (jumpTo.current) {
      // A page around a message was opened (search or a quote): show that message, not the bottom.
      scrollToMessage(jumpTo.current);
      jumpTo.current = null;
      atBottom.current = false;
      prevNewest.current = messages.length ? messages[messages.length - 1]!.id : null;
      return;
    }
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

  // The highlight of a message opened from search or a quote fades after 2 seconds.
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  /** Shows a message in the thread: in place when loaded, else the page around it from the server. */
  const openMessage = async (messageId: string, notFound: string) => {
    flashCount.current += 1;
    const n = flashCount.current;
    if (messages.some((m) => m.id === messageId)) {
      scrollToMessage(messageId);
      atBottom.current = false;
      setFlash({ id: messageId, n });
      return;
    }
    try {
      const page = await fetchAround(c.id, messageId);
      jumpTo.current = messageId;
      anchor.current = null;
      if (page.hasMoreAfter) {
        setJumped(page.messages);
        setOlder([]);
      } else {
        // The page reaches the newest message: it joins the live thread (new messages keep coming in).
        setJumped(null);
        setOlder(page.messages);
      }
      setOlderHasMore(Boolean(page.hasMore));
      setFlash({ id: messageId, n });
    } catch {
      toast.error(notFound);
    }
  };

  const goToLatest = () => {
    setJumped(null);
    setOlder([]);
    setOlderHasMore(null);
    prevNewest.current = null;
    atBottom.current = true;
  };

  const startReply = (m: ThreadMessage) => {
    setQuote(m);
    boxRef.current?.focus();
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

  // Reading: the assigned agent, or a senior (22 Dec 2026), only while the chat is open and visible, on open and for each new message.
  useEffect(() => {
    if (!(assigned || senior) || !lastIncomingId) return;
    const run = () => {
      if (document.visibilityState === 'visible') markRead();
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [assigned, senior, lastIncomingId, markRead]);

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

  const latestText = useRef(text);
  latestText.current = text;
  const sendNext = useRef(false);
  const submit = () => {
    const body = latestText.current.trim();
    if (!body) return;
    // Owner, 22 Dec 2026: Enter while the last reply was still going was lost without a word. It waits and goes right after.
    if (reply.isPending) {
      sendNext.current = true;
      return;
    }
    // "Confirm details" has blanks for what the bot did not ask; it never goes out half filled.
    if (body.includes(BLANK)) {
      toast.error(t('wa.fillBlanks'));
      return;
    }
    reply.mutate(
      quote ? { text: body, replyToMessageId: quote.id } : { text: body },
      {
        onSuccess: () => {
          // Words typed while it was going stay in the box; only what went is cleared.
          const rest = latestText.current.trim() === body ? '' : latestText.current;
          setText(rest);
          setQuote(null);
          // The reply is the newest message: show it.
          if (jumped) goToLatest();
          atBottom.current = true;
          boxRef.current?.focus();
        },
        onError: (e) => {
          sendNext.current = false;
          fail(e);
        },
      },
    );
  };
  useEffect(() => {
    if (reply.isPending || !sendNext.current) return;
    sendNext.current = false;
    submit();
    // Runs only when a reply has finished going.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reply.isPending]);

  const slash = slashMatches(replies, text);
  // A pick only fills the composer: the agent checks the words and presses Send.
  const pickQuick = (r: QuickReply) => {
    setText(composerAfterPick(text, r, MAX_LENGTH));
    boxRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && quote) {
      e.preventDefault();
      setQuote(null);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // "/video" + Enter takes the first quick reply that matches instead of sending "/video".
      if (slash?.length) pickQuick(slash[0]!);
      else submit();
    }
  };

  const hoursLeft = c.windowEndsAt ? (new Date(c.windowEndsAt).getTime() - now.getTime()) / 3_600_000 : null;
  const labels = { today: t('wa.today'), yesterday: t('wa.yesterday') };
  const hasActions = c.canAct || (senior && c.status === 'open');

  // Esc anywhere in the chat cancels a reply (the search box keeps Esc for itself).
  const onChatKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && quote && !e.defaultPrevented) {
      e.preventDefault();
      setQuote(null);
    }
  };

  return (
    <div className="card wa-chat" onKeyDown={onChatKeyDown}>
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
            {c.urgentAt && <span className="tag tr wa-urgent">{t('wa.wantsCall')}</span>}
            <LabelToggles conversationId={c.id} labels={c.labels} canLabel={c.canLabel} />
          </div>
          <ChatVacancies thread={c} />
          <SamePersonHeader thread={c} senior={senior} />
        </div>
        {c.canTake && (
          <Button variant="primary" className="lb-ca-small" loading={take.isPending} onClick={() => take.mutate({}, { onSuccess: () => toast.success(t('wa.taken')), onError: fail })}>
            {t('wa.take')}
          </Button>
        )}
        {/* 22 Dec 2026: the CEO, Manager and Team Lead register from the chat too; the form asks "Who will handle this?". */}
        {!c.person && (c.canAct || senior) && c.status === 'open' && (
          <>
            <button type="button" className={`wa-actions-btn wa-reg-btn${registerPanel.reg === 'job' ? ' on' : ''}`} aria-pressed={registerPanel.reg === 'job'} onClick={() => registerPanel.open('job')}>
              {t('wa.registerAsJob')}
            </button>
            <button type="button" className={`wa-actions-btn wa-reg-btn${registerPanel.reg === 'business' ? ' on' : ''}`} aria-pressed={registerPanel.reg === 'business'} onClick={() => registerPanel.open('business')}>
              {t('wa.registerAsBusiness')}
            </button>
          </>
        )}
        {/* Owner, 22 Dec 2026: a known person's chat has the next steps beside it — a business's vacancy, a job seeker's links. */}
        {c.person?.type === 'business' && c.canAct && (
          <button type="button" className={`wa-actions-btn wa-reg-btn${registerPanel.reg === 'vacancy' ? ' on' : ''}`} aria-pressed={registerPanel.reg === 'vacancy'} onClick={() => registerPanel.open('vacancy')}>
            {t('wa.addVacancy')}
          </button>
        )}
        {c.person?.type === 'job_seeker' && c.canAct && (
          <button type="button" className={`wa-actions-btn wa-reg-btn${registerPanel.reg === 'links' ? ' on' : ''}`} aria-pressed={registerPanel.reg === 'links'} onClick={() => registerPanel.open('links')}>
            {t('wa.sendLinks')}
          </button>
        )}
        <button type="button" className={`wa-actions-btn wa-search-btn${searchOpen ? ' on' : ''}`} aria-label={t('wa.search.open')} aria-expanded={searchOpen} onClick={() => setSearchOpen((v) => !v)}>
          <span aria-hidden="true">🔍</span>
        </button>
        {hasActions && (
          <button type="button" className={`wa-actions-btn${drawer ? ' on' : ''}`} aria-label={t('wa.actions')} aria-expanded={drawer} onClick={() => setDrawer((v) => !v)}>
            <span aria-hidden="true">ⓘ</span> <span className="wa-actions-text">{t('wa.actions')}</span>
          </button>
        )}
      </div>

      {searchOpen && <ChatSearch conversationId={c.id} onPick={(messageId) => void openMessage(messageId, t('wa.search.notFound'))} onClose={() => setSearchOpen(false)} />}

      {c.botDetails && <BotDetailsCard details={c.botDetails} />}

      <div className="wa-scroll-wrap">
        <ol className="wa-messages" aria-label={name} ref={listRef} onScroll={onScroll}>
          {loadingOlder && <li className="wa-day" aria-live="polite"><span>{t('wa.loadingOlder')}</span></li>}
          {messages.map((m, i) => {
            const newDay = i === 0 || istDateKey(m.at) !== istDateKey(messages[i - 1]!.at);
            return (
              <Fragment key={m.id}>
                {newDay && <li className="wa-day"><span>{dayLabel(m.at, now, labels)}</span></li>}
                <MessageBubble
                  m={m}
                  canRetry={c.canAct}
                  retrying={retry.isPending}
                  onRetry={() => retry.mutate(m.id, { onSuccess: () => toast.success(t('wa.retried')), onError: fail })}
                  chatName={name}
                  onReply={canReply && m.canQuote !== false ? () => startReply(m) : undefined}
                  onOpenQuote={(messageId) => void openMessage(messageId, t('wa.quote.notLoaded'))}
                  flash={flash?.id === m.id}
                />
              </Fragment>
            );
          })}
        </ol>
        {newCount > 0 && (
          <button type="button" className="wa-new-btn" onClick={scrollToBottom}>
            {t('wa.newMessages', { n: newCount })}
          </button>
        )}
        {jumped && (
          <button type="button" className="wa-latest-btn" onClick={goToLatest}>
            ↓ {t('wa.search.goLatest')}
          </button>
        )}
      </div>

      {c.status === 'closed' && (
        <p className="wa-closed">{t('wa.closedAs', { outcome: c.outcome ? t(`wa.outcome.${c.outcome}` as MessageKey) : '' })}{c.outcomeNote ? ` · ${c.outcomeNote}` : ''}</p>
      )}

      {c.canAct && c.status === 'open' && <OutcomeChips conversationId={c.id} suggested={c.suggestedOutcome ?? null} noReply48h={Boolean(c.noReply48h)} done={c.outcomeDone ?? null} />}

      {c.canAct && (
        c.windowOpen ? (
          <div className="wa-composer-wrap">
            {c.windowEndsAt && (
              <div className={`wa-bar${hoursLeft !== null && hoursLeft <= 2 ? ' warn' : ''}`}>
                {t('wa.freeUntil', { when: windowEndText(c.windowEndsAt, now, { today: t('wa.when.today'), tomorrow: t('wa.when.tomorrow') }) })}
              </div>
            )}
            {quote && <QuoteBar message={quote} name={name} onCancel={() => { setQuote(null); boxRef.current?.focus(); }} />}
            <QuickReplyBar replies={replies} matches={slash} onPick={pickQuick} />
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
