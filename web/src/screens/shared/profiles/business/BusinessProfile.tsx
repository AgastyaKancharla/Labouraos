import { NoAnswerNote } from '../../../../phone/NoAnswerNote';
import '../kit/profile.css';
import { useState, type ReactNode, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../../auth/AuthProvider';
import { Button } from '../../../../components/Button';
import { DeleteProfileButton } from '../../../../components/DeleteProfile/DeleteProfile';
import { ErrorState } from '../../../../components/ErrorState';
import { Modal } from '../../../../components/Modal';
import { SkeletonCard } from '../../../../components/Skeleton';
import { useToast } from '../../../../components/Toast';
import { TopBar } from '../../../../components/TopBar';
import { api } from '../../../../lib/api/client';
import { usePortal, useScreenPath } from '../../../../portals/PortalContext';
import { StartWhatsAppButton } from '../../../call-agent/_lib/StartWhatsApp';
import { useCallActions } from '../../../call-agent/_lib/useCallActions';
import type { PlaceCallInput } from '../../../call-agent/_lib/api';
import { BypassChargesCard } from '../../../ceo/C-Business/BypassCharges';
import { ActionButton } from '../../../ceo/_kit/actions';
import { AssignButton } from '../../../ceo/_kit/assign';
import { BanButton, SuspendButtons } from '../../../ceo/_kit/legal';
import { signInHelpState } from '../../App-SignInHelp/help';
import { ExtraNumbersSection } from '../../ExtraNumbers';
import { TimelineBox } from '../kit/TimelineBox';
import { useBusinessProfile, type BusinessProfile as Profile, type DoNow } from './api';
import { ChecksBox } from './ChecksBox';
import { LinksSection } from './LinksSection';
import { TopCard } from './TopCard';
import { Placed, Vacancies } from './Vacancies';
import { doNowText } from './words';
import { useDismiss } from '../../../../lib/useDismiss';

/** What a call agent's own list adds to the page (CA04). */
export interface BusinessAgentContext {
  banners?: ReactNode;
  call?: PlaceCallInput;
  callBlocked?: string | null;
  title?: ReactNode;
}

/** One page for a business (owner, 28 Dec 2026): the CEO and the call agent. The server leaves out what a role may not see. */
export function BusinessProfile({ id, agent }: { id: string; agent?: BusinessAgentContext }) {
  const q = useBusinessProfile(id);
  const portal = usePortal();
  const to = useScreenPath();
  const listId = portal.screens.some((s) => s.id === 'C-Businesses') ? 'C-Businesses' : portal.screens.some((s) => s.id === 'CA-MyBusinesses') ? 'CA-MyBusinesses' : null;
  const p = q.data;
  return (
    <div className="lb-page">
      <TopBar back={listId ? { to: to(listId), label: 'Businesses' } : undefined} title={p ? `${p.header.name} · ${p.header.code}` : 'Business'} titleHidden actions={agent?.title} />
      {q.isError && !p && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && (
        <>
          <SkeletonCard height={320} />
          <SkeletonCard height={260} />
        </>
      )}
      {p && <Body key={p.header.id} profile={p} agent={agent} />}
    </div>
  );
}

function Body({ profile: p, agent }: { profile: Profile; agent?: BusinessAgentContext }) {
  const [editing, setEditing] = useState(false);
  const [numbers, setNumbers] = useState(false);
  const portal = usePortal();
  const to = useScreenPath();
  const { call, placing } = useCallActions();
  const role = portal.key === 'ceo' ? 'ceo' : 'call_agent';
  const me = useAuth().session?.staff.id ?? null;
  const { header: h, contact: c } = p;
  // The server's rule: only the account agent, their Team Lead and management edit a business.
  const canEdit = role === 'ceo' || c.accountAgent?.id === me;
  const browserCall = portal.screens.some((s) => s.id === 'CA05-OnCall');
  const blocked = agent?.callBlocked ?? (c.doNotCall ? 'Marked do-not-call' : null);
  const placeCall = (extraNumberId?: string) =>
    call({ ...(agent?.call ?? { subjectType: 'business' as const, subjectId: h.id, purpose: 'general', relatedType: null, relatedId: null }), ...(extraNumberId ? { extraNumberId } : {}) });
  // 30 Nov: a business is called through its contact person ("Call Murugan").
  const callWords = `☎ Call${c.personName ? ` ${c.personName.split(/\s+/)[0]}` : ''}`;
  const goTo = (anchor: string) => document.getElementById(anchor)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });

  const actions = (
    <>
      <NoAnswerNote subjectId={h.id} />
      {browserCall ? (
        <button type="button" className="b pr" data-testid="person-call" disabled={Boolean(blocked) || placing} onClick={() => placeCall()}>{callWords}</button>
      ) : (
        <ActionButton
          label={callWords}
          variant="primary"
          title={`Call ${c.personName ?? h.name}`}
          description="Your phone rings first, then the contact person. The call is recorded."
          confirmLabel="Call now"
          disabled={Boolean(blocked)}
          run={() => api.post('/calls', { subjectType: 'business', subjectId: h.id, purpose: 'general' })}
          success="Calling through the calling system"
        />
      )}
      <StartWhatsAppButton kind="business" id={h.id} label="WhatsApp" />
      {canEdit && (
        <button type="button" className={`b${editing ? ' pr' : ''}`} aria-pressed={editing} onClick={() => setEditing((v) => !v)}>✎ Edit details</button>
      )}
      <Menu profile={p} role={role} />
      {blocked && <p className="s red" role="status" style={{ flexBasis: '100%', textAlign: 'right' }}>{blocked}</p>}
    </>
  );

  const doNowItem = (d: DoNow, i: number) => {
    const anchor = d.code === 'resend_agreement' || d.code === 'send_first_fee' || d.code === 'resend_first_fee' ? 'money' : 'vacancies';
    const chat = d.code === 'reply_to_chat' && portal.screens.some((s) => s.id === 'CA18-WhatsApp');
    const cls = `todo${d.level === 'now' ? ' urgent' : ''}`;
    const text = `${doNowText(d)} →`;
    if (chat) return <Link key={i} className={cls} to={to('CA18-WhatsApp')}>{text}</Link>;
    return <button key={i} type="button" className={cls} onClick={() => (d.code === 'assign_account_agent' ? goTo('top') : goTo(anchor))}>{text}</button>;
  };

  return (
    <div className="pf1" id="top" data-testid="business-profile">
      {agent?.banners}
      <TopCard
        profile={p}
        editing={editing}
        onEdit={setEditing}
        actions={actions}
        onNumbers={() => setNumbers(true)}
        footer={p.doNow.length > 0 ? <div className="donow" data-testid="do-now"><b>Do now</b>{p.doNow.map(doNowItem)}</div> : null}
      />
      <LinksSection profile={p} role={role} />
      <Vacancies profile={p} />
      <div className="halves">
        <Placed profile={p} />
        <ChecksBox profile={p} role={role} />
      </div>
      {role === 'ceo' && <BypassChargesCard businessId={h.id} />}
      <TimelineBox kind="businesses" id={h.id} />
      <Modal open={numbers} onClose={() => setNumbers(false)} title="Other numbers" width={640}>
        {numbers && <ExtraNumbersSection subjectType="business" subjectId={h.id} canEdit callBlocked={blocked} onCall={browserCall ? placeCall : undefined} />}
      </Modal>
    </div>
  );
}

