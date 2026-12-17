import { useState } from 'react';
import { MediaPreview } from './MediaPreview';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { SelectField, TextField } from '../../../components/fields/TextField';
import { useAuth } from '../../../auth/AuthProvider';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isApiError } from '../../../lib/api/errors';
import { formatDateTimeIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { useCallActions } from '../_lib/useCallActions';
import {
  seedRegistrationDraft,
  useConversationAction,
  useConversations,
  useLeadAction,
  useReferralLeads,
  useWhatsAppOverview,
  useThread,
  useCallById,
  useRegistrationPrefill,
  type BotDetails,
  type ConversationRow,
  type LinkKind,
  type ReferralLeadRow,
  type Thread,
} from './api';
import './whatsapp.css';

type Tab = 'open' | 'closed' | 'leads';

/** The number as shown in the inbox: whole for staff allowed it (owner, 17 Dec 2026), else the last 4 the server sent. */
const last4 = (phone: string) => (phone.replace(/\D/g, '').length >= 10 ? phone : `···${phone.replace(/\D/g, '').slice(-4)}`);

/** A registered person is called through their record (consent and calling window checks on the server). */
function recordToCall(e: unknown): { subjectType: 'job_seeker' | 'business' | 'referral'; subjectId: string } | null {
  if (!isApiError(e)) return null;
  const d = e.details as { code?: string; subjectType?: string; subjectId?: string } | undefined;
  if (d?.code !== 'USE_RECORD_CALL' || !d.subjectId) return null;
  if (d.subjectType !== 'job_seeker' && d.subjectType !== 'business' && d.subjectType !== 'referral') return null;
  return { subjectType: d.subjectType, subjectId: d.subjectId };
}

/**
 * WhatsApp tab of the call agent console (Master Guide rev 202, 21 Nov; no
 * design file — built like CA10 with a list and a thread). Every message
 * people send Laboura on WhatsApp is a lead the software assigns like a missed
 * call: the agent answers inside the 24-hour window (templates after), uses the
 * quick buttons (call, send a link, register) and closes it with an outcome.
 * The "Partner leads" tab lists leads referral partners sent.
 *
 * Seniors (owner decision 1 Dec): the CEO (every chat), Managers and Team Leads
 * (their tree plus the unassigned) open the same screen. They reply, send links
 * and templates and close chats; a reply keeps the chat with its agent and shows
 * the senior's name. They don't take or call (call agent only): they reassign to
 * one of their call agents instead. Partner leads: seniors see who has each open lead and give it to an agent (5 Dec).
 */
const isSeniorRole = (role: string | undefined) => role === 'ceo' || role === 'manager' || role === 'team_lead';
export default function WhatsAppTab() {
  const t = useT();
  const { session } = useAuth();
  const senior = isSeniorRole(session?.staff.role);
  // 5 Dec (Team Lead plan S-10): seniors see Partner leads too, to give a waiting lead to an agent
  // (the "partner lead waiting" bell opens this tab).
  const tabs: readonly Tab[] = ['open', 'closed', 'leads'];
  const [params, setParams] = useSearchParams();
  const tab = (tabs.includes((params.get('tab') ?? '') as Tab) ? params.get('tab') : 'open') as Tab;
  const selected = params.get('c');
  const select = (next: { tab?: Tab; c?: string | null }) => {
    const p = new URLSearchParams(params);
    if (next.tab) p.set('tab', next.tab);
    if (next.c === null) p.delete('c');
    else if (next.c) p.set('c', next.c);
    setParams(p, { replace: true });
  };
  return (
    <div className="lb-page lb-ca">
      <TopBar icon="callCenter" iconTone="good" title={t('wa.title')} subtitle={t(senior ? 'wa.subSenior' : 'wa.sub')} />
      <div className="wa-tabs" role="tablist" aria-label={t('wa.title')}>
        {tabs.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={`wa-tab${tab === key ? ' on' : ''}`} onClick={() => select({ tab: key, c: null })}>
            {t(`wa.tab.${key}` as MessageKey)}
          </button>
        ))}
      </div>
      {tab === 'leads' ? <PartnerLeads senior={senior} /> : <Conversations status={tab} selected={selected} onSelect={(c) => select({ c })} senior={senior} />}
    </div>
  );
}

