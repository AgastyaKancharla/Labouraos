import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { api } from '../../../lib/api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { CopyLinkButton } from '../../call-agent/_lib/CopyLinkButton';
import { StartWhatsAppButton } from '../../call-agent/_lib/StartWhatsApp';
import { useCallActions } from '../../call-agent/_lib/useCallActions';
import { NoAnswerNote } from '../../../phone/NoAnswerNote';
import { useNumberChoice } from '../NumberPicker';
import { MATCH_PURPOSE, MATCH_RELATED, writePlace } from './match-call';
import type { Badge } from './fit';

/** What this login can do on the desk. The server checks every one of these again. */
export function useDeskRole() {
  const portal = usePortal();
  const role = useAuth().session?.staff.role;
  return {
    role,
    /** A Manager sees words only. */
    showPay: role !== 'manager',
    canCall: portal.screens.some((s) => s.id === 'CA05-OnCall'),
    canChat: portal.screens.some((s) => s.id === 'CA18-WhatsApp'),
    callAgent: portal.key === 'call-agent',
    senior: role === 'ceo' || role === 'team_lead' || role === 'manager',
  };
}

export function useRecordLinks() {
  const to = useScreenPath();
  const portal = usePortal();
  return {
    seeker: (code: string) => to('PP-Person', { id: code }),
    business: (code: string) => (portal.key === 'call-agent' ? to('PP-Business', { id: code }) : to('C-Business', { id: code })),
  };
}

export function Badges({ list }: { list: Badge[] }) {
  return (
    <div className="md-badges">
      {list.map((b) => (
        <span key={b.key} className={`md-pill md-${b.tone}`} title={b.hint ? `Say: ${b.hint}` : undefined}>{b.text}</span>
      ))}
    </div>
  );
}

export function Hints({ list }: { list: Badge[] }) {
  const hints = list.filter((b) => b.hint);
  if (hints.length === 0) return null;
  return (
    <ul className="md-hints" aria-label="What to say">
      {hints.map((b) => (
        <li key={b.key}>💬 Say: {b.hint}</li>
      ))}
    </ul>
  );
}

/**
 * Call from the desk: the SAME call page as everywhere; `match_call` makes its outcome box ask the job questions.
 * Without a `relatedId` it is an ordinary call (interview day, no-show routine): no job questions.
 */
export function MatchCallButton({ subjectType, subjectId, relatedId, label, primary = true, place, note = true }: {
  subjectType: 'job_seeker' | 'business';
  subjectId: string;
  relatedId?: string;
  label: string;
  primary?: boolean;
  place?: Parameters<typeof writePlace>[0];
  /** False where the card shows the "No answer" line itself (its button row does not wrap). */
  note?: boolean;
}) {
  const { canCall } = useDeskRole();
  const { call, placing } = useCallActions();
  const number = useNumberChoice(subjectType, subjectId, 'call', canCall);
  if (!canCall) return null;
  return (
    <>
      {number.picker}
      <button
        type="button"
        className={`btn ${primary ? 'bp' : 'bs'}`}
        disabled={placing}
        onClick={() => {
          if (place) writePlace(place);
          call({ subjectType, subjectId, ...(relatedId ? { purpose: MATCH_PURPOSE, relatedType: MATCH_RELATED, relatedId } : { purpose: 'general' }), ...(number.extraNumberId ? { extraNumberId: number.extraNumberId } : {}) });
        }}
      >
        ☎ {label}
      </button>
      {note && <NoAnswerNote subjectId={subjectId} />}
    </>
  );
}

export function Chat({ kind, id, label = '💬 WhatsApp' }: { kind: 'job_seeker' | 'business'; id: string; label?: string }) {
  const { canChat } = useDeskRole();
  return canChat ? <StartWhatsAppButton kind={kind} id={id} label={label} /> : null;
}

