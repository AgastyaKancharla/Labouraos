import { Link } from 'react-router-dom';
import { LinkTabs } from '../../../components/Tabs';
import { api } from '../../../lib/api/client';
import { useEmbedded } from '../../../components/TopBar';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../../ceo/_kit/actions';
import { CLAIM_REJECTION_CHOICE, CLAIM_REJECTION_HELP } from '../../ceo/_kit/claims';
import { roleLabel } from '../../ceo/_kit/format';
import type { RequestView } from './api';
import { firstName } from './api';
import { LeaveApproveButton, unpaidLine } from './leaveDecision';
import './tl.css';

/** "Waiting for you (6) | Decided" — the two Requests tabs. */
export function RequestTabs({ waiting }: { waiting?: number }) {
  const to = useScreenPath();
  // Inside the Approvals page (21 Dec 2026) "Requests" and "Decided" are tabs of that page.
  if (useEmbedded()) return null;
  return (
    <LinkTabs
      label="Requests"
      items={[
        { to: to('T-Requests'), label: `Waiting for you${waiting === undefined ? '' : ` (${waiting})`}`, end: true },
        { to: to('T-Decided'), label: 'Decided' },
      ]}
    />
  );
}

/** Who: the person (or the job seeker / placement) and a small line under it. */
export function RequestWho({ request }: { request: RequestView }) {
  if (request.about && request.about.type !== 'staff') {
    const sub =
      request.kind === 'hit_removal'
        ? `Hit recorded by ${String(request.details.hitRecordedBy ?? 'the phone system')}`
        : request.kind === 'claim'
          ? `Account agent ${request.person?.name ?? '—'}`
          : '';
    return (
      <div>
        <div className="tl-strong">
          {request.about.code} · {request.about.name}
        </div>
        <div className="tl-sub">{sub}</div>
      </div>
    );
  }
  return (
    <div>
      <div className="tl-strong">{request.person?.name ?? '—'}</div>
      <div className="tl-sub">{roleLabel(request.person?.role)}</div>
    </div>
  );
}

export function RequestWants({ request }: { request: RequestView }) {
  return (
    <div>
      <div className="tl-strong">{request.title}</div>
      <div className="tl-sub">
        {request.summary}
        {request.reason && request.kind !== 'hit_removal' && request.kind !== 'claim' ? ` · ${request.reason}` : ''}
      </div>
    </div>
  );
}

/** Approve · Reject (reason needed) · Send to Manager (note needed), each with a confirm step. */
export function RequestActions({ request, managerName, compact }: { request: RequestView; managerName?: string; compact?: boolean }) {
  const to = useScreenPath();
  if (!request.canDecide) return null;
  const who = request.about && request.about.type !== 'staff' ? `${request.about.code}` : (request.person?.name ?? '');
  return (
    <div className="tl-actions">
      {request.kind === 'leave' ? (
        // 5 Dec (S-5): the same hand-over choice as the one-request screen.
        <LeaveApproveButton request={request} />
      ) : (
        <ActionButton
          label="Approve"
          variant="success"
          title={`Approve: ${request.title.toLowerCase()} · ${who}`}
          description={approveDescription(request)}
          reason={{ label: 'Note (optional)', required: false }}
          confirmLabel="Approve"
          run={({ reason }) => api.post(`/requests/${request.ref}/decide`, { decision: 'approved', reason: reason || undefined })}
          success="Approved · the request is closed for everyone"
        />
      )}
      <ActionButton
        label="Reject"
        variant="danger"
        title={`Reject: ${request.title.toLowerCase()} · ${who}`}
        description={request.kind === 'claim' ? CLAIM_REJECTION_HELP : 'Say why — they see it with the decision.'}
        reason
        choice={request.kind === 'claim' ? CLAIM_REJECTION_CHOICE : undefined}
        confirmLabel="Reject"
        run={({ reason, choice }) => api.post(`/requests/${request.ref}/decide`, { decision: 'rejected', reason, ...(request.kind === 'claim' ? { rejectionCode: choice } : {}) })}
        success="Rejected"
      />
      {request.canForward && (
        <ActionButton
          label="Send to Manager"
          title={`Send to ${managerName ? `${managerName} (Manager)` : 'the Manager'}`}
          description="It moves to the Manager's list with your note."
          reason={{ label: 'Note for the Manager', required: true }}
          confirmLabel="Send"
          run={({ reason }) => api.post(`/requests/${request.ref}/forward`, { note: reason })}
          success="Sent to the Manager"
        />
      )}
      {!compact && (request.kind === 'leave' || request.kind === 'correction' || request.kind.includes('_')) && (
        <Link to={to('T-Req-Sneha', { id: request.ref })} className="tl-open">
          Open
        </Link>
      )}
    </div>
  );
}

/** 29 Nov: the approve box says when leave goes beyond the balance and is unpaid. */
export function approveDescription(request: RequestView): string {
  const unpaid = unpaidLine(request);
  return unpaid ? `${request.summary} · ${unpaid}` : request.summary;
}

/** The plain line under "You can decide" / "Waiting 26 h — now also with Priya". */
export function requestNote(request: RequestView, managerName: string | undefined, waited: string): string {
  const mgr = managerName ? `${firstName(managerName)} (Manager)` : 'the Manager';
  if (request.kind === 'claim') return `Decide within 48 hours · ${String(request.details.hoursLeft ?? '')} h left`;
  if (request.withTeamLead && request.withManager) return `Waiting ${waited} — now also with ${mgr}. Whoever decides first closes it for both`;
  if (request.kind === 'leave' && request.details.leaveKind === 'casual') {
    const taken = Number(request.details.casualDaysTakenThisMonth ?? 0) + Number(request.details.casualDaysPendingThisMonth ?? 0) + Number(request.details.days ?? 0);
    return `You can decide: ${taken} of 3 planned days this month with this`;
  }
  if (request.kind === 'device') return "Agents' devices are approved by you";
  if (request.kind === 'hit_removal') return `You can decide · ${request.alert ?? ''}`;
  return 'You can decide';
}

/** Average hours from asking to the caller's own decision, or null when they decided none. */
export function averageAnswerHours(rows: RequestView[], me: string | undefined): number | null {
  const mine = rows.filter((r) => r.decided?.by?.id === me && r.decided?.at);
  if (!mine.length) return null;
  return Math.round(mine.reduce((sum, r) => sum + (new Date(r.decided!.at).getTime() - new Date(r.createdAt).getTime()), 0) / mine.length / 3600000);
}