function Conversations({ status, selected, onSelect, senior }: { status: 'open' | 'closed'; selected: string | null; onSelect: (id: string | null) => void; senior: boolean }) {
  const t = useT();
  const list = useConversations(status);
  const rows = list.data?.rows ?? [];
  const now = useNow(60_000);
  return (
    <div className={`wa-grid${selected ? ' has-thread' : ''}`}>
      <div className="card wa-list" style={{ padding: 0 }}>
        {list.error && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
        {!list.data && !list.error && <SkeletonCard height={240} />}
        {list.data && rows.length === 0 && <EmptyState emoji="💬" title={t(status === 'open' ? (senior ? 'wa.emptySenior' : 'wa.empty') : 'wa.emptyClosed')} />}
        <ul className="wa-rows">
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" className={`wa-row${selected === r.id ? ' on' : ''}`} onClick={() => onSelect(r.id)} aria-current={selected === r.id || undefined}>
                <span className="wa-row-top">
                  <span className="nm">{r.name ?? t('wa.newContact', { last4: last4(r.phone) })}</span>
                  {r.lastMessage && <span className="sub">{chatTime(r.lastMessage.at, now)}</span>}
                </span>
                <span className="wa-row-tags">
                  {r.subjectCode ? <span className="tag tn">{r.subjectCode}</span> : <span className="tag tc">{t('wa.new')}</span>}
                  <RowStatus row={r} />
                  {senior && <span className="sub">{r.assignedTo ? t('wa.with', { name: r.assignedTo.name }) : t('wa.unassigned')}</span>}
                </span>
                {r.lastMessage && <span className="sub wa-preview">{r.lastMessage.direction === 'out' ? '↩ ' : ''}{r.lastMessage.text}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="wa-thread-col">
        {selected ? <ThreadPanel id={selected} onBack={() => onSelect(null)} senior={senior} /> : <div className="card wa-pick"><p className="sub">{t('wa.pick')}</p></div>}
      </div>
    </div>
  );
}

/** C2-25: today's messages show the time; older ones the date too ("1 Dec 00:15"). */
export function chatTime(at: string, now: Date): string {
  return istDateKey(at) === istDateKey(now) ? formatTimeIST(at) : formatDateTimeIST(at);
}

/** C2-25: how long the person has waited, from their last unanswered message ("12 min", "3 h 5 min", "4 days"). */
export function waitedText(since: string | null, now: Date): string | null {
  if (!since) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const days = Math.floor(minutes / (24 * 60));
  return `${days} ${days === 1 ? 'day' : 'days'}`;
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

function ThreadPanel({ id, onBack, senior }: { id: string; onBack: () => void; senior: boolean }) {
  const t = useT();
  const thread = useThread(id);
  if (thread.error) return <div className="card"><ErrorState error={thread.error} onRetry={() => void thread.refetch()} /></div>;
  if (!thread.data) return <SkeletonCard height={320} />;
  return <ThreadView key={thread.data.id} thread={thread.data} onBack={onBack} backLabel={t('wa.backToList')} senior={senior} />;
}

/** "Details from the bot": what a new person answered the WhatsApp details bot, so the agent knows who they are before calling. */
function BotDetailsCard({ details: d }: { details: BotDetails }) {
  const t = useT();
  const rows: Array<[string, string | null]> = [
    [t('wa.botCard.lookingFor'), d.lookingFor ? t(`wa.botCard.${d.lookingFor}` as MessageKey) : null],
    [t('wa.botCard.name'), d.name],
    [t(d.lookingFor === 'staff' ? 'wa.botCard.business' : 'wa.botCard.work'), d.workOrBusiness],
    [t('wa.botCard.staffNeeded'), d.staffNeeded],
    [t('wa.botCard.area'), d.area],
  ];
  return (
    <section className="wa-botcard" aria-label={t('wa.botCard.title')}>
      <div className="lbl">{t('wa.botCard.title')}</div>
      <dl>
        {rows.filter(([, value]) => value).map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {!d.finished && <p className="sub">{t('wa.botCard.asking')}</p>}
    </section>
  );
}

/** The profile page of the linked person: the call agent's CA04, or the senior portals' own profile screens. */
const SENIOR_PROFILE: Record<'job_seeker' | 'business' | 'referral', string> = {
  job_seeker: 'C-JobSeeker',
  business: 'C-Business',
  referral: 'C-Partner',
};

function ThreadView({ thread: c, onBack, backLabel, senior }: { thread: Thread; onBack: () => void; backLabel: string; senior: boolean }) {
  const t = useT();
  const toast = useToast();
  const to = useScreenPath();
  const navigate = useNavigate();
  const { session } = useAuth();
  const { call, placing } = useCallActions();
  const [text, setText] = useState('');
  const [template, setTemplate] = useState('');
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [code, setCode] = useState('');
  const reply = useConversationAction<{ text: string }>(c.id, 'reply');
  const sendTemplate = useConversationAction<{ template: string }>(c.id, 'template');
  const sendLink = useConversationAction<{ kind: LinkKind }, { sentBy: 'whatsapp' | 'sms' }>(c.id, 'send-link');
  const close = useConversationAction<{ outcome: string; note: string }>(c.id, 'outcome');
  const link = useConversationAction<{ code: string }>(c.id, 'link');
  const take = useConversationAction<Record<string, never>>(c.id, 'take');
  const callNew = useCallById((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/call`);
  const prefill = useRegistrationPrefill((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/registration-prefill`);
  const fail = (e: unknown) => toast.error(isApiError(e) ? e.message : t('error.server'));
  const name = c.person?.name ?? c.profileName ?? t('wa.newContact', { last4: last4(c.phone) });

  const register = (screen: 'CA08-Register' | 'CA13-BusinessLead' | 'CA15-RegisterReferral') => {
    const form = screen === 'CA08-Register' ? 'job-seeker' : screen === 'CA13-BusinessLead' ? 'business' : 'referral';
    prefill.mutate(c.id, {
      onSuccess: (p) => {
        // The number stays on the server: the form gets the name, "heard from" and a prefill reference only.
        // 16 Dec 2026: what the person told the details bot goes in too (a business: its name and the contact's name).
        const values = form === 'business' && p.businessName
          ? { name: p.name, contactName: p.name, boardName: p.businessName, heardFrom: p.heardFrom, prefillRef: p.prefillRef }
          : { name: p.name, heardFrom: p.heardFrom, prefillRef: p.prefillRef };
        seedRegistrationDraft(form, session?.staff.id, values);
        toast.success(t('wa.registerNote', { phone: p.maskedPhone }));
        navigate(to(screen));
      },
      onError: fail,
    });
  };

  return (
    <div className="card wa-thread">
      <div className="wa-thread-head">
        <button type="button" className="wa-back" onClick={onBack}>← {backLabel}</button>
        <div>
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
          </div>
        </div>
        {c.canTake && (
          <Button variant="primary" className="lb-ca-small" loading={take.isPending} onClick={() => take.mutate({}, { onSuccess: () => toast.success(t('wa.taken')), onError: fail })}>
            {t('wa.take')}
          </Button>
        )}
      </div>

      {senior && c.status === 'open' && <Reassign conversationId={c.id} current={c.assignedTo?.id ?? null} />}

      {c.botDetails && <BotDetailsCard details={c.botDetails} />}

      <ol className="wa-messages" aria-label={name}>
        {c.messages.map((m) => (
          <li key={m.id} className={`wa-msg ${m.direction}${m.kind === 'auto' ? ' auto' : ''}${m.kind === 'bot' ? ' bot' : ''}`}>
            <span className="wa-bubble">
              {m.text}
              {m.media ? <MediaPreview message={m} /> : null}
            </span>
            <span className="sub">
              {m.kind === 'auto' ? t('wa.auto') : m.kind === 'bot' ? t('wa.bot') : m.by ? t('wa.by', { name: m.by }) : ''} {formatDateTimeIST(m.at)}
              {m.status === 'failed' && <strong className="wa-failed"> · {t('wa.failed')}</strong>}
            </span>
          </li>
        ))}
      </ol>

      {c.status === 'closed' && (
        <p className="ok">{t('wa.closedAs', { outcome: c.outcome ? t(`wa.outcome.${c.outcome}` as MessageKey) : '' })}{c.outcomeNote ? ` · ${c.outcomeNote}` : ''}</p>
      )}

      {c.canAct && (
        <>
          {c.windowOpen ? (
            <form
              className="wa-reply"
              onSubmit={(e) => {
                e.preventDefault();
                reply.mutate({ text }, { onSuccess: () => { setText(''); toast.success(t('wa.sent')); }, onError: fail });
              }}
            >
              <TextField label={t('wa.replyLabel')} value={text} onChange={setText} placeholder={t('wa.replyPlaceholder')} maxLength={1000} />
              <Button type="submit" variant="primary" loading={reply.isPending} disabled={!text.trim()}>{t('wa.send')}</Button>
              {c.windowEndsAt && <p className="sub">{t('wa.windowOpen', { time: formatDateTimeIST(c.windowEndsAt) })}</p>}
            </form>
          ) : (
            <div className="wa-reply">
              <p className="warn">{t('wa.windowClosed')}</p>
              <SelectField label={t('wa.templateLabel')} value={template} onChange={(v) => setTemplate(v)} options={c.templates.map((x) => ({ value: x.name, label: x.label }))} />
              {template && <p className="sub">{c.templates.find((x) => x.name === template)?.text}</p>}
              <Button variant="primary" disabled={!template} loading={sendTemplate.isPending} onClick={() => sendTemplate.mutate({ template }, { onSuccess: () => { setTemplate(''); toast.success(t('wa.sent')); }, onError: fail })}>
                {t('wa.sendTemplate')}
              </Button>
            </div>
          )}

          <div className="wa-section">
            <div className="lbl">{t('wa.quick')}</div>
            <div className="lb-ca-actions">
              {senior ? null : c.person ? (
                <Button className="lb-ca-small" disabled={placing} onClick={() => call({ subjectType: c.person!.type, subjectId: c.person!.id, purpose: 'general' })}>
                  📞 {t('wa.callNow')}
                </Button>
              ) : (
                <Button
                  className="lb-ca-small"
                  loading={callNew.isPending}
                  onClick={() =>
                    callNew.mutate(c.id, {
                      onSuccess: () => toast.success(t('wa.calling')),
                      onError: (e) => {
                        const record = recordToCall(e);
                        if (record) call({ ...record, purpose: 'general' });
                        else fail(e);
                      },
                    })
                  }
                >
                  📞 {t('wa.callNow')}
                </Button>
              )}
              {(['registration', 'agreement', 'referral_terms'] as const).filter((k) => c.links[k]).map((k) => (
                <Button
                  key={k}
                  className="lb-ca-small"
                  loading={sendLink.isPending}
                  onClick={() => sendLink.mutate({ kind: k }, { onSuccess: (res) => toast.success(t(res.sentBy === 'sms' ? 'wa.sentBySms' : 'wa.sentOnWhatsApp')), onError: fail })}
                >
                  {t(`wa.sendLink.${k}` as MessageKey)}
                </Button>
              ))}
            </div>
            {!c.person && (
              <>
                {!senior && (
                  <div className="lb-ca-actions" style={{ marginTop: 8 }}>
                    <span className="sub">{t('wa.register')}</span>
                    <Button className="lb-ca-small" onClick={() => register('CA08-Register')}>{t('wa.register.seeker')}</Button>
                    <Button className="lb-ca-small" onClick={() => register('CA13-BusinessLead')}>{t('wa.register.business')}</Button>
                    <Button className="lb-ca-small" onClick={() => register('CA15-RegisterReferral')}>{t('wa.register.partner')}</Button>
                  </div>
                )}
                <form
                  className="wa-inline"
                  onSubmit={(e) => {
                    e.preventDefault();
                    link.mutate({ code }, { onSuccess: () => { toast.success(t('wa.linked', { code: code.toUpperCase() })); setCode(''); }, onError: fail });
                  }}
                >
                  <TextField label={t('wa.linkRecordLabel')} value={code} onChange={setCode} maxLength={20} />
                  <Button type="submit" className="lb-ca-small" disabled={code.trim().length < 4} loading={link.isPending}>{t('wa.link')}</Button>
                </form>
              </>
            )}
          </div>

          <form
            className="wa-section wa-inline"
            onSubmit={(e) => {
              e.preventDefault();
              close.mutate({ outcome, note }, { onSuccess: () => { toast.success(t('wa.closedToast')); setOutcome(''); setNote(''); }, onError: fail });
            }}
          >
            <SelectField label={t('wa.outcome')} value={outcome} onChange={(v) => setOutcome(v)} options={c.outcomes.map((o) => ({ value: o, label: t(`wa.outcome.${o}` as MessageKey) }))} />
            <TextField label={t('wa.outcomeNote')} value={note} onChange={setNote} maxLength={500} />
            <Button type="submit" disabled={!outcome} loading={close.isPending}>{t('wa.close')}</Button>
          </form>
        </>
      )}
    </div>
  );
}

/** Seniors hand a chat to one of their call agents (on shift first). The server checks the agent is in their tree. */
function Reassign({ conversationId, current }: { conversationId: string; current: string | null }) {
  const t = useT();
  const toast = useToast();
  const overview = useWhatsAppOverview(true);
  const assign = useConversationAction<{ staffId: string }, { assigned: boolean; staffCode: string }>(conversationId, 'assign');
  const [staffId, setStaffId] = useState('');
  const agents = [...(overview.data?.agents ?? [])]
    .filter((a) => a.id !== current)
    .sort((a, b) => Number(b.onShift) - Number(a.onShift) || a.open - b.open || a.name.localeCompare(b.name));
  // B6 (5 Dec): with one call agent in the team who already has the chat, say so (not "no call agents").
  const holder = overview.data?.agents.find((a) => a.id === current);
  if (overview.data && agents.length === 0) {
    return <p className="sub wa-section">{holder ? t('wa.onlyAgentHasIt', { name: holder.name }) : t('wa.noAgents')}</p>;
  }
  return (
    <form
      className="wa-section wa-inline"
      onSubmit={(e) => {
        e.preventDefault();
        const agent = agents.find((a) => a.id === staffId);
        assign.mutate(
          { staffId },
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
  );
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
    <div className="card" style={{ padding: 0 }}>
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