/** Every Send has its Copy beside it (owner rule: Meta may block a template message). */
export function SendFee({ jobSeekerId, paid99 = false, short = false }: { jobSeekerId: string; paid99?: boolean; short?: boolean }) {
  const { showPay } = useDeskRole();
  const balance = paid99;
  const label = balance ? (showPay ? '₹400 link' : 'Balance fee link') : showPay ? '₹99 link' : 'Fee link';
  return (
    <span className="md-send" data-testid="send-group">
      <SendLinkButtons
        label={short ? undefined : label}
        sendText={short ? (showPay ? `Send ${balance ? '₹400' : '₹99'}` : 'Send fee link') : undefined}
        testId={`md-send-${balance ? 'balance' : 'fee'}-${jobSeekerId}`}
        memoryKey={`md-${balance ? 'balance' : 'first_payment'}:${jobSeekerId}`}
        run={(channel) =>
          balance ? api.post('/two-part-fee/balance-link', { jobSeekerId, channel }) : api.post('/consent/links', { jobSeekerId, channel, kind: 'first_payment' })}
      />
      <CopyLinkButton quiet text={short ? 'Copy' : undefined} {...(balance ? { copyPath: '/two-part-fee/balance-link/copy', copyBody: { jobSeekerId } } : { copyPath: '/consent/links/copy', copyBody: { jobSeekerId, kind: 'first_payment' } })} />
    </span>
  );
}

export function SendBusiness({ businessId, signed, paid499, planKey }: { businessId: string; signed: boolean; paid499: boolean; planKey: string | null }) {
  const { showPay, role } = useDeskRole();
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['matches'] });
  const base = `/businesses/${encodeURIComponent(businessId)}`;
  const ask499 = !paid499 && planKey !== 'full_at_selection' && role !== 'manager';
  return (
    <>
      {!signed && (
        <span className="md-send" data-testid="send-group">
          <SendLinkButtons label="Agreement" memoryKey={`md-agreement:${businessId}`} run={(channel) => api.post(`${base}/agreement-links`, { channel })} onSent={refresh} />
          <CopyLinkButton quiet copyPath={`/businesses/${encodeURIComponent(businessId)}/journey/copy`} />
        </span>
      )}
      {ask499 && (
        <span className="md-send" data-testid="send-group">
          <SendLinkButtons label={showPay ? '₹499' : 'First-hire fee'} memoryKey={`md-499:${businessId}`} run={(channel) => api.post(`${base}/first-hire/payment-request`, { channel })} onSent={refresh} />
          <CopyLinkButton quiet copyPath={`${base}/first-hire/payment-request/copy`} />
        </span>
      )}
    </>
  );
}

/** The buttons for one job seeker, in one row: Call, WhatsApp, the fee link (and the balance link once that switch is on). */
export function SeekerActions({ p, tradeKey, twoPartFee, place }: {
  p: { id: string; paid99: boolean; call: { calledToday: boolean }; consent?: 'done' | 'not_done' | 'withdrawn' };
  tradeKey: string;
  twoPartFee?: boolean;
  place: Parameters<typeof writePlace>[0];
}) {
  const consent = p.consent ?? 'done';
  return (
    <>
      {/* Without consent it is a general call (the server makes it the consent call), so no job questions after it. */}
      {consent !== 'withdrawn' && <MatchCallButton subjectType="job_seeker" subjectId={p.id} relatedId={consent === 'done' ? tradeKey : undefined} label="Call" primary={!p.call.calledToday} place={place} note={false} />}
      <Chat kind="job_seeker" id={p.id} label="💬 Chat" />
      {consent === 'not_done' && <SendRegistration jobSeekerId={p.id} />}
      {consent === 'done' && !p.paid99 && <SendFee short jobSeekerId={p.id} />}
      {consent === 'done' && p.paid99 && twoPartFee && <SendFee short jobSeekerId={p.id} paid99 />}
    </>
  );
}

export function SendRegistration({ jobSeekerId }: { jobSeekerId: string }) {
  return (
    <span className="md-send" data-testid="send-group">
      <SendLinkButtons sendText="Send form" memoryKey={`md-registration:${jobSeekerId}`} run={(channel) => api.post('/consent/links', { jobSeekerId, channel, kind: 'registration' })} />
      <CopyLinkButton quiet text="Copy" copyPath="/consent/links/copy" copyBody={{ jobSeekerId, kind: 'registration' }} />
    </span>
  );
}

/** "Open" / "Hide" around something heavy, so a list of cards stays light. */
export function Toggle({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn bs" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{label}</button>
      {open && <div className="md-full">{children}</div>}
    </>
  );
}

export function ProfileLink({ to, label }: { to: string; label: string }) {
  return <Link className="btn bs lb-btn" to={to}>{label}</Link>;
}
