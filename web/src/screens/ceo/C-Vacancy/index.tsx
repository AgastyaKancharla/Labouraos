import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { OTHER_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST, hoursTextTo12h } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useRecordsPortal } from '../_kit/records';
import { ActionButton } from '../_kit/actions';
import { Kv, Timeline, humanize } from '../_kit/kit';
import { VACANCY_STATUS } from '../_kit/labels';

import { BestMatchesCard } from './BestMatches';
import { ChangeVacancy } from './ChangeVacancy';
import { ManualLinkButton } from '../../shared/manual-link/ManualLink';
import { VacancyWorkCard } from '../../shared/VacancyWorkCard/VacancyWorkCard';
import { usePortal } from '../../../portals/PortalContext';

/** CEO vacancy page — design C-Vacancy.dc.html. */
interface Detail {
  id: string;
  code: string;
  status: string;
  business: { id: string; code: string; name: string; locality: string | null };
  trade: string;
  role: string;
  description: string | null;
  headcount: number;
  /** 4 Dec 2026: openings filled — a placement counts only once its fee is paid (AGENTS.md §6). */
  filled?: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  belowLegalMinimum: boolean;
  ownerToldMinimumWage: boolean;
  shift: string | null;
  workingHours: string | null;
  weeklyOff: string | null;
  extras: string[];
  locality: string | null;
  confirmedAt: string | null;
  confirmationMethod: string | null;
  confirmedByName: string | null;
  capturedBy: { name: string; role: string } | null;
  replacementFor: string | null;
  openDays: number;
  tiles: { matching: number; shown: number; interviews: number; openDays: number };
  candidates: { id: string; code: string; name: string; locality: string | null; age: number | null; status: string; at: string }[];
  placements: { id: string; code: string; status: string; name: string }[];
  history: { at: string; status: string; by: string | null; reason: string | null }[];
}

const CANDIDATE: Record<string, { label: string; tone: 'good' | 'info' | 'muted' | 'warn' | 'danger' }> = {
  shown: { label: 'Shown', tone: 'info' },
  offered: { label: 'Offer sent', tone: 'info' },
  confirmed: { label: 'Meeting fixed', tone: 'info' },
  selected: { label: 'Selected', tone: 'good' },
  not_selected: { label: 'Not selected', tone: 'muted' },
  no_show: { label: "Didn't turn up", tone: 'warn' },
  declined: { label: 'Declined', tone: 'muted' },
};

