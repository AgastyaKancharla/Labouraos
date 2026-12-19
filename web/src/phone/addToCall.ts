import { useState } from 'react';
import { api } from '../lib/api/client';
import { isApiError } from '../lib/api/errors';
import { usePhone } from './PhoneProvider';

export interface AddToCallTarget {
  subjectType: 'job_seeker' | 'business';
  subjectId: string;
  /** A vacancy of that business: its branch's contact person is called. */
  vacancyId?: string;
}

/** POST /call-tab/add-to-call: the number the browser phone dials for the third person (audited on the server). */
export function fetchAddToCall(target: AddToCallTarget) {
  return api.post<{ dialTarget: string; label: string; shownNumber: string }>('/call-tab/add-to-call', target);
}

/**
 * Owner, 19 Dec 2026: "Add business to call" / "Add job seeker to call". The person on the call waits on hold while the
 * third person rings; the agent talks to them, then presses "Join all three" on the Call page. The agent stays on.
 * `canAdd` is true only during a live call with no hand-over going on.
 */
export function useAddToCall() {
  const phone = usePhone();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = phone?.state.kind === 'live' ? phone.state : null;
  const canAdd = Boolean(live && live.transfer.stage === 'none');
  /** True when the third person is ringing. */
  const add = async (target: AddToCallTarget): Promise<boolean> => {
    if (!phone || !canAdd) return false;
    setBusy(true);
    setError(null);
    try {
      const answer = await fetchAddToCall(target);
      phone.actions.transferTo(answer.dialTarget, answer.label, false);
      return true;
    } catch (e) {
      setError(isApiError(e) ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { canAdd, add, busy, error };
}
