import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { TextField } from '../../../components/fields';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { JoinersBoard } from '../../hr/_kit/JoinersBoard';
import type { HrJoinerRow } from '../../hr/_kit/joiners';

const rupees = (paise?: number | null) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '—');

type DueRow = HrJoinerRow & { confirmedOn: string; suggestedMonth: string };

/** People whose probation is confirmed and whose confirmed pay is not set yet: one click sets it from the month the CEO picks. */
function ConfirmedPayCard() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const due = useQuery({ queryKey: ['hr', 'joiners', 'confirmed-pay-due'], queryFn: () => api.get<{ rows: DueRow[] }>('/hr/joiners/confirmed-pay-due') });
  const [months, setMonths] = useState<Record<string, string>>({});
  const apply = useMutation({
    mutationFn: ({ id, month }: { id: string; month: string }) => api.post(`/hr/joiners/${id}/apply-confirmed-pay`, { effectiveFromMonth: month }),
    onSuccess: () => {
      toast.success('Confirmed pay set');
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
    },
    onError: (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save'),
  });
  if (!due.data || due.data.rows.length === 0) return null;
  return (
    <Card title="Confirmed, set the confirmed pay">
      <ul aria-label="Confirmed, set the confirmed pay">
        {due.data.rows.map((r) => (
          <li key={r.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <span>
              {r.name}: confirmed on {r.confirmedOn}, confirmed pay {rupees(r.confirmedPaise)}
            </span>
            <TextField label="Pay month (yyyy-mm)" value={months[r.id] ?? r.suggestedMonth} onChange={(v) => setMonths((m) => ({ ...m, [r.id]: v }))} placeholder="2027-01" />
            <Button size="compact" aria-label={`Set confirmed pay for ${r.name}`} disabled={apply.isPending} onClick={() => apply.mutate({ id: r.id, month: months[r.id] ?? r.suggestedMonth })}>
              Set confirmed pay
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** C-HrJoiners: the CEO uses the same "Add a joiner" form as HR, sees who made each joiner, can change the pay, turn a request down, and look at new logins. */
export default function CHrJoiners() {
  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="New joiners" subtitle="HR adds joiners and makes their logins; nothing waits for you, except HR and CEO logins: only you make those, here. You can add one yourself, change the pay until the login is made, and see every new login below." showSearch={false} />
      <ConfirmedPayCard />
      <JoinersBoard canTurnDown showNewLogins />
    </div>
  );
}
