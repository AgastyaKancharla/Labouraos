import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { EditVacancy, type EditableVacancy } from '../../call-agent/CA-Vacancies/EditVacancy';
import './change-vacancy.css';

/** What the change form reads of a vacancy. */
export type ChangeableVacancy = Omit<EditableVacancy, 'savedOnCall'> & { status: string };

/**
 * Owner, 28 Dec 2026: the CEO changes an onboarded vacancy with the call agent's own form (PATCH /vacancies/:id, the
 * same server rules). A filled or closed vacancy has no button: the server refuses the change.
 */
export function ChangeVacancy({ vacancy }: { vacancy: ChangeableVacancy }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<null | 'confirm_again' | 'saved'>(null);
  const editable = !['filled', 'cancelled', 'closed'].includes(vacancy.status);
  // The form's "stays open" words apply only to a vacancy that is open or with the Team Lead (the server's rule).
  const v = { ...vacancy, savedOnCall: !['open', 'pending_tl_check'].includes(vacancy.status) };
  const done = (again: boolean) => {
    setEditing(false);
    setSaved(again ? 'confirm_again' : 'saved');
    // The page, the CEO's lists and counts all read this vacancy.
    void queryClient.invalidateQueries();
  };
  return (
    <div className="ceo-vac-change">
      {saved && (
        <p className="ceo-vac-change__saved" role="status" data-testid="vb-edit-saved">
          {saved === 'confirm_again' ? 'Saved. The owner must confirm the new details again by OTP: the vacancy waits for him until then.' : 'Saved.'}
        </p>
      )}
      {editable &&
        (editing ? (
          <>
            <EditVacancy key={v.id} v={v} onDone={done} />
            <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={() => { setSaved(null); setEditing(true); }}>Change this vacancy</Button>
        ))}
    </div>
  );
}
