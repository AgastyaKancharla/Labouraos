import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../../ceo/_kit/actions';
import { OtherIdWaiting } from '../_kit/OtherIdWaiting';
import { roleTeam } from '../_kit/kit';
import { flagWords } from '../_kit/flags';
import { POSSIBLE_BAN_KIND, PossibleBanDecision, possibleBanWords } from '../_kit/PossibleBanDecision';

interface FlagRow {
  id: string;
  code: string;
  kind: string;
  title: string;
  subjectType: string;
  subjectId: string;
  details: Record<string, unknown> | null;
  raisedAt: string;
  staff: { id: string; code: string; name: string; role: string } | null;
  /** The job seeker, partner or business the flag is about (null when it names none). */
  about?: { type: 'job_seeker' | 'referral' | 'business'; code: string; name: string | null } | null;
  /** One plain sentence on what happened, written by the server (older servers leave it out). */
  summary?: string | null;
  team: string | null;
  isIntern: boolean;
  ownerRole: 'team_lead' | 'manager' | 'ceo';
  goesToCeo: boolean;
  escalated: { at: string; by: { id: string; name: string; role: string } | null; note: string | null } | null;
  canResolve: boolean;
  canEscalate: boolean;
  resolvedAt?: string | null;
  resolution?: string | null;
}
interface FlagsResponse {
  summary: { open: number; forCeo: number; resolvedThisMonth: number };
  rows: FlagRow[];
  /** Resolved or dismissed this month, same scope as `rows` (BUG-MGR-04, 14 Dec 2026). */
  resolvedRows: FlagRow[];
}

/** Which tile is active on MG-Flags (BUG-MGR-04, 14 Dec 2026): the tiles are filters on the list below, not decoration. */
type FlagFilter = 'open' | 'money' | 'resolved';

const ABOUT_BY = { job_seeker: 'Registered by', referral: 'Registered by', business: 'Agent:' } as const;
const ABOUT_WORDS = { job_seeker: 'Job seeker', referral: 'Referral partner', business: 'Business' } as const;

/** A short "what happened" from the flag's details, without any money (the API strips it). */
export function whatHappened(f: Pick<FlagRow, 'kind' | 'title' | 'details' | 'summary'>): string {
  if (f.kind === POSSIBLE_BAN_KIND) return possibleBanWords(f.details);
  if (f.summary) return f.summary;
  const d = f.details ?? {};
  for (const key of ['message', 'summary', 'reason', 'note', 'text']) {
    const v = d[key];
    // A raw code word ("too_few_words") is never shown as it is.
    if (typeof v === 'string' && v.trim()) return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(v.trim()) ? v.trim().replace(/_/g, ' ') : v;
  }
  if (typeof d.durationSeconds === 'number') return `Visit of ${Math.round(d.durationSeconds / 60)} min`;
  return f.title;
}

