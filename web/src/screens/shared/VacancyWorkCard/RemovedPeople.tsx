import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { DistanceBig } from '../../call-agent/CA-Matches/fitBits';
import type { RemovedPerson } from './types';
import { removedText } from './workText';

/**
 * "Show removed (n)": the people taken off this vacancy (or told "not looking now") with who did it and why. Undo is only on the
 * rows this viewer may undo (an agent: their own, the same day; a Team Lead, Manager or CEO: any time): the server says which.
 */
export function RemovedPeople({ people, personLink }: { people: RemovedPerson[]; personLink: (code: string) => string }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const undo = useMutation({
    mutationFn: (markId: string) => api.post(`/vacancy-marks/${encodeURIComponent(markId)}/undo`, {}),
    onSuccess: async () => {
      toast.success('He is back on the list');
      await qc.invalidateQueries({ queryKey: ['matches'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not undo. Try again.'),
  });
  if (people.length === 0) return null;
  return (
    <div className="wc-removed">
      <button type="button" className="linkbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide removed' : 'Show removed'} ({people.length})
      </button>
      {open && (
        <ul className="wc-removed__list" aria-label="Removed from this vacancy">
          {people.map((p) => (
            <li key={p.mark.id} className="wc-removed__row" data-testid="removed-person">
              <span>
                <Link to={personLink(p.code)}><b>{p.age !== null ? `${p.firstName}, ${p.age}` : p.firstName}</b></Link> · {p.code}
                {p.trade ? ` · ${p.trade}` : ''}{p.area ? ` · ${p.area}` : ''}
                {p.distance && <> <DistanceBig distance={p.distance} /></>}
                <br />
                <span className="sub">{removedText(p.mark)}</span>
              </span>
              {p.mark.canUndo && (
                <button type="button" className="btn bs" disabled={undo.isPending} onClick={() => undo.mutate(p.mark.id)}>Undo</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
