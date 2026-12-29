import { NoAnswerNote } from '../../../../phone/NoAnswerNote';
import '../kit/profile.css';
import { useState, type ReactNode, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '../../../../components/Button';
import { DeleteProfileButton } from '../../../../components/DeleteProfile/DeleteProfile';
import { ErrorState } from '../../../../components/ErrorState';
import { SkeletonCard } from '../../../../components/Skeleton';
import { useToast } from '../../../../components/Toast';
import { TopBar } from '../../../../components/TopBar';
import { api } from '../../../../lib/api/client';
import { ApiError } from '../../../../lib/api/errors';
import { downloadTextFile } from '../../../../lib/csv';
import { usePortal, useScreenPath } from '../../../../portals/PortalContext';
import { CopyLinkButton } from '../../../call-agent/_lib/CopyLinkButton';
import { StartWhatsAppButton } from '../../../call-agent/_lib/StartWhatsApp';
import { useCallActions } from '../../../call-agent/_lib/useCallActions';
import type { PlaceCallInput } from '../../../call-agent/_lib/api';
import { ActionButton } from '../../../ceo/_kit/actions';
import { AssignButton } from '../../../ceo/_kit/assign';
import { BanButton } from '../../../ceo/_kit/legal';
import { signInHelpState } from '../../App-SignInHelp/help';
import { TimelineBox } from '../kit/TimelineBox';
import { ManualLinkButton } from '../../manual-link/ManualLink';
import { useJobSeekerProfile, type JobSeekerProfile as Profile, type ProfileDoNow } from './api';
import { Hits, type HitDraft } from './Hits';
import { Interviews } from './Interviews';
import { MoneySection } from './MoneySection';
import { MatchBox, ReachBox } from './ReachMatch';
import { TopCard } from './TopCard';
import { dayMonth, forViewer } from './words';
import { useDismiss } from '../../../../lib/useDismiss';

/** What a call agent's own list adds to the page (CA04 / CA04b). */
export interface AgentContext {
  /** Why this person is on the list, what is due, and the like: shown above the profile. */
  banners?: ReactNode;
  /** More buttons beside Call (e.g. "Book the job they liked"). */
  actions?: ReactNode;
  /** The call as the list asks for it (an offer, a follow-up); general when nothing is pressing. */
  call?: PlaceCallInput;
  /** Why calling is not allowed right now, or null. */
  callBlocked?: string | null;
  title?: ReactNode;
}

/** One page for a job seeker, for every role (owner, 28 Dec 2026). The server leaves out what a role may not see. */
export function JobSeekerProfile({ id, agent }: { id: string; agent?: AgentContext }) {
  const q = useJobSeekerProfile(id);
  const portal = usePortal();
  const to = useScreenPath();
  const listId = portal.screens.some((s) => s.id === 'JobSeekers') ? 'JobSeekers' : portal.screens.some((s) => s.id === 'CA-MyJobSeekers') ? 'CA-MyJobSeekers' : null;
  const back = listId ? { to: to(listId), label: 'Job Seekers' } : undefined;
  const p = q.data;
  return (
    <div className="lb-page">
      <TopBar back={back} title={p ? `${p.header.name} · ${p.code}` : 'Job seeker'} titleHidden actions={agent?.title} />
      {q.isError && !p && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && (
        <>
          <SkeletonCard height={320} />
          <SkeletonCard height={260} />
        </>
      )}
      {p && <Body key={p.id} profile={p} agent={agent} />}
    </div>
  );
}

function Body({ profile: p, agent }: { profile: Profile; agent?: AgentContext }) {
  const [editing, setEditing] = useState(false);
  const [hit, setHit] = useState<HitDraft | null>(null);
  const portal = usePortal();
  const to = useScreenPath();
  const { call, placing } = useCallActions();
  const manager = p.viewer.role === 'manager';
  const canCall = portal.screens.some((s) => s.id === 'CA05-OnCall');
  const blocked = agent?.callBlocked ?? (p.contact.doNotCall ? 'Marked do-not-call' : null);
  const placeCall = () => call(agent?.call ?? { subjectType: 'job_seeker', subjectId: p.id, purpose: 'general', relatedType: null, relatedId: null });
  const goTo = (anchor: string) => document.getElementById(anchor)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  const addHit = (reason = '', interviewId = '') => {
    setHit({ reason, interviewId });
    goTo('hits');
  };
  const chatId = p.contact.chat?.id ?? null;
  const canChat = portal.screens.some((s) => s.id === 'CA18-WhatsApp');
  const chatPath = chatId && canChat ? `${to('CA18-WhatsApp')}?c=${encodeURIComponent(chatId)}` : null;

  const actions = (
    <>
      {canCall && (
        <button type="button" className="b pr" data-testid="person-call" disabled={Boolean(blocked) || placing} onClick={placeCall}>
          ☎ Call
        </button>
      )}
      <NoAnswerNote subjectId={p.id} />
      {chatPath && <Link className="b" to={chatPath} data-testid="person-whatsapp">WhatsApp</Link>}
      {p.contact.chat && !chatId && <span className="s" data-testid="chat-with">Chat is with {p.contact.chat.with ?? 'another agent'}</span>}
      {!p.contact.chat && canCall && <StartWhatsAppButton kind="job_seeker" id={p.id} />}
      {agent?.actions}
      {p.viewer.canEdit && (
        <button type="button" className={`b${editing ? ' pr' : ''}`} aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
          ✎ Edit details
        </button>
      )}
      <ManualLinkButton jobSeeker={{ id: p.id, label: p.header.name }} label="🔗 Link to a vacancy" className="b" />
      <Menu profile={p} />
      {blocked && <p className="s red" role="status" style={{ flexBasis: '100%', textAlign: 'right' }}>{blocked}</p>}
    </>
  );

  const doNowItem = (d: ProfileDoNow) => {
    const text = `${forViewer(d.label, manager)}${d.since ? ` · waiting since ${dayMonth(d.since)}` : ''}`;
    const urgent = d.key === 'reply_chat' ? ' urgent' : '';
    if (d.key === 'reply_chat' && chatPath) return <Link key={d.key} className={`todo${urgent}`} to={chatPath}>{text} →</Link>;
    const press = d.key === 'add_areas' ? () => setEditing(true) : d.key === 'find_business' ? () => goTo('match') : d.key === 'finish_registration' ? () => goTo('money') : () => goTo('reach');
    return <button key={d.key} type="button" className={`todo${urgent}`} onClick={press}>{text} →</button>;
  };

  return (
    <div className="pf1" data-testid="job-seeker-profile">
      {agent?.banners}
      <TermsBanner profile={p} />
      <TopCard
        profile={p}
        editing={editing}
        onEdit={setEditing}
        actions={actions}
        onAddHit={() => addHit()}
        callBlocked={blocked}
        footer={
          p.doNow.length > 0 ? (
            <div className="donow" data-testid="do-now">
              <b>Do now</b>
              {p.doNow.map(doNowItem)}
            </div>
          ) : null
        }
      />
      <MoneySection profile={p} />
      <div className="halves">
        <ReachBox profile={p} onCall={canCall ? placeCall : undefined} callDisabled={Boolean(blocked) || placing} />
        <MatchBox profile={p} />
      </div>
      <Interviews profile={p} onHit={addHit} />
      <Hits profile={p} draft={hit} onDraft={setHit} />
      <TimelineBox kind="job-seekers" id={p.id} words={(text) => forViewer(text, manager)} />
    </div>
  );
}

/** The ⋯ menu. Its buttons stay mounted while it is shut, so an open dialog is never lost. */
function Menu({ profile: p }: { profile: Profile }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), menu);
  const portal = usePortal();
  const to = useScreenPath();
  const toast = useToast();
  const role = p.viewer.role;
  const has = (screenId: string) => portal.screens.some((s) => s.id === screenId);
  const signInHelp = has('App-SignInHelp') ? signInHelpState(p.contact.phone) : null;
  // "Export record" is for Managers and the CEO; the file comes from the server's audited export.
  const exportRecord = async () => {
    try {
      const record = await api.get<unknown>(`/${role === 'manager' ? 'manager' : 'ceo'}/job-seekers/${p.id}/export`);
      downloadTextFile(`${p.code}.json`, JSON.stringify(record, null, 2), 'application/json', { serverLogged: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not export the record');
    }
  };
  return (
    <div className="menu" ref={menu}>
      <button type="button" className="b" aria-label="More actions" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        ⋯
      </button>
      <div className="menu-list" hidden={!open} style={open ? undefined : { display: 'none' }}>
        {role !== 'call_agent' && <AssignButton kind="job_seeker" id={p.id} name={p.header.name} label="Assign to someone" />}
        {(role === 'ceo' || role === 'manager') && <Button onClick={() => void exportRecord()}>Export record</Button>}
        {has('CA08c-InProgress') && <Link className="btn bs lb-btn" to={to('CA08c-InProgress', { id: p.code })}>Registration page</Link>}
        {has('CA08d-SignedConsent') && <Link className="btn bs lb-btn" to={to('CA08d-SignedConsent', { id: p.code })}>Signed consent</Link>}
        {signInHelp && <Link className="btn bs lb-btn" to={to('App-SignInHelp')} state={signInHelp}>App sign-in help</Link>}
        {role === 'ceo' && p.header.status === 'paid_waiting_id' && (
          <ActionButton
            label="Refund requested (ID not verified)"
            title="Refund requested by the job seeker (ID not verified)"
            description="Only when they contacted us and asked. Under 18, or an ID that could not be verified: the full payment goes back to whoever paid. Never for a forged or altered ID."
            reason={{ label: 'Note (optional)' }}
            run={({ reason }) => api.post(`/job-seekers/${p.id}/refund`, { idNotVerified: true, ...(reason ? { reason } : {}) })}
            success="Refund approved — Finance pays it to whoever paid"
          />
        )}
        {(role === 'ceo' || role === 'manager') && <BanButton subjectType="job_seeker" subjectId={p.id} name={p.header.name} />}
        <DeleteProfileButton kind="job_seeker" id={p.id} code={p.code} />
      </div>
    </div>
  );
}

/**
 * Someone on older terms can book no interview and accept no offer until they accept the new version on their link.
 * A Team Lead, a Manager or the CEO sends that link here (POST /consent/links, audited). A call agent's box comes with the list.
 */
function TermsBanner({ profile: p }: { profile: Profile }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const senior = ['ceo', 'manager', 'team_lead'].includes(p.viewer.role);
  const legal = useQuery({
    queryKey: ['legal-acceptances', 'job_seeker', p.id],
    queryFn: () => api.get<{ status: { needsReconsent: boolean; acceptedVersion: string | null; currentVersion: string } }>(`/legal/acceptances/job_seeker/${p.id}`),
    enabled: senior,
    retry: false,
  });
  const terms = legal.data?.status;
  if (!senior || !terms?.needsReconsent) return null;
  const first = p.header.name.split(/\s+/)[0] ?? p.header.name;
  const send = async (channel: 'whatsapp' | 'sms') => {
    setBusy(true);
    try {
      await api.post('/consent/links', { jobSeekerId: p.id, channel });
      toast.success(channel === 'sms' ? 'Terms link sent by SMS' : 'Terms link sent on WhatsApp');
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Could not send the link. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="warn" role="status" data-testid="send-terms-link-box">
      <strong>
        {first} accepted terms {terms.acceptedVersion ?? 'an older version'} · version {terms.currentVersion} is new.
      </strong>{' '}
      No meeting can be fixed and no offer accepted until {first} accepts it on the link (a 1-minute step).
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <Button size="compact" variant="primary" loading={busy} onClick={() => void send('whatsapp')}>Send terms link</Button>
        <Button size="compact" disabled={busy} onClick={() => void send('sms')}>Send by SMS</Button>
        <CopyLinkButton copyPath="/consent/links/copy" copyBody={{ jobSeekerId: p.id, kind: 'registration' }} testId="terms-copy-link" />
      </div>
    </div>
  );
}
