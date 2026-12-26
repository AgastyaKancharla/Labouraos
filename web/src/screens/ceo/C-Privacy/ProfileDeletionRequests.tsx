import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { deletionRequestsKey, deletionRequestsPath, type DeletionRequestList, type DeletionRequestRow } from '../../../components/DeleteProfile/api';
import { api } from '../../../lib/api/client';
import { formatDateIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { Link } from 'react-router-dom';
import { ActionButton } from '../_kit/actions';

const KIND: Record<DeletionRequestRow['kind'], string> = { job_seeker: 'Job seeker', business: 'Business' };
const ROLE: Record<string, string> = { call_agent: 'Call agent', field_agent: 'Field agent', team_lead: 'Team Lead' };

function ageText(days: number): string {
  if (days === 0) return 'Today';
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * "Ask to delete" requests from call agents, field agents and Team Leads (owner, 26 Dec 2026), beside the app's
 * delete-my-account requests. The CEO approves (the server checks everything that could stand in the way again, then
 * runs the same erase as the Delete profile button) or declines with a reason. Codes only: no name or number is shown.
 */
export function ProfileDeletionRequestsCard() {
  const to = useScreenPath();
  const list = useQuery({ queryKey: deletionRequestsKey, queryFn: () => api.get<DeletionRequestList>(deletionRequestsPath) });
  const d = list.data;
  return (
    <Card title="Ask to delete requests from the team">
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : d && !d.rows.length ? (
        <p className="ceo-sub">Nobody has asked to delete a profile.</p>
      ) : (
        <div className="scrollx">
          <table aria-label="Ask to delete requests">
            <thead>
              <tr>
                <th>Asked</th>
                <th>Profile</th>
                <th>Why</th>
                <th>Asked by</th>
                <th>Can it be deleted?</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {d?.rows.map((r) => (
                <tr key={r.id} data-testid={`delete-request-${r.id}`}>
                  <td>
                    {formatDateIST(r.askedAt)}
                    <div className="ceo-cell-sub">{ageText(r.ageDays)}</div>
                  </td>
                  <td>
                    <Link className="code" to={to(r.kind === 'job_seeker' ? 'PP-Person' : 'PP-Business', { id: r.code })}>{r.code}</Link>
                    <div className="ceo-cell-sub">{KIND[r.kind]}</div>
                  </td>
                  <td>
                    {r.reasonLabel}
                    {r.note ? <div className="ceo-cell-sub">{r.note}</div> : null}
                  </td>
                  <td>
                    {r.requestedBy.name ?? '—'}
                    <div className="ceo-cell-sub">{ROLE[r.requestedBy.role] ?? r.requestedBy.role}</div>
                  </td>
                  <td>
                    {r.erased ? (
                      <StatusPill tone="muted">Already deleted</StatusPill>
                    ) : r.blockers.length ? (
                      <>
                        <StatusPill tone="warn">Not yet</StatusPill>
                        {r.blockers.map((b) => (
                          <div key={b.code} className="ceo-cell-sub">{b.text}</div>
                        ))}
                      </>
                    ) : (
                      <StatusPill tone="good">Yes</StatusPill>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <ActionButton
                        label="Approve"
                        variant="danger"
                        title={`Delete ${r.code}`}
                        description={`This removes the name, phone numbers, photo and ID details of ${r.code} for ever. Payments and invoices stay. It cannot be undone.`}
                        confirmLabel="Delete for good"
                        disabled={!r.erased && r.blockers.length > 0}
                        run={() => api.post(`${deletionRequestsPath}/${r.id}/approve`)}
                        success={`${r.code} is deleted. Payments and invoices stay.`}
                      />
                      <ActionButton
                        label="Decline"
                        title={`Decline deleting ${r.code}`}
                        description="Nothing is deleted. Say why, so the person who asked knows."
                        reason={{ label: 'Why it is declined', required: true }}
                        confirmLabel="Decline"
                        run={({ reason }) => api.post(`${deletionRequestsPath}/${r.id}/decline`, { note: reason })}
                        success="Declined"
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="ceo-sub" style={{ marginTop: 10 }}>
        Only the CEO deletes. A profile with money pending, a refund owed, a refund guarantee running, a live placement, an open interview or vacancy, an open claim or a bypass flag is not deleted. Payments and invoices always stay.
      </p>
    </Card>
  );
}
