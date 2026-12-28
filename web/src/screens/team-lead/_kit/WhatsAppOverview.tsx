import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { SkeletonCard } from '../../../components/Skeleton';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST } from '../../../lib/format/date';
import { isApiError } from '../../../lib/api/errors';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/** GET /whatsapp/overview: the Team Lead's team and the unassigned ones (a Manager: their teams; the CEO: all). */
export interface WhatsAppOverviewData {
  open: number;
  waiting: number;
  waitingOver15: number;
  unassigned: number;
  closedLast24h: number;
  referralLeadsOpen: number;
  referralLeadsUnassigned: number;
  onShift: number;
  /** Items the owner's shift left untouched for 2 working hours (#325). They never move by themselves; the Team Lead hands them over. */
  waitingTooLong?: number;
  /** Inbox v2 (18 Dec 2026): chats that came from a Meta ad today. */
  adsToday?: number;
  agents: Array<{
    id: string; code: string; name: string; onShift: boolean; open: number; waiting: number;
    /** Minutes from the person's first message to the agent's first reply, average of today's chats. */
    firstReplyMinutesToday?: number | null;
    waitingItems?: Array<{ kind: 'conversation' | 'referral_lead'; id: string; name: string; waitingSince: string; waitingTooLongAt: string | null }>;
  }>;
  waitingList: Array<{ id: string; name: string; waitingWorkMinutes: number; waitingSince: string; assignedTo: { id: string; code: string; name: string } | null }>;
}

/**
 * WhatsApp at a glance for the Team Lead (Master Guide rev 202, 21 Nov): what
 * waits and for how long (working minutes, counted only while someone is on
 * shift), who has it, and a one-tap hand-over to a teammate. The bell rings
 * after 15 working minutes; the Manager hears after 2 hours.
 */