/** The ⋯ menu. Its buttons stay mounted while it is shut, so an open dialog is never lost. */
function Menu({ profile: p, role }: { profile: Profile; role: 'ceo' | 'call_agent' }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), menu);
  const portal = usePortal();
  const to = useScreenPath();
  const toast = useToast();
  const { header: h, contact: c } = p;
  const signInHelp = portal.screens.some((s) => s.id === 'App-SignInHelp') ? signInHelpState(c.phone) : null;
  const ceo = role === 'ceo';
  const openAgreement = async () => {
    try {
      const html = await api.get<string>(`/businesses/${h.id}/agreement`);
      const w = window.open('', '_blank');
      if (!w) return toast.error('Allow pop-ups for this site to open the agreement.');
      w.document.write(typeof html === 'string' ? html : JSON.stringify(html));
      w.document.close();
      w.focus();
      w.print();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the agreement');
    }
  };
  return (
    <div className="menu" ref={menu}>
      <button type="button" className="b" aria-label="More actions" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)}>⋯</button>
      <div className="menu-list" hidden={!open} style={open ? undefined : { display: 'none' }}>
        {ceo && <AssignButton kind="business" id={h.id} name={h.name} label="Assign account agent" />}
        {ceo && (
          <ActionButton
            label="Ask field team to visit"
            title="Ask a field agent to visit"
            run={() => api.post(`/businesses/${h.id}/visit-assignments`, { purpose: 'verification' })}
            success="Visit requested"
          />
        )}
        {ceo && (
          <ActionButton
            label="Change wage zone"
            title="Change the minimum wage zone"
            description="Vacancies of this business are checked against this zone's legal minimum wage. The change is recorded in the history."
            choice={{ label: 'Zone', options: [1, 2, 3].map((z) => ({ value: String(z), label: `Zone ${z}` })), initial: String(p.about.minimumWageZone) }}
            reason
            run={({ choice, reason }) => api.patch(`/businesses/${h.id}/minimum-wage-zone`, { zone: Number(choice), reason })}
            success="Minimum wage zone changed"
          />
        )}
        {ceo && p.agreement && <Button onClick={() => void openAgreement()}>Signed agreement (PDF)</Button>}
        {signInHelp && <Link className="btn bs lb-btn" to={to('App-SignInHelp')} state={signInHelp}>App sign-in help</Link>}
        {ceo && (h.paused ? (
          <ActionButton label="Unpause business" title="Unpause the business" reason run={({ reason }) => api.post(`/businesses/${h.id}/unpause`, { reason })} success="Business unpaused" />
        ) : (
          <ActionButton label="Pause business" variant="danger" title="Pause the business" description="No matching and no new meetings until it is unpaused." reason run={({ reason }) => api.post(`/businesses/${h.id}/pause`, { reason })} success="Business paused" />
        ))}
        {ceo && <SuspendButtons businessId={h.id} suspended={h.suspended} />}
        {ceo && <BanButton subjectType="business" subjectId={h.id} name={h.name} />}
        <DeleteProfileButton kind="business" id={h.id} code={h.code} />
      </div>
    </div>
  );
}