/** "1 candidate", "2 candidates" (4 Dec 2026: no more "1 candidates"). */
function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export default function VacancyDetail() {
  const { id = '' } = useParams();
  const { api: base, to } = useRecordsPortal();
  const portal = usePortal();
  const query = useQuery({ queryKey: [base, 'vacancy', id], queryFn: () => api.get<Detail>(`${base}/vacancies/${id}`) });
  const d = query.data;
  const back = { to: to('C-Vacancies'), label: 'Vacancies' };
  if (query.isPending)
    return (
      <div className="lb-page">
        <TopBar back={back} title="Vacancy" />
        <SkeletonCard height={260} />
      </div>
    );
  if (query.isError || !d)
    return (
      <div className="lb-page">
        <TopBar back={back} title="Vacancy" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  const filledText = `${d.filled ?? 0} of ${d.headcount} filled`;
  const salary =
    d.salaryMinPaise !== null || d.salaryMaxPaise !== null
      ? `${d.salaryMinPaise !== null ? formatINR(d.salaryMinPaise) : ''}${d.salaryMaxPaise !== null ? `–${formatINR(d.salaryMaxPaise).replace('₹', '')}` : ''} ${d.salaryPeriod === 'daily' ? 'a day' : 'a month'}`
      : '—';
  return (
    <div className="lb-page">
      <TopBar
        back={back}
        title={`${d.role}${d.headcount > 1 ? ` × ${d.headcount}` : ''} · ${d.code}`}
        subtitle={`${d.business.name} · ${VACANCY_STATUS[d.status]?.label.toLowerCase() ?? d.status} · ${filledText} · open ${plural(d.openDays, 'day')} · ${plural(d.tiles.matching, 'candidate')} in the trade.`}
        actions={
          <>
            {/* The CEO here (call agents have it on the business page): the button hides itself for every other role. */}
            {['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'].includes(d.status) && (
              <ManualLinkButton vacancy={{ id: d.id, label: `${d.business.name} · ${d.role}` }} label="🔗 Link a job seeker" />
            )}
            {d.status === 'open' && (
              <ActionButton
                label="Close vacancy"
                variant="danger"
                title="Close this vacancy"
                description="No more matching or meetings for it. The reason is kept in the history."
                reason
                run={({ reason }) => api.post(`/vacancies/${d.id}/close`, { reason })}
                success="Vacancy closed"
              />
            )}
          </>
        }
      />
      <StatGrid>
        <StatTile counts={OTHER_COUNTS.vdMatching} label="Matching candidates (same trade)" value={d.tiles.matching} tone="cyan" />
        <StatTile counts={OTHER_COUNTS.vdShown} label="Shown to owner" value={d.tiles.shown} tone="royal" />
        <StatTile counts={OTHER_COUNTS.vdMeetings} label="Meetings" value={d.tiles.interviews} tone="navy" />
        <StatTile counts={OTHER_COUNTS.vdOpen} label="Open for" value={plural(d.tiles.openDays, 'day')} tone={d.tiles.openDays > 15 ? 'orange' : 'gold'} />
      </StatGrid>
      <div className="two-col">
        <Card title="Vacancy">
          <Kv
            rows={[
              ['Business', <Link to={to('C-Business', { id: d.business.id })}>{`${d.business.name} · ${d.business.code}`}</Link>],
              ['Role', `${d.role}${d.trade !== d.role ? ` · ${d.trade}` : ''} · ${d.headcount === 1 ? '1 person needed' : `${d.headcount} people needed`} · ${filledText}`],
              ['Salary', `${salary}${d.belowLegalMinimum ? ` · below legal minimum${d.ownerToldMinimumWage ? ' (owner told)' : ''}` : ''}`],
              ['Shift', [humanize(d.shift), hoursTextTo12h(d.workingHours), d.weeklyOff ? `weekly off ${d.weeklyOff}` : null].filter((x) => x && x !== '—').join(' · ') || '—'],
              ['Extras', d.extras.length ? d.extras.map(humanize).join(', ') : '—'],
              ['Area', d.locality ?? '—'],
              ['Confirmed', d.confirmedAt ? <StatusPill tone="good">{`${humanize(d.confirmationMethod) ?? 'Owner confirmed'} · ${formatDateIST(d.confirmedAt)}`}</StatusPill> : <StatusPill tone="warn">Waiting for the owner’s code</StatusPill>],
              ['Captured by', d.capturedBy ? `${d.capturedBy.name} (${d.capturedBy.role === 'field_agent' ? 'field' : 'call'})` : '—'],
              ...(d.replacementFor ? ([['Replacement for', <Link to={to('C-Placement', { id: d.replacementFor })}>placement</Link>]] as [string, ReactNode][]) : []),
              ...(d.description ? ([['Description', d.description]] as [string, string][]) : []),
            ]}
          />
          {/* The CEO only: the Manager and Team Lead share this page and do not get the form. */}
          {portal.key === 'ceo' && <ChangeVacancy key={d.id} vacancy={d} />}
        </Card>
        <Card title="Candidates shown and met" flush>
          <div className="scrollx">
            <table>
              <caption className="sr-only">Candidates</caption>
              <thead>
                <tr>
                  <th scope="col">Candidate</th>
                  <th scope="col">When</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {d.candidates.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={to('C-JobSeeker', { id: c.id })}>
                        {c.name}
                        {c.age ? `, ${c.age}` : ''}
                      </Link>
                      <div className="ceo-cell-sub">
                        {c.code}
                        {c.locality ? ` · ${c.locality}` : ''}
                      </div>
                    </td>
                    <td>{formatDateIST(c.at)}</td>
                    <td>
                      <StatusPill tone={CANDIDATE[c.status]?.tone ?? 'info'}>{CANDIDATE[c.status]?.label ?? humanize(c.status)}</StatusPill>
                    </td>
                  </tr>
                ))}
                {d.candidates.length === 0 && (
                  <tr>
                    <td colSpan={3} className="ceo-sub">
                      Nobody shown yet. Agents run matching from the field app and call console.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      {d.status === 'open' && (
        <Card title="Work card: who fits and what we have heard">
          <VacancyWorkCard vacancyId={d.id} portalKey={portal.key} hideClose />
        </Card>
      )}
      <BestMatchesCard vacancyId={d.id} shownIds={d.candidates.map((c) => c.id)} />
      {(d.placements.length > 0 || d.history.length > 0) && (
        <div className="two-col">
          <Card title="Placements">
            {d.placements.map((p) => (
              <div className="row" key={p.id} style={{ justifyContent: 'space-between' }}>
                <Link to={to('C-Placement', { id: p.id })}>
                  {p.code} · {p.name}
                </Link>
                <span>{humanize(p.status)}</span>
              </div>
            ))}
            {d.placements.length === 0 && <p className="ceo-sub">None yet.</p>}
          </Card>
          <Card title="History">
            <Timeline events={d.history.map((h) => ({ at: h.at, text: `${humanize(h.status)}${h.by ? ` · ${h.by}` : ''}`, aside: h.reason ? humanize(h.reason) : null }))} />
          </Card>
        </div>
      )}
    </div>
  );
}