function raised(iso: string, now: Date): string {
  const days = Math.round((new Date(istDateKey(now)).getTime() - new Date(istDateKey(iso)).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days`;
  return formatDateIST(iso);
}

/**
 * Flags — design MG-Flags.dc.html, on GET /manager/flags: quality and fraud
 * flags for the Manager's teams, flags sent to the Manager and flags about no
 * particular person (the same scope as GET /requests/flags). Resolve uses
 * POST /manager/flags/:id/resolve, "Send to CEO" POST /manager/flags/:id/escalate
 * with a note. Money and bypass flags never reach a Manager: they go to the CEO.
 */
export default function ManagerFlags() {
  const to = useScreenPath();
  const now = useNow();
  const q = useQuery({ queryKey: ['manager', 'flags'], queryFn: () => api.get<FlagsResponse>('/manager/flags') });
  const d = q.data;
  // BUG-MGR-04 (14 Dec 2026): the three tiles above the table are filters on it, not decoration.
  // "Open" is the default view; clicking the active tile again goes back to it.
  const [filter, setFilter] = useState<FlagFilter>('open');
  const toggle = (next: FlagFilter) => setFilter((current) => (current === next ? 'open' : next));
  const rows = filter === 'resolved' ? (d?.resolvedRows ?? []) : filter === 'open' ? (d?.rows ?? []) : [];
  return (
    <div className="lb-page">
      <TopBar back={{ to: to('MG-Home'), label: 'Command Center' }} title="Flags" subtitle="Quality and fraud flags for your teams." />
      <StatGrid>
        <StatTile label="Open for your teams" value={d?.summary.open ?? '—'} tone="red" loading={q.isPending} onClick={() => toggle('open')} active={filter === 'open'} />
        <StatTile label="Money-related · CEO decides" value={d?.summary.forCeo ?? '—'} tone="gold" loading={q.isPending} onClick={() => toggle('money')} active={filter === 'money'} />
        <StatTile label="Resolved this month" value={d?.summary.resolvedThisMonth ?? '—'} tone="good" loading={q.isPending} onClick={() => toggle('resolved')} active={filter === 'resolved'} />
      </StatGrid>
      <OtherIdWaiting />
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <Card>
          {filter === 'money' ? (
            <div className="mg-note">Flags about money or bypass go straight to the CEO — they never reach a Manager, so there is nothing to show here.</div>
          ) : (
            <div className="scrollx">
              <table>
                <thead>
                  <tr>
                    <th>Flag</th>
                    <th>About</th>
                    <th>What happened</th>
                    <th>{filter === 'resolved' ? 'Resolved' : 'Raised'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <StatusPill tone={f.goesToCeo ? 'crit' : 'warn'}>{flagWords(f.kind)}</StatusPill>
                      </td>
                      <td className="mg-what">
                        {f.about ? (
                          <>
                            <b>
                              {f.about.code}
                              {f.about.name ? ` · ${f.about.name}` : ''}
                            </b>
                            <span>{f.staff ? `${ABOUT_BY[f.about.type]} ${f.staff.name} · ${roleTeam(f.staff.role, f.team, f.isIntern)}` : ABOUT_WORDS[f.about.type]}</span>
                          </>
                        ) : (
                          <>
                            <b>{f.staff?.name ?? 'No one in particular'}</b>
                            <span>{f.staff ? roleTeam(f.staff.role, f.team, f.isIntern) : f.subjectType.replace(/_/g, ' ')}</span>
                          </>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'normal', maxWidth: 320 }}>{whatHappened(f)}</td>
                      <td>{raised(filter === 'resolved' ? (f.resolvedAt ?? f.raisedAt) : f.raisedAt, now)}</td>
                      <td>
                        {filter === 'resolved' ? (
                          <StatusPill tone="muted" title={f.resolution ?? undefined}>
                            {f.escalated?.by ? 'Sent to the CEO' : 'Resolved'}
                          </StatusPill>
                        ) : f.goesToCeo ? (
                          <StatusPill tone="muted" title={f.escalated?.note ? `"${f.escalated.note}"` : undefined}>
                            {f.escalated ? 'Sent to the CEO' : 'Goes to CEO'}
                          </StatusPill>
                        ) : (
                          <div className="ceo-actions">
                            {f.canResolve && f.kind === POSSIBLE_BAN_KIND && <PossibleBanDecision flagId={f.id} />}
                            {f.canResolve && f.kind !== POSSIBLE_BAN_KIND && (
                              <ActionButton
                                label="Resolve"
                                variant="success"
                                title={`Resolve: ${flagWords(f.kind)}`}
                                reason={{ label: 'What you found and did', required: true }}
                                run={({ reason }) => api.post(`/manager/flags/${f.id}/resolve`, { resolution: reason, status: 'resolved' })}
                                success="Flag resolved"
                                confirmLabel="Resolve"
                              />
                            )}
                            {f.canEscalate && (
                              <ActionButton
                                label="Send to CEO"
                                title={`Send to the CEO: ${flagWords(f.kind)}`}
                                description="It moves to the CEO's flags with your note. Only the CEO closes it after that."
                                reason={{ label: 'Note for the CEO', required: true }}
                                run={({ reason }) => api.post(`/manager/flags/${f.id}/escalate`, { note: reason })}
                                success="Sent to the CEO"
                                confirmLabel="Send to CEO"
                              />
                            )}
                            {!f.canResolve && !f.canEscalate && <StatusPill tone="muted">{f.ownerRole === 'team_lead' ? 'With the Team Lead' : 'Not yours to close'}</StatusPill>}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {d && !rows.length && (
                    <tr>
                      <td colSpan={5}>{filter === 'resolved' ? 'Nothing resolved for your teams this month.' : 'No open flags for your teams.'}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <div className="mg-note">You resolve flags about work quality and logins · anything about money or bypass goes to the CEO</div>
        </Card>
      )}
    </div>
  );
}
