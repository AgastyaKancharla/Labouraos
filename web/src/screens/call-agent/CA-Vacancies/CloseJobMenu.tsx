import { RowMenu } from '../../../components/RowMenu';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { ActionButton } from '../../ceo/_kit/actions';

/** The statuses the close route accepts (server: CLOSABLE_VACANCY_STATUSES). */
const CLOSABLE = ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'];

/**
 * "⋯ → Close this job" for the call agent (owner, 28 Dec 2026), with a required reason, on the existing close route.
 * Nothing is shown for a job whose status cannot be closed; `onRefused` lets the screen hide it once the server says so.
 */
export function CloseJobMenu({ id, status, name, onClosed, onRefused }: { id: string; status: string; name: string; onClosed?: () => void; onRefused?: () => void }) {
  if (!CLOSABLE.includes(status)) return null;
  return (
    <RowMenu label="⋯" name={name}>
      <ActionButton
        label="Close this job"
        variant="danger"
        title="Close this job"
        description="No more matching or meetings for it. The reason is kept in the history."
        reason={{
          label: 'Reason',
          required: true,
          validate: (t) => (t.trim().length < 3 || t.trim().length > 200 ? 'Write 3 to 200 characters' : null),
        }}
        run={async ({ reason }) => {
          try {
            await api.post(`/vacancies/${id}/close`, { reason });
          } catch (error) {
            // 409: the job cannot be closed (already closed, or someone selected has not joined).
            if (isApiError(error) && error.status === 409) onRefused?.();
            throw error;
          }
          onClosed?.();
        }}
        success="Job closed"
      />
    </RowMenu>
  );
}
