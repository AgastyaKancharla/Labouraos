import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { useAuth } from '../auth/AuthProvider';
import { api } from '../lib/api/client';
import { isApiError } from '../lib/api/errors';

/** Statuses where the person has no open day, so there is nobody to log out. */
const NOT_SIGNED_IN = ['not_logged_in', 'logged_out', 'on_leave'];

/** Show the button only for someone working today, and never on your own row. */
export function canLogOut(status: string, staffId: string, myId: string | undefined): boolean {
  return !NOT_SIGNED_IN.includes(status) && staffId !== myId;
}

/**
 * Owner, 19 Dec 2026: an agent who forgot to log out kept getting WhatsApp chats. A Team Lead (own team), a Manager
 * (own tree) or the CEO (everyone) ends that person's day and signs them out everywhere. The server is the real guard.
 */
export function LogOutPersonButton({ staffId, name, status }: { staffId: string; name: string; status: string }) {
  const { session } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [reason, setReason] = useState<string | null>(null);
  const logOut = useMutation({
    mutationFn: (why: string) => api.post<{ loggedOut: boolean }>(`/attendance/people/${encodeURIComponent(staffId)}/log-out`, { reason: why || undefined }),
    onSuccess: () => {
      toast.success(`${name} is logged out. New chats will not go to them.`);
      setReason(null);
      void qc.invalidateQueries({ queryKey: ['attendance'] });
      void qc.invalidateQueries({ queryKey: ['ceo'] });
    },
    onError: (error) => toast.error(isApiError(error) ? error.message : 'Could not log them out'),
  });
  if (!canLogOut(status, staffId, session?.staff.id)) return null;
  if (reason === null) {
    return (
      <Button
        size="compact"
        onClick={(e) => {
          e.stopPropagation();
          setReason('');
        }}
      >
        Log out
      </Button>
    );
  }
  return (
    <div className="tl-inline" onClick={(e) => e.stopPropagation()}>
      <input aria-label={`Why are you logging out ${name}?`} placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      <Button size="compact" variant="primary" loading={logOut.isPending} onClick={() => logOut.mutate(reason.trim())}>
        Log out {name.split(' ')[0]}
      </Button>
      <Button size="compact" onClick={() => setReason(null)}>
        Cancel
      </Button>
    </div>
  );
}
