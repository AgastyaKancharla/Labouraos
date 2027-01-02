import { useBusinessCheckRequired } from '../../../lib/api/serverFeatures';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { ErrorState, EmptyState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { OTHER_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../_kit/actions';
import { humanize } from '../_kit/kit';
import { BusinessTabs } from '../_kit/tabs';
import { CeoOverrideApprove } from '../_kit/ceoOverride';

/** Businesses waiting — design C-Biz-Pending.dc.html: leads to visit, agreements to sign, Team Lead reviews. */
interface Row {
  id: string;
  code: string;
  name: string;
  area: string | null;
  cameFrom: string;
  cameBy: string | null;
  since: string;
  waitingDays: number;
  waitingFor: 'visit' | 'agreement' | 'auto_check' | 'tl_review';
  /** 5 Dec 2026 (owner): in the check, whose check it waits for ("Waiting for the CEO's check"). */
  checkWaitingFor?: string | null;
  checkTo?: 'team_lead' | 'manager' | 'ceo' | null;
  /** 25 Nov (rev 211): households keep the visit; others are checked automatically. */
  household?: boolean;
  autoCheck?: { status: string; failed: string[]; distanceMeters: number | null } | null;
  agreementSigned: boolean;
  candidatesShown: boolean;
  assignment: { id: string; status: string; suggested: { id: string; name: string | null } | null; assigned: { id: string; name: string | null } | null } | null;
}

const WAITING = {
  visit: 'Needs a field agent’s verification visit',
  agreement: 'Agreement and owner photos not done yet',
  auto_check: 'Signed: the automatic check runs once the owner photos and proofs are in',
  tl_review: 'Left from the old Team Lead check',
};

export default function BusinessesWaiting() {
  const checkRequired = useBusinessCheckRequired();
  const to = useScreenPath();
  const query = useQuery({ queryKey: ['ceo', 'businesses-waiting'], queryFn: () => api.get<{ rows: Row[]; fieldAgents: { id: string; name: string }[] }>('/ceo/businesses/waiting') });
  const rows = query.data?.rows ?? [];
  const agents = query.data?.fieldAgents ?? [];

  const action = (r: Row) => {
    if (r.waitingFor === 'tl_review') {
      return (
        <span className="ceo-actions">
          {r.candidatesShown && <StatusPill tone="info">Candidates already shown</StatusPill>}
          <ActionButton label="Approve" variant="success" title="Approve the verification" run={() => api.post(`/businesses/${r.id}/verification/approve`, {})} success={`${r.name} is verified`} />
          {/* C2-15 (owner, 5 Dec): a check routed to the CEO can be cleared with a written reason. */}
          {r.checkTo === 'ceo' && <CeoOverrideApprove businessId={r.id} businessName={r.name} />}
          <ActionButton label="Reject" variant="danger" title="Reject the verification" reason run={({ reason }) => api.post(`/businesses/${r.id}/verification/reject`, { reason })} success={`${r.name} rejected`} />
        </span>
      );
    }
    if (r.waitingFor === 'auto_check') return <Link to={to('T-Checks')}>Open the checks</Link>;
    if (r.waitingFor === 'agreement') {
      // Rev 211: no send buttons for the CEO or a Manager; the account's agent sends the agreement link.
      return <span className="ceo-sub">Waiting for the owner to sign</span>;
    }
    return (
      <ActionButton
        label="Assign"
        variant="primary"
        title="Assign the verification visit"
        description={r.assignment?.suggested?.name ? `Suggested: ${r.assignment.suggested.name} (nearest available).` : 'Pick the field agent who visits.'}
        choice={{
          label: 'Field agent',
          options: agents.map((a) => ({ value: a.id, label: a.id === r.assignment?.suggested?.id ? `${a.name} (suggested)` : a.name })),
          initial: r.assignment?.suggested?.id ?? agents[0]?.id,
        }}
        run={async ({ choice }) => {
          const assignmentId = r.assignment?.id ?? (await api.post<{ id: string }>(`/businesses/${r.id}/visit-assignments`, { purpose: 'verification' })).id;
          return api.post(`/businesses/${r.id}/visit-assignments/${assignmentId}/assign`, { assignedStaffId: choice });
        }}
        success="Visit assigned"
      />
    );
  };

  return (
    <div className="lb-page">
      <TopBar back={{ to: to('C-Businesses'), label: 'Businesses' }} title="Businesses waiting" subtitle={checkRequired ? 'Businesses to visit, agreements to sign and Team Lead reviews.' : 'Agreements still to sign.'} />
      <BusinessTabs />
      <StatGrid>
        {checkRequired ? <StatTile counts={OTHER_COUNTS.bpVisit} label="Waiting for a shop visit" value={rows.filter((r) => r.waitingFor === 'visit').length} tone="orange" loading={query.isPending} /> : null}
        <StatTile counts={OTHER_COUNTS.bpAgreement} label="Agreement not signed yet" value={rows.filter((r) => r.waitingFor === 'agreement').length} tone="gold" loading={query.isPending} />
        {checkRequired ? <StatTile counts={OTHER_COUNTS.bpReview} label="Team Lead review" value={rows.filter((r) => r.waitingFor === 'tl_review').length} tone="royal" loading={query.isPending} /> : null}
        <StatTile counts={OTHER_COUNTS.bpOver2} label="Waiting more than 2 days" value={rows.filter((r) => r.waitingDays > 2).length} tone="red" loading={query.isPending} />
      </StatGrid>
      {query.isPending ? (
        <SkeletonCard height={220} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <Card flush>
          {rows.length === 0 ? (
            <EmptyState title={checkRequired ? 'Nothing is waiting — every business is visited and reviewed.' : 'Nothing is waiting.'} />
          ) : (
            <div className="scrollx">
              <table>
                <caption className="sr-only">Businesses waiting</caption>
                <thead>
                  <tr>
                    <th scope="col">Business</th>
                    <th scope="col">Came from</th>
                    <th scope="col">Waiting for</th>
                    <th scope="col">Who</th>
                    <th scope="col" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link to={to('C-Business', { id: r.id })} style={{ fontWeight: 600 }}>
                          {r.name}
                        </Link>
                        <div className="ceo-cell-sub">
                          {r.code}
                          {r.area ? ` · ${r.area}` : ''}
                        </div>
                      </td>
                      <td>
                        {r.cameFrom === 'in_person' ? `Registered in person${r.cameBy ? ` by ${r.cameBy}` : ''}` : `${humanize(r.cameFrom)}${r.cameBy ? ` · ${r.cameBy}` : ''}`} · {formatDateIST(r.since)}
                      </td>
                      <td>
                        {(r.waitingFor === 'tl_review' && r.checkWaitingFor) || WAITING[r.waitingFor] || humanize(r.waitingFor)}
                        {r.autoCheck?.status === 'failed' && r.autoCheck.failed.length > 0 && (
                          <div className="ceo-cell-sub" data-testid="auto-check-failed">{r.autoCheck.failed.join('; ')}</div>
                        )}
                        {r.waitingDays > 2 && (
                          <>
                            {' '}
                            <StatusPill tone="crit">{r.waitingDays} days</StatusPill>
                          </>
                        )}
                      </td>
                      <td>{r.assignment?.assigned?.name ?? (r.assignment?.suggested?.name ? `${r.assignment.suggested.name} (suggested)` : '—')}</td>
                      <td>{action(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="ceo-note" style={{ padding: '10px 16px' }}>
            {checkRequired
              ? 'No candidate is shown until the business is verified: automatically after the agreement (owner photos, 2 proofs, location), or by a field agent’s visit at the shop (GPS, live photos) with the signed agreement. There is no Team Lead check any more (owner, 18 Dec 2026).'
              : 'Nobody checks a business (owner, 27 Dec 2026). Candidates are shown once the owner signs the agreement; only businesses still to sign are listed here.'}
          </div>
        </Card>
      )}
    </div>
  );
}
