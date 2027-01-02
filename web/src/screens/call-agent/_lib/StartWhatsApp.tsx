import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { useNumberChoice } from '../../shared/NumberPicker';

/**
 * "Message on WhatsApp" (owner, 19 Dec 2026): start a WhatsApp chat with someone in our records who has not written to
 * us. Outside the 24 hours the approved first message goes ("Hi …, this is Laboura. We tried to reach you…"); then the
 * chat opens in WhatsApp so the agent continues when they reply. POST /whatsapp/start.
 */
export function StartWhatsAppButton({ kind, id, label = '💬 Message on WhatsApp' }: { kind: 'job_seeker' | 'business' | 'referral'; id: string; /** A shorter name for a crowded row (the work card says "💬 WhatsApp"). */ label?: string }) {
  const toast = useToast();
  const to = useScreenPath();
  const navigate = useNavigate();
  // A referral partner has no extra numbers; a business or job seeker with several is asked which number.
  const choice = useNumberChoice(kind === 'referral' ? 'business' : kind, id, 'whatsapp', kind !== 'referral');
  const start = useMutation({
    mutationFn: () => api.post<{ conversationId: string; sent: boolean; windowOpen: boolean }>('/whatsapp/start', { subjectType: kind, subjectId: id, ...(choice.extraNumberId ? { extraNumberId: choice.extraNumberId } : {}) }),
    onSuccess: (r) => {
      toast.success(r.sent ? 'First WhatsApp message sent. You can chat when they reply.' : 'Chat is open: write to them now.');
      navigate(`${to('CA18-WhatsApp')}?c=${encodeURIComponent(r.conversationId)}`);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not start the WhatsApp chat. Try again.'),
  });
  return (
    <>
      {choice.picker}
      <Button onClick={() => start.mutate()} loading={start.isPending}>
        {label}
      </Button>
    </>
  );
}