export function WhatsAppOverview() {
  const toast = useToast();
  const client = useQueryClient();
  const data = useQuery({
    queryKey: ['whatsapp', 'overview'],
    queryFn: () => api.get<WhatsAppOverviewData>('/whatsapp/overview'),
    refetchInterval: 30_000,
  });
  const [pick, setPick] = useState<Record<string, string>>({});
  const assign = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string }) => api.post(`/whatsapp/conversations/${encodeURIComponent(id)}/assign`, { staffId }),
    onSuccess: () => {
      toast.success('Handed over');
      void client.invalidateQueries({ queryKey: ['whatsapp'] });
    },
    onError: (e) => toast.error(isApiError(e) ? e.message : 'Something went wrong. Try again.'),
  });
  const assignLead = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string }) => api.post(`/referral-leads/${encodeURIComponent(id)}/assign`, { staffId }),
    onSuccess: () => {
      toast.success('Handed over');
      void client.invalidateQueries({ queryKey: ['whatsapp'] });
    },
    onError: (e) => toast.error(isApiError(e) ? e.message : 'Something went wrong. Try again.'),
  });
  const d = data.data;
  // "Waiting too long": the owner's shift left it untouched for 2 working hours (#325). Oldest first.
  const tooLong = (d?.agents ?? [])
    .flatMap((a) => (a.waitingItems ?? []).filter((i) => i.waitingTooLongAt).map((i) => ({ ...i, owner: a })))
    .sort((x, y) => x.waitingSince.localeCompare(y.waitingSince));
  return (
    <Card icon="callCenter" tone="good" title="WhatsApp" aside={d ? <span className="tl-sub">{d.onShift} on shift · {d.closedLast24h} closed in 24 h</span> : undefined}>
      {data.error && <ErrorState error={data.error} compact onRetry={() => void data.refetch()} />}
      {!d && !data.error && <SkeletonCard />}
      {d && (
        <>
          <div className="lb-ca-actions" style={{ marginBottom: 10 }}>
            <StatusPill tone="muted">{d.open} open</StatusPill>
            <StatusPill tone={d.waiting > 0 ? 'warn' : 'good'}>{d.waiting} waiting for a reply</StatusPill>
            {d.waitingOver15 > 0 && <StatusPill tone="danger">{d.waitingOver15} over 15 min</StatusPill>}
            {tooLong.length > 0 && <StatusPill tone="danger">{tooLong.length} waiting too long (2 hours)</StatusPill>}
            {d.unassigned > 0 && <StatusPill tone="danger">{d.unassigned} not assigned</StatusPill>}
            {d.adsToday !== undefined && <StatusPill tone="muted">{d.adsToday} from ads today</StatusPill>}
            <StatusPill tone="muted">{d.referralLeadsOpen} partner leads open{d.referralLeadsUnassigned ? ` (${d.referralLeadsUnassigned} not assigned)` : ''}</StatusPill>
          </div>
          {d.agents.some((a) => a.firstReplyMinutesToday != null) && (
            <div className="scrollx" style={{ marginBottom: 12 }} data-testid="first-reply-today">
              <table>
                <caption className="sr-only">Average first reply time today, per call agent</caption>
                <thead>
                  <tr>
                    <th>Call agent</th>
                    <th>First reply today</th>
                  </tr>
                </thead>
                <tbody>
                  {d.agents.filter((a) => a.firstReplyMinutesToday != null).map((a) => (
                    <tr key={a.id}>
                      <td>{a.name}</td>
                      <td>{a.firstReplyMinutesToday} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {tooLong.length > 0 && (
            <div className="scrollx" style={{ marginBottom: 12 }} data-testid="waiting-too-long">
              <table>
                <caption>Waiting too long: nobody touched these in 2 working hours. Give them to someone else.</caption>
                <thead>
                  <tr>
                    <th>What</th>
                    <th>Waiting since</th>
                    <th>With</th>
                    <th>Hand over</th>
                  </tr>
                </thead>
                <tbody>
                  {tooLong.map((w) => (
                    <tr key={`${w.kind}-${w.id}`}>
                      <td>{w.name} <span className="tl-sub">{w.kind === 'referral_lead' ? '(partner lead)' : '(WhatsApp)'}</span></td>
                      <td className="tl-sub">{formatDateTimeIST(w.waitingSince)}</td>
                      <td className="tl-sub">{`${w.owner.code} ${w.owner.name}`.trim()}{w.owner.onShift ? '' : ' (off shift)'}</td>
                      <td>
                        <div className="lb-ca-actions">
                          <SearchSelect aria-label={`Hand ${w.name} to`} value={pick[w.id] ?? ''} onChange={(e) => setPick((p) => ({ ...p, [w.id]: e.target.value }))}>
                            <option value="">Choose agent</option>
                            {d.agents.map((a) => (
                              <option key={a.id} value={a.id} disabled={a.id === w.owner.id}>
                                {a.name}{a.id === w.owner.id ? ' (has it now)' : a.onShift ? '' : ' (off shift)'} · {a.open} open
                              </option>
                            ))}
                          </SearchSelect>
                          <Button
                            size="compact"
                            disabled={!pick[w.id]}
                            loading={assign.isPending || assignLead.isPending}
                            onClick={() => (w.kind === 'referral_lead' ? assignLead : assign).mutate({ id: w.id, staffId: pick[w.id]! })}
                          >
                            Assign
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {d.waitingList.length === 0 ? (
            <div className="tl-sub">Nobody is waiting for a WhatsApp reply.</div>
          ) : (
            <div className="scrollx">
              <table>
                <caption className="sr-only">WhatsApp messages waiting for a reply</caption>
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Waiting</th>
                    <th>With</th>
                    <th>Hand over</th>
                  </tr>
                </thead>
                <tbody>
                  {d.waitingList.map((w) => (
                    <tr key={w.id}>
                      <td>{w.name}</td>
                      <td>
                        <StatusPill tone={w.waitingWorkMinutes >= 15 ? 'danger' : 'warn'}>{w.waitingWorkMinutes} min</StatusPill>
                      </td>
                      <td className="tl-sub">{w.assignedTo ? `${w.assignedTo.code} ${w.assignedTo.name}`.trim() : 'Not assigned'}</td>
                      <td>
                        <div className="lb-ca-actions">
                          <SearchSelect aria-label={`Hand ${w.name} to`} value={pick[w.id] ?? ''} onChange={(e) => setPick((p) => ({ ...p, [w.id]: e.target.value }))}>
                            <option value="">{d.agents.length ? 'Choose agent' : 'No call agents in your team'}</option>
                            {/* Every team call agent is listed (B6, 5 Dec); the one who has the chat now can't be picked again. */}
                            {d.agents.map((a) => (
                              <option key={a.id} value={a.id} disabled={a.id === w.assignedTo?.id}>
                                {a.name}{a.id === w.assignedTo?.id ? ' (has it now)' : a.onShift ? '' : ' (off shift)'} · {a.open} open
                              </option>
                            ))}
                          </SearchSelect>
                          <Button size="compact" disabled={!pick[w.id]} loading={assign.isPending} onClick={() => assign.mutate({ id: w.id, staffId: pick[w.id] })}>Assign</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
