import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { useToast } from '../../../components/Toast';
import { inyoraEn, inyoraTab } from '../../../i18n/inyora';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateTimeIST } from '../../../lib/format/date';
import { fill, type InyoraPersonRow } from './data';

const w = inyoraTab.team;

/** Called or met, not answered in the chat (owner, 30 Dec 2026): one tap takes the person off the list. Nothing is sent to them. */
export function ContactedButton({ p }: { p: InyoraPersonRow }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const name = p.name ?? inyoraEn.noName;
  const save = useMutation({
    mutationFn: () => api.post(`/whatsapp/conversations/${encodeURIComponent(p.conversationId)}/contacted`, {}),
    onSuccess: async () => {
      toast.success(fill(w.contactedDone, { name }));
      // The row goes with the new list: until then the button stays busy.
      await queryClient.invalidateQueries();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : w.contactedError),
    onSettled: () => {
      busy.current = false;
    },
  });
  return (
    <Button
      loading={save.isPending}
      aria-label={`${w.contacted}: ${name}`}
      onClick={() => {
        if (busy.current) return;
        busy.current = true;
        save.mutate();
      }}
    >
      {w.contacted}
    </Button>
  );
}

/** "Called 30 Dec 1:45 PM, no answer": so nobody calls the same person twice without knowing. */
export function LastCallLine({ p }: { p: InyoraPersonRow }) {
  if (!p.lastCall) return null;
  return <div className="ceo-sub">{fill(p.lastCall.answered ? w.calledAnswered : w.calledNoAnswer, { when: formatDateTimeIST(p.lastCall.at) })}</div>;
}
