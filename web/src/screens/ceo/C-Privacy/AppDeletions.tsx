import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { api } from '../../../lib/api/client';
import { formatDateIST } from '../../../lib/format/date';
import { cleanMobileInput, formatMobile } from '../../../lib/format/phone';
import { ActionButton } from '../_kit/actions';

/** One "Delete my account" request from the app (GET /data-requests/app-deletions). */
export interface AppDeletionRow {
  id: string;
  status: string;
  askedAt: string;
  ageDays: number;
  reason: string | null;
  proof: string;
  atRequest: { guaranteeRunning: boolean; refundOwed: boolean; refundLossAcknowledged: boolean };
  /** Null when the server could not work it out. */
  now: { guaranteeRunning: boolean; refundOwed: boolean } | null;
  account: { id: string; name: string | null; phone: string | null };
  profiles: { id: string; kind: 'job_seeker' | 'business' | 'referral'; role: string; code: string; name: string; erasedAt: string | null; blockers: string[] }[];
  dataRequests: { id: string; code: string; status: string }[];
  handledBy: { id: string; name: string | null } | null;
  canErase: boolean;
  doneBlockers: string[];
}
export interface AppDeletionList {
  summary: { open: number; waiting: number; inProgress: number };
  rows: AppDeletionRow[];
}

const KIND: Record<AppDeletionRow['profiles'][number]['kind'], string> = { job_seeker: 'Job seeker', business: 'Business', referral: 'Referral partner' };
const path = '/data-requests/app-deletions';
export const appDeletionsKey = ['data-requests', 'app-deletions'] as const;

function ageText(days: number): string {
  if (days === 0) return 'Today';
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** Why the next step is not possible yet; the same words the server refuses with. */
function waitingFor(row: AppDeletionRow): string[] {
  if (row.status === 'requested') return row.profiles.flatMap((p) => p.blockers);
  const blockers = row.profiles.flatMap((p) => p.blockers);
  return blockers.length || row.canErase ? blockers : row.doneBlockers;
}

/**
 * Delete-my-account requests from the Laboura app (C-Privacy, CEO only): start (logs it in the
 * register below), erase the person's records, then close as done, or refuse with a note. The server
 * decides what is possible; nothing is deleted by itself.
 */
export function AppDeletionsCard() {
  const list = useQuery({ queryKey: appDeletionsKey, queryFn: () => api.get<AppDeletionList>(path) });
  const d = list.data;
  return (
    <Card title="Delete my account requests from the app">
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : d && !d.rows.length ? (
        <p className="ceo-sub">Nobody is waiting for their account to be deleted.</p>
      ) : (
        <div className="scrollx">
          <table aria-label="Delete my account requests">
            <thead>
              <tr>
                <th>Asked</th>
                <th>Who</th>
                <th>Request</th>
                <th>Refund</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {d?.rows.map((r) => (
                <DeletionRow key={r.id} row={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="ceo-sub" style={{ marginTop: 10 }}>
        Start, erase, then close. Erasing cannot be undone. Payments, invoices, refunds and payouts are kept, as the law requires.
      </p>
    </Card>
  );
}

function DeletionRow({ row: r }: { row: AppDeletionRow }) {
  const who = r.profiles.map((p) => p.code).join(', ') || 'this app account';
  const waiting = waitingFor(r);
  const erasedAny = r.profiles.some((p) => p.erasedAt);
  return (
    <tr data-testid={`app-deletion-${r.id}`}>
      <td>
        {formatDateIST(r.askedAt)}
        <div className="ceo-cell-sub">{ageText(r.ageDays)}</div>
      </td>
      <td>
        {r.profiles.map((p) => (
          <div key={p.id}>
            <span className="code">{p.code}</span> {p.name}
            <div className="ceo-cell-sub">
              {KIND[p.kind]}
              {p.erasedAt ? ' · erased' : ''}
            </div>
          </div>
        ))}
        {!r.profiles.length ? <div>{r.account.name ?? 'No profile yet'}</div> : null}
        {r.account.phone ? <div className="ceo-cell-sub">{formatMobile(cleanMobileInput(r.account.phone))}</div> : null}
      </td>
      <td>
        Delete my account
        {r.reason ? <div className="ceo-cell-sub">{r.reason}</div> : null}
        {r.dataRequests.length ? <div className="ceo-cell-sub">{r.dataRequests.map((x) => x.code).join(', ')}</div> : null}
      </td>
      <td>
        {r.now?.refundOwed ? <StatusPill tone="crit">Refund owed</StatusPill> : null}
        {r.now?.guaranteeRunning ? <StatusPill tone="warn">Guarantee running</StatusPill> : null}
        {r.now && !r.now.refundOwed && !r.now.guaranteeRunning ? 'Nothing owed' : null}
        {!r.now ? 'Not known' : null}
        {r.atRequest.refundLossAcknowledged ? <div className="ceo-cell-sub">{r.atRequest.guaranteeRunning ? 'Accepted that deleting ends the refund' : 'Told the refund is paid first'}</div> : null}
      </td>
      <td>
        {r.status === 'requested' ? <StatusPill tone="muted">Waiting</StatusPill> : <StatusPill tone="info">In progress</StatusPill>}
        {r.handledBy?.name ? <div className="ceo-cell-sub">{r.handledBy.name}</div> : null}
        {waiting.map((text) => (
          <div key={text} className="ceo-cell-sub">
            {text}
          </div>
        ))}
      </td>
      <td>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {r.status === 'requested' ? (
            <ActionButton
              label="Start"
              title="Start this deletion"
              description={`Logs a data request for ${who}. After this the person can no longer cancel in the app.`}
              confirmLabel="Start"
              run={() => api.post(`${path}/${r.id}/start`)}
              success="Started"
            />
          ) : (
            <>
              {r.canErase ? (
                <ActionButton
                  label="Erase records"
                  variant="danger"
                  title={`Erase ${who}`}
                  description="The name, numbers, photos, ID details and payout details are removed for good. This cannot be undone. Payments and invoices are kept."
                  confirmLabel="Erase for good"
                  run={() => api.post(`${path}/${r.id}/erase`)}
                  success="Records erased"
                />
              ) : null}
              {!r.doneBlockers.length ? (
                <ActionButton
                  label="Close as done"
                  variant="success"
                  title="Close as done"
                  description="The app account is closed: the person is signed out everywhere and the number can sign up again as a new person."
                  reason={{ label: 'What was done', required: true }}
                  confirmLabel="Close the account"
                  run={({ reason }) => api.post(`${path}/${r.id}/close`, { outcome: 'done', outcomeNote: reason })}
                  success="Account closed"
                />
              ) : null}
              {!erasedAny ? (
                <ActionButton
                  label="Refuse"
                  title="Refuse this deletion"
                  description="Nothing is deleted and the account works again. The app does not tell the person, so call them."
                  reason={{ label: 'Why it is refused', required: true }}
                  confirmLabel="Refuse"
                  run={({ reason }) => api.post(`${path}/${r.id}/close`, { outcome: 'refused', outcomeNote: reason })}
                  success="Refused"
                />
              ) : null}
            </>
          )}
        </div>
      </td>
    </tr>
  );
}
