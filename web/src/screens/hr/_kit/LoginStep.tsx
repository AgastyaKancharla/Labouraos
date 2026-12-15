import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { STATUS_NAME, type HrPersonResponse } from './people';
import type { CreatedLogin } from './joiners';

/**
 * Step 6 of the journey: the login on the joining day. The employee record exists as soon as this page does. While the
 * person has not finished the first sign-in, HR gives the temporary password here (the same joiner call New joiners
 * uses, POST /hr/joiners/:id/new-temp-password). It is shown once; the page keeps it while it stays open.
 */
export function LoginStep({ personId, data, issued, onIssued }: { personId: string; data: HrPersonResponse; issued: CreatedLogin | null; onIssued: (r: CreatedLogin | null) => void }) {
  const toast = useToast();
  const client = useQueryClient();
  const s = data.staff;
  const joiner = data.joiner ?? null;
  const again = useMutation({
    mutationFn: (joinerId: string) => api.post<CreatedLogin>(`/hr/joiners/${joinerId}/new-temp-password`),
    onSuccess: (res) => {
      onIssued(res);
      void client.invalidateQueries({ queryKey: ['hr', 'person', personId] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'),
  });
  const waiting = s.status === 'pending_invite';
  return (
    <Card title="Login on joining day">
      <ul aria-label="Login progress">
        <li>Employee record: made. Staff code {s.code}.</li>
        <li>Joining date: {s.joinedOn ?? 'not set'}.</li>
        <li>Signed in: {waiting ? 'not yet. The person has not finished the first sign-in.' : s.status === 'active' ? 'yes.' : `no. Status: ${STATUS_NAME[s.status] ?? s.status}.`}</li>
      </ul>
      {waiting && joiner?.waitingForFirstSignIn ? (
        <>
          <p>On the joining day, give the person a temporary password. It works once, for 72 hours. They choose their own password at the first sign-in. A new one stops the earlier one.</p>
          <Button variant="primary" disabled={again.isPending} onClick={() => again.mutate(joiner.id)}>
            New temporary password
          </Button>
        </>
      ) : null}
      {waiting && !joiner ? <p>This person was not added through New joiners. Ask their Team Lead, Manager or the CEO for a temporary password.</p> : null}
      {!waiting ? <p>Nothing to do here. The person has signed in. If they forget the password, their Team Lead, Manager or the CEO resets it.</p> : null}
      {issued?.tempPassword ? (
        <div role="status">
          <p>
            Staff code <strong>{issued.staff.code}</strong>. Temporary password: <strong data-testid="temp-password">{issued.tempPassword}</strong>
          </p>
          <p>Give this to the person now. It is shown only once. The earlier temporary password no longer works.</p>
          <Button variant="secondary" onClick={() => onIssued(null)}>
            Done
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
