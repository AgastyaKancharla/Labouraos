import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { HrChecklist, HrChecklistListKey, HrChecklistStep } from './people';

const TITLE: Record<HrChecklistListKey, string> = { onboarding: 'Onboarding', exit: 'Leaving' };

/** "N days left", red at 3 or fewer. */
function DaysLeft({ days }: { days: number }) {
  const text = days === 1 ? '1 day left' : `${days} days left`;
  return <span style={days <= 3 ? { color: 'var(--lb-crit, #b00020)', fontWeight: 600 } : undefined}> · {text}</span>;
}

function pill(step: HrChecklistStep) {
  if (step.state === 'done') return <StatusPill tone="good">Done{step.detail ? ` · ${step.detail}` : ''}</StatusPill>;
  if (step.state === 'not_needed') return <StatusPill tone="muted">Not needed</StatusPill>;
  if (step.late) return <StatusPill tone="crit">Late{step.dueOn ? ` · was due ${step.dueOn}` : ''}{step.daysLeft !== null && step.daysLeft !== undefined ? ` · ${Math.abs(step.daysLeft)} days over` : ''}</StatusPill>;
  return (
    <StatusPill tone={step.required ? 'warn' : 'muted'}>
      Open{step.detail ? ` · ${step.detail}` : ''}
      {step.dueOn ? ` · due ${step.dueOn}` : ''}
      {step.daysLeft !== null && step.daysLeft !== undefined && step.dueOn ? <DaysLeft days={step.daysLeft} /> : null}
    </StatusPill>
  );
}

/**
 * One person's onboarding or exit checklist (HR wave 3, GET and PUT /hr/people/:id/checklist/:list). Steps
 * the system sees by itself tick themselves; HR marks the others, and marks a step "not needed" with a reason.
 * The CEO approves the salary outside this screen, and HR never sees the amount.
 */
export function ChecklistCard({ personId, list }: { personId: string; list: HrChecklistListKey }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const key = ['hr', 'checklist', personId, list];
  const query = useQuery({ queryKey: key, queryFn: () => api.get<HrChecklist>(`/hr/people/${personId}/checklist/${list}`) });
  const mark = useMutation({
    mutationFn: ({ step, status, note, onDate }: { step: string; status: 'done' | 'not_needed' | 'open'; note?: string; onDate?: string }) =>
      api.put<HrChecklist>(`/hr/people/${personId}/checklist/${list}/${step}`, { status, note: note || null, onDate: onDate || null }),
    onSuccess: (next) => {
      queryClient.setQueryData(key, next);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'checklists'] });
      void queryClient.invalidateQueries({ queryKey: ['hr', 'overview'] });
      toast.success('Saved');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save'),
  });

  const markDone = (step: HrChecklistStep) => {
    let onDate = '';
    if (step.needsDate) {
      onDate = (window.prompt('Last working day (yyyy-mm-dd)') ?? '').trim();
      if (!onDate) return;
    }
    mark.mutate({ step: step.key, status: 'done', onDate });
  };
  const markNotNeeded = (step: HrChecklistStep) => {
    const note = (window.prompt('Why is it not needed? (a short reason)') ?? '').trim();
    if (note) mark.mutate({ step: step.key, status: 'not_needed', note });
  };

  const columns: Column<HrChecklistStep>[] = [
    {
      key: 'label',
      header: 'Step',
      cell: (r) => (
        <span>
          {r.label}
          {r.required ? '' : ' (if you choose it)'}
          {r.onDate ? ` · ${r.onDate}` : ''}
          {r.help ? <small style={{ display: 'block', opacity: 0.75 }}>{r.help}</small> : null}
          {r.note ? <small style={{ display: 'block', opacity: 0.75 }}>Note: {r.note}</small> : null}
        </span>
      ),
    },
    { key: 'state', header: 'State', cell: pill },
    {
      key: 'act',
      header: 'Mark',
      cell: (r) =>
        r.financeMarks ? (
          <span style={{ opacity: 0.75 }}>Finance marks this</span>
        ) : (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            {r.kind === 'manual' && r.state !== 'done' ? (
              <Button variant="secondary" size="compact" aria-label={`Mark ${r.label} done`} disabled={mark.isPending} onClick={() => markDone(r)}>
                Done
              </Button>
            ) : null}
            {r.allowNotNeeded && r.state === 'open' ? (
              <Button variant="secondary" size="compact" aria-label={`Mark ${r.label} not needed`} disabled={mark.isPending} onClick={() => markNotNeeded(r)}>
                Not needed
              </Button>
            ) : null}
            {(r.kind === 'manual' && r.state === 'done') || r.state === 'not_needed' ? (
              <Button variant="secondary" size="compact" aria-label={`Undo ${r.label}`} disabled={mark.isPending} onClick={() => mark.mutate({ step: r.key, status: 'open' })}>
                Undo
              </Button>
            ) : null}
          </span>
        ),
    },
  ];

  if (query.isError) {
    return (
      <Card title={TITLE[list]}>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </Card>
    );
  }
  const d = query.data;
  const heading = d ? `${TITLE[list]} · ${d.requiredDone} of ${d.requiredCount} steps done${d.lateCount ? ` · ${d.lateCount} late` : ''}` : TITLE[list];
  return (
    <Card title={heading}>
      <DataTable caption={`${TITLE[list]} checklist`} columns={columns} rows={d?.steps} rowKey={(r) => r.key} loading={query.isPending} pageSize={40} />
    </Card>
  );
}
