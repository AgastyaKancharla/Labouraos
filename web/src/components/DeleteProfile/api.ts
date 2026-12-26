import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';

/** What can be deleted: a job seeker or a business (referral partners and unregistered numbers have no delete). */
export type DeleteKind = 'job_seeker' | 'business';

export const DELETE_REASONS = [
  { value: 'does_not_want_job', label: 'Does not want a job' },
  { value: 'wrong_or_duplicate', label: 'Wrong or duplicate profile' },
  { value: 'asked_us_to_delete', label: 'Asked us to delete' },
  { value: 'other', label: 'Other (write why)' },
] as const;
export type DeleteReason = (typeof DELETE_REASONS)[number]['value'];

export interface EraseBlocker {
  code: string;
  text: string;
}
export interface EraseCheck {
  kind: DeleteKind;
  id: string;
  code: string;
  erased: boolean;
  blocked: boolean;
  reasons: EraseBlocker[];
  mode: 'delete' | 'ask';
}

const collection = (kind: DeleteKind) => (kind === 'job_seeker' ? 'job-seekers' : 'businesses');

/** The one check the server makes before every delete: every reason that stands in the way, in plain words. */
export const eraseCheckKey = (kind: DeleteKind, id: string) => ['erase-check', kind, id] as const;

export function useEraseCheck(kind: DeleteKind, id: string, enabled: boolean) {
  return useQuery({
    queryKey: eraseCheckKey(kind, id),
    queryFn: () => api.get<EraseCheck>(`/${collection(kind)}/${encodeURIComponent(id)}/erase-check`),
    enabled,
    // Always read it fresh when the dialog opens: a payment or an interview may have changed.
    staleTime: 0,
    gcTime: 0,
  });
}

/** CEO and Manager: deletes now (the server refuses with every reason when something stands in the way). */
export function eraseProfile(kind: DeleteKind, id: string) {
  return api.post<{ code?: string; message?: string }>(`/${collection(kind)}/${encodeURIComponent(id)}/erase`);
}

/** Call agent, field agent, Team Lead: asks the CEO. */
export function askToDelete(kind: DeleteKind, id: string, body: { reason: DeleteReason; note?: string }) {
  return api.post<{ id: string; status: string; code: string; alreadyAsked: boolean }>(`/${collection(kind)}/${encodeURIComponent(id)}/delete-request`, body);
}

/** One request in the CEO's queue (GET /profile-deletions). */
export interface DeletionRequestRow {
  id: string;
  kind: DeleteKind;
  code: string;
  reason: DeleteReason;
  reasonLabel: string;
  note: string | null;
  status: string;
  requestedBy: { id: string; name: string | null; role: string };
  askedAt: string;
  ageDays: number;
  erased: boolean;
  blockers: EraseBlocker[];
  decidedAt: string | null;
  decisionNote: string | null;
}
export interface DeletionRequestList {
  summary: { open: number };
  rows: DeletionRequestRow[];
}
export const deletionRequestsKey = ['profile-deletions'] as const;
export const deletionRequestsPath = '/profile-deletions';
