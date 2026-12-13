import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { DateField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { PersonPicker } from '../_kit/PersonPicker';
import { PHASE_NAME, TRACK_NAME, type CertificationRow } from '../_kit/certification';

/** Week 1 is only for these two roles (the server refuses anyone else). */
const WEEK1_ROLES = ['call_agent', 'field_agent'] as const;

/** The "Week 1" tab of HR-Training: new call and field agents in training or waiting for their test. */
export function Week1Board() {
  const to = useScreenPath();
  const toast = useToast();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [staffId, setStaffId] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const query = useQuery({ queryKey: ['hr', 'certifications'], queryFn: () => api.get<{ rows: CertificationRow[] }>('/hr/certifications') });
  const start = useMutation({
    mutationFn: () => api.post<CertificationRow>('/hr/certifications', { staffId, trainingStartsOn: startsOn }),
    onSuccess: () => {
      toast.success('Week 1 started');
      setOpen(false);
      setStaffId('');
      void client.invalidateQueries({ queryKey: ['hr'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not start week 1'),
  });
  const tone = (phase: string) => (phase === 'passed' ? 'good' : phase === 'failed' ? 'danger' : phase === 'testing' ? 'warn' : 'muted');
  const columns: Column<CertificationRow>[] = [
    { key: 'person', header: 'Person', sortValue: (r) => r.staffName ?? '', cell: (r) => <Link to={to('HR-Certification', { id: r.id })}>{`${r.staffName ?? '—'} (${r.staffCode ?? ''})`}</Link> },
    { key: 'track', header: 'Role', cell: (r) => TRACK_NAME[r.track] ?? r.track },
    { key: 'attempt', header: 'Attempt', cell: (r) => r.attempt, hideOnPhone: true },
    { key: 'training', header: 'Training', cell: (r) => `${r.trainingStartsOn} to ${r.trainingEndsOn}` },
    { key: 'quiz', header: 'Quiz', cell: (r) => (r.quiz?.completed ? `${r.quiz.scorePercent ?? '—'}%` : 'Not done'), hideOnPhone: true },
    { key: 'phase', header: 'State', cell: (r) => <StatusPill tone={tone(r.phase)}>{PHASE_NAME[r.phase] ?? r.phase}</StatusPill> },
  ];
  return (
    <>
      <Card title="Start week 1">
        {open ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start.mutate();
            }}
          >
            <PersonPicker value={staffId} onChange={setStaffId} label="New call or field agent" roles={WEEK1_ROLES} />
            <DateField label="Training starts on" value={startsOn} onChange={setStartsOn} />
            <Button type="submit" variant="primary" disabled={start.isPending || !staffId || !startsOn}>
              Start week 1
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <Button onClick={() => setOpen(true)}>Start week 1</Button>
        )}
      </Card>
      <DataTable caption="Week 1" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="Nobody is in week 1" emptyBody="Start week 1 for a new call or field agent." pageSize={25} />
    </>
  );
}
