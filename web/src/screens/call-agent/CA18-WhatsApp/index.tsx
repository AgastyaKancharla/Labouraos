import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { SelectField } from '../../../components/fields/TextField';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { useLiveEvent } from '../../../lib/live/liveChannel';
import { formatDateTimeIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { useCallActions } from '../_lib/useCallActions';
import {
  seedRegistrationDraft,
  useConversations,
  useLeadAction,
  useReferralLeads,
  useWhatsAppOverview,
  useCallById,
  useRegistrationPrefill,
  type ConversationRow,
  type ListFilter,
  type ReferralLeadRow,
} from './api';
import { ThreadPanel } from './ChatPane';
import { LinkedPanel, RegisterPanel, useRegisterPanel } from './RegisterPanel';
import { Avatar, Ticks } from './Parts';
import { CHAT_LABELS, LabelFilterChips, LabelTags, type ChatLabel } from './QuickReplies';
import { isSeniorRole, last4, listTime, recordToCall, waitedText } from './helpers';
import './whatsapp.css';

export { chatTime, waitedText } from './helpers';

type Tab = 'open' | 'closed' | 'leads';
/** The chips above the list: the server filters; "closed" is the closed list and "leads" the partner leads tab. */
type Chip = ListFilter | 'closed' | 'leads';

const LIST_FILTERS: readonly ListFilter[] = ['all', 'unread', 'waiting', 'mine', 'unassigned', 'job', 'staff', 'replied', 'not_replied', 'no_reply_48h'];

/** The text typed in the search box, settled for 300 ms before it goes to the server. */
function useDebounced(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/**
 * WhatsApp tab of the call agent console (Master Guide rev 202, 21 Nov). Inbox v2 (owner, 18 Dec
 * 2026): built like WhatsApp Web, a list of chats on the left (search, filter chips, unread badges,
 * ticks) and the chat on the right, with every Laboura action in a drawer. Every message people
 * send Laboura on WhatsApp is a lead the software assigns like a missed call: the agent answers
 * inside the 24-hour window (templates after), uses the quick buttons (call, send a link, register)
 * and closes it with an outcome. The "Partner leads" chip lists leads referral partners sent.
 *
 * Seniors (owner decision 1 Dec): the CEO (every chat), Managers and Team Leads (their tree plus the
 * unassigned) open the same screen. They reply, send links and templates and close chats; a reply
 * keeps the chat with its agent and shows the senior's name. They don't take or call (call agent
 * only): they reassign to one of their call agents instead. Partner leads: seniors see who has each
 * open lead and give it to an agent (5 Dec).
 */
export default function WhatsAppTab() {
  const t = useT();
  const { session } = useAuth();
  const client = useQueryClient();
  const senior = isSeniorRole(session?.staff.role);
  // 5 Dec (Team Lead plan S-10): seniors see Partner leads too, to give a waiting lead to an agent
  // (the "partner lead waiting" bell opens this tab).
  const [params, setParams] = useSearchParams();
  const tab = (['open', 'closed', 'leads'].includes(params.get('tab') ?? '') ? params.get('tab') : 'open') as Tab;
  const rawFilter = params.get('f') as ListFilter | null;
  const filter: ListFilter = rawFilter && LIST_FILTERS.includes(rawFilter) && (senior || (rawFilter !== 'mine' && rawFilter !== 'unassigned')) ? rawFilter : 'all';
  const chip: Chip = tab === 'leads' ? 'leads' : tab === 'closed' ? 'closed' : filter;
  const selected = params.get('c');
  // 18 Dec 2026: the label chips (Paid / Vacancy / Future) narrow the open or the closed list, with the other chips.
  const rawLabel = params.get('l');
  const label: ChatLabel | null = rawLabel && (CHAT_LABELS as readonly string[]).includes(rawLabel) ? (rawLabel as ChatLabel) : null;
  const select = (next: { tab?: Tab; f?: ListFilter; c?: string | null; l?: ChatLabel | null }) => {
    const p = new URLSearchParams(params);
    // The registration side panel belongs to one open chat: any move to another list or chat closes it.
    p.delete('reg');
    if (next.l === null) p.delete('l');
    else if (next.l) p.set('l', next.l);
    if (next.tab) p.set('tab', next.tab);
    if (next.f) {
      if (next.f === 'all') p.delete('f');
      else p.set('f', next.f);
    }
    if (next.c === null) p.delete('c');
    else if (next.c) p.set('c', next.c);
    setParams(p, { replace: true });
  };
  const pickChip = (next: Chip) => {
    if (next === 'closed' || next === 'leads') select({ tab: next, f: 'all', c: null });
    else select({ tab: 'open', f: next, c: null });
  };
  const chips: readonly Chip[] = senior
    ? ['all', 'unread', 'waiting', 'job', 'staff', 'replied', 'not_replied', 'no_reply_48h', 'mine', 'unassigned', 'closed', 'leads']
    : ['all', 'unread', 'waiting', 'job', 'staff', 'replied', 'not_replied', 'no_reply_48h', 'closed', 'leads'];

  const [search, setSearch] = useState('');
  const settled = useDebounced(search.trim(), 300);
  const q = settled.length >= 2 ? settled : '';

  // Live: a new message or a change in a chat refreshes the list and the open chat. Polling stays as backup.
  useLiveEvent('whatsapp_message', () => void client.invalidateQueries({ queryKey: ['whatsapp'] }));
  useLiveEvent('whatsapp_update', () => void client.invalidateQueries({ queryKey: ['whatsapp'] }));

  const leads = tab === 'leads';
  const registerPanel = useRegisterPanel();
  const registering = Boolean(registerPanel.reg && selected && !leads);
  return (
    <div className="lb-page lb-ca">
      <TopBar icon="callCenter" iconTone="good" title={t('wa.title')} subtitle={t(senior ? 'wa.subSenior' : 'wa.sub')} />
      <div className={`wa-app${selected && !leads ? ' has-thread' : ''}${leads ? ' leads' : ''}${registering ? ' has-reg' : ''}`}>
        <div className="card wa-list">
          <div className="wa-list-head">
            {!leads && (
              <input
                type="search"
                className="wa-search"
                aria-label={t('wa.search')}
                placeholder={t('wa.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            <div className="wa-chips" role="tablist" aria-label={t('wa.title')}>
              {chips.map((key) => (
                <button key={key} type="button" role="tab" aria-selected={chip === key} className={`wa-chip${chip === key ? ' on' : ''}`} onClick={() => pickChip(key)}>
                  {t(`wa.filter.${key}` as MessageKey)}
                </button>
              ))}
            </div>
            {!leads && <LabelFilterChips value={label} onChange={(l) => select({ l, c: null })} />}
          </div>
          {leads ? <PartnerLeads senior={senior} /> : <ConversationRows status={tab === 'closed' ? 'closed' : 'open'} filter={filter} q={q} label={label} selected={selected} onSelect={(c) => select({ c })} senior={senior} />}
        </div>
        {!leads && (
          <div className="wa-right">
            {selected ? <ThreadPanel id={selected} onBack={() => select({ c: null })} senior={senior} /> : <div className="card wa-pick"><span className="wa-pick-icon" aria-hidden="true">💬</span><p className="sub">{t('wa.pick')}</p></div>}
            {registering && selected && (registerPanel.reg === 'vacancy' || registerPanel.reg === 'links') && <LinkedPanel key={`${selected}:${registerPanel.reg}`} conversationId={selected} kind={registerPanel.reg} onClose={registerPanel.close} />}
            {registering && selected && (registerPanel.reg === 'job' || registerPanel.reg === 'business') && <RegisterPanel key={`${selected}:${registerPanel.reg}`} conversationId={selected} kind={registerPanel.reg} onClose={registerPanel.close} />}
          </div>
        )}
      </div>
    </div>
  );
}

function ConversationRows({ status, filter, q, label = null, selected, onSelect, senior }: { status: 'open' | 'closed'; filter: ListFilter; q: string; label?: ChatLabel | null; selected: string | null; onSelect: (id: string | null) => void; senior: boolean }) {
  const t = useT();
  const list = useConversations(status, status === 'closed' ? 'all' : filter, q, label ?? '');
  const rows = (list.data?.pages ?? []).flatMap((p) => p.rows);
  const now = useNow(60_000);
  const more = () => {
    if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
  };
  return (
    <div
      className="wa-rows-scroll"
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) more();
      }}
    >
      {list.error && !list.data && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {!list.data && !list.error && <SkeletonCard height={240} />}
      {list.data && rows.length === 0 && (
        <EmptyState emoji="💬" title={q || label ? t('wa.noMatches') : filter !== 'all' && status === 'open' ? t('wa.noMatches') : t(status === 'open' ? (senior ? 'wa.emptySenior' : 'wa.empty') : 'wa.emptyClosed')} />
      )}
      <ul className="wa-rows">
        {rows.map((r) => (
          <li key={r.id}>
            <ChatRow row={r} selected={selected === r.id} onSelect={() => onSelect(r.id)} now={now} senior={senior} />
          </li>
        ))}
      </ul>
      {list.hasNextPage && (
        <div className="wa-more">
          <button type="button" className="wa-link-btn" disabled={list.isFetchingNextPage} onClick={more}>{list.isFetchingNextPage ? t('wa.loadingMore') : t('wa.loadMore')}</button>
        </div>
      )}
    </div>
  );
}

function ChatRow({ row: r, selected, onSelect, now, senior }: { row: ConversationRow; selected: boolean; onSelect: () => void; now: Date; senior: boolean }) {
  const t = useT();
  const name = r.displayName ?? r.name ?? t('wa.newContact', { last4: last4(r.phone) });
  const at = r.lastMessageAt ?? r.lastMessage?.at ?? null;
  const unread = r.unreadCount ?? 0;
  return (
    <button type="button" className={`wa-row${selected ? ' on' : ''}`} onClick={onSelect} aria-current={selected || undefined}>
      <Avatar name={name} initials={r.initials} />
      <span className="wa-row-main">
        <span className="wa-row-top">
          <span className="nm">{name}</span>
          {at && <span className={`wa-time${unread > 0 ? ' unread' : ''}`}>{listTime(at, now, t('wa.yesterday'))}</span>}
        </span>
        <span className="wa-row-mid">
          <span className="wa-preview">
            {r.lastMessage?.direction === 'out' && (r.lastMessage.status ? <Ticks status={r.lastMessage.status} /> : '↩ ')}
            {r.lastMessage?.text}
          </span>
          {unread > 0 && <span className="wa-badge" role="img" aria-label={t('wa.unreadCount', { n: unread })}>{unread > 99 ? '99+' : unread}</span>}
        </span>
        <span className="wa-row-tags">
          {r.subjectCode ? <span className="tag tn">{r.subjectCode}</span> : <span className="tag tc">{t('wa.new')}</span>}
          {r.ad && <span className="tag tc wa-ad">{r.ad.headline ?? t('wa.fromAd')}</span>}
          {r.urgentAt && <span className="tag tr wa-urgent">{t('wa.wantsCall')}</span>}
          <LabelTags labels={r.labels} />
          <RowStatus row={r} />
          {r.noReply48h && r.status === 'open' && <span className="tag tg">{t('co.noReply48h')}</span>}
          {senior && <span className="sub">{r.assignedTo ? t('wa.with', { name: r.assignedTo.name }) : t('wa.unassigned')}</span>}
        </span>
      </span>
    </button>
  );
}

function RowStatus({ row }: { row: ConversationRow }) {
  const t = useT();
  const now = useNow(60_000);
  if (row.status === 'closed') return <span className="tag tg">{t('wa.closedAs', { outcome: row.outcome ? t(`wa.outcome.${row.outcome}` as MessageKey) : '' })}</span>;
  if (row.waitingSince) {
    // The waiting time counts from the person's last unanswered message, in clock time (the
    // 15-minute alarm still counts working minutes only, by its own rule).
    const waited = waitedText(row.lastInboundAt ?? row.waitingSince, now);
    return (
      <>
        <span className={`tag ${row.waitingWorkMinutes >= 15 ? 'tr' : 'ta'}`}>{waited ? t('wa.waitingFor', { time: waited }) : t('wa.waiting', { minutes: row.waitingWorkMinutes })}</span>
        {row.autoReplied && <span className="tag tn">{t('wa.autoReplied')}</span>}
      </>
    );
  }
  return <span className="tag tg">{t('wa.answered')}</span>;
}

/** A senior's view of a partner lead: who has it, and give it to one of their call agents (the server checks the tree). */
function SeniorLeadRow({ lead }: { lead: ReferralLeadRow }) {
  const t = useT();
  const toast = useToast();
  const overview = useWhatsAppOverview(true);
  const assign = useLeadAction<{ staffId: string }>('assign');
  const [staffId, setStaffId] = useState('');
  const agents = [...(overview.data?.agents ?? [])]
    .filter((a) => a.id !== lead.assignedTo?.id)
    .sort((a, b) => Number(b.onShift) - Number(a.onShift) || a.open - b.open || a.name.localeCompare(b.name));
  return (
    <li className="wa-lead">
      <div className="wa-row-top">
        <span className="nm">{lead.name}</span>
        <span className="sub">{formatDateTimeIST(lead.createdAt)}</span>
      </div>
      <div className="wa-row-tags">
        <span className="tag tn">{t(lead.lookingFor === 'job' ? 'wa.leads.job' : lead.lookingFor === 'staff' ? 'wa.leads.staff' : 'wa.leads.unknown')}</span>
        {lead.area && <span className="tag tc">{lead.area}</span>}
        <span className="sub">{lead.assignedTo ? t('wa.with', { name: lead.assignedTo.name }) : t('wa.unassigned')}</span>
      </div>
      {lead.partner && <div className="sub">{t('wa.leads.from', { code: lead.partner.code, name: lead.partner.name })}</div>}
      {overview.data && agents.length === 0 ? (
        <p className="sub">{t('wa.noAgents')}</p>
      ) : (
        <form
          className="wa-inline"
          onSubmit={(e) => {
            e.preventDefault();
            const agent = agents.find((a) => a.id === staffId);
            assign.mutate(
              { id: lead.id, body: { staffId } },
              {
                onSuccess: () => {
                  toast.success(t('wa.reassigned', { name: agent?.name ?? '' }));
                  setStaffId('');
                },
                onError: (err) => toast.error(isApiError(err) ? err.message : t('error.server')),
              },
            );
          }}
        >
          <SelectField
            label={t('wa.reassignLabel')}
            value={staffId}
            onChange={(v) => setStaffId(v)}
            options={agents.map((a) => ({
              value: a.id,
              label: t('wa.agentOption', { name: a.name, code: a.code, state: t(a.onShift ? 'wa.onShift' : 'wa.offShift'), open: a.open }),
            }))}
          />
          <Button type="submit" className="lb-ca-small" disabled={!staffId} loading={assign.isPending}>{t('wa.reassign')}</Button>
        </form>
      )}
    </li>
  );
}

const LEAD_OUTCOMES = ['registered', 'already_registered', 'not_interested', 'no_answer_3_tries', 'wrong_number'] as const;

function PartnerLeads({ senior = false }: { senior?: boolean }) {
  const t = useT();
  const leads = useReferralLeads();
  const rows = (leads.data?.rows ?? []).filter((r) => r.status === 'open');
  return (
    <div className="wa-rows-scroll">
      {leads.error && <ErrorState error={leads.error} onRetry={() => void leads.refetch()} />}
      {!leads.data && !leads.error && <SkeletonCard height={200} />}
      {leads.data && rows.length === 0 && <EmptyState emoji="🤝" title={t('wa.leads.empty')} />}
      <ul className="wa-rows">
        {rows.map((r) => (senior ? <SeniorLeadRow key={r.id} lead={r} /> : <LeadRow key={r.id} lead={r} />))}
      </ul>
    </div>
  );
}

function LeadRow({ lead }: { lead: ReferralLeadRow }) {
  const t = useT();
  const toast = useToast();
  const to = useScreenPath();
  const navigate = useNavigate();
  const { session } = useAuth();
  const close = useLeadAction<{ outcome: string; code?: string }>('outcome');
  const callLead = useCallById((id) => `/referral-leads/${encodeURIComponent(id)}/call`);
  const prefill = useRegistrationPrefill((id) => `/referral-leads/${encodeURIComponent(id)}/registration-prefill`);
  const take = useLeadAction<never>('take');
  const [outcome, setOutcome] = useState('');
  const mine = lead.assignedTo?.id === session?.staff.id;
  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server'));
  const { call } = useCallActions();
  const register = (asJob: boolean) => {
    prefill.mutate(lead.id, {
      onSuccess: (p) => {
        const values: Record<string, unknown> = { name: p.name, heardFrom: 'referral_partner', prefillRef: p.prefillRef };
        if (asJob && p.referredBy) values.referredBy = p.referredBy;
        const seeded = seedRegistrationDraft(asJob ? 'job-seeker' : 'business', session?.staff.id, values);
        if (!seeded && lead.partner) toast.success(t('wa.leads.draftNote', { code: lead.partner.code }));
        else toast.success(t('wa.registerNote', { phone: p.maskedPhone }));
        navigate(to(asJob ? 'CA08-Register' : 'CA13-BusinessLead'));
      },
      onError: fail,
    });
  };
  return (
    <li className="wa-lead">
      <div className="wa-row-top">
        <span className="nm">{lead.name}</span>
        <span className="sub">{formatDateTimeIST(lead.createdAt)}</span>
      </div>
      <div className="wa-row-tags">
        <span className="tag tn">{t(lead.lookingFor === 'job' ? 'wa.leads.job' : lead.lookingFor === 'staff' ? 'wa.leads.staff' : 'wa.leads.unknown')}</span>
        {lead.source === 'app' && <span className="tag tc">{t('wa.leads.fromApp')}</span>}
        {lead.area && <span className="tag tc">{lead.area}</span>}
        <span className="sub">{lead.phone}</span>
      </div>
      {lead.partner && <div className="sub">{t('wa.leads.from', { code: lead.partner.code, name: lead.partner.name })}</div>}
      {lead.note && <div className="sub">“{lead.note}”</div>}
      {lead.alreadyRegistered && (
        <div className="ok">
          <Link to={to('CA04-Profile', { id: lead.alreadyRegistered.code })}>{t('wa.leads.already', { code: lead.alreadyRegistered.code })}</Link>
        </div>
      )}
      <div className="lb-ca-actions" style={{ marginTop: 6 }}>
        {!lead.assignedTo && (
          <Button className="lb-ca-small" variant="primary" loading={take.isPending} onClick={() => take.mutate({ id: lead.id }, { onError: fail })}>{t('wa.take')}</Button>
        )}
        {mine && (
          <Button
            className="lb-ca-small"
            loading={callLead.isPending}
            onClick={() =>
              callLead.mutate(lead.id, {
                onSuccess: () => toast.success(t('wa.calling')),
                onError: (e) => {
                  const record = recordToCall(e);
                  if (record) call({ ...record, purpose: 'general' });
                  else fail(e);
                },
              })
            }
          >
            📞 {t('wa.leads.call')}
          </Button>
        )}
        {mine && !lead.alreadyRegistered && lead.lookingFor !== 'staff' && (
          <Button className="lb-ca-small" variant="primary" onClick={() => register(true)}>{t('wa.leads.registerSeeker')}</Button>
        )}
        {mine && !lead.alreadyRegistered && lead.lookingFor !== 'job' && (
          <Button className="lb-ca-small" variant={lead.lookingFor === 'staff' ? 'primary' : 'secondary'} onClick={() => register(false)}>{t('wa.leads.registerBusiness')}</Button>
        )}
        {mine && (
          <form
            className="wa-inline"
            onSubmit={(e) => {
              e.preventDefault();
              close.mutate({ id: lead.id, body: { outcome, code: lead.alreadyRegistered?.code } }, { onSuccess: () => toast.success(t('wa.closedToast')), onError: fail });
            }}
          >
            <SelectField label={t('wa.leads.close')} value={outcome} onChange={(v) => setOutcome(v)} options={LEAD_OUTCOMES.map((o) => ({ value: o, label: t(`wa.leads.outcome.${o}` as MessageKey) }))} />
            <Button type="submit" className="lb-ca-small" disabled={!outcome} loading={close.isPending}>{t('wa.close')}</Button>
          </form>
        )}
      </div>
    </li>
  );
}
