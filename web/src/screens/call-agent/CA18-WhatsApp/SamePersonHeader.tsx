import { Button } from '../../../components/Button';
import { SamePersonStrip, useContactSummary } from '../../../components/SamePersonStrip';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { isApiError } from '../../../lib/api/errors';
import { useCallActions } from '../_lib/useCallActions';
import { useCallById, type Thread } from './api';
import { recordToCall } from './helpers';

/**
 * Owner, 21 Dec 2026 ("same person"): under the chat's name, what the missed calls and calls of this person say, and a Call
 * button that rings from here (no copy and paste). The call goes the same way as "Call now" in the actions drawer: a person
 * on a record through the record, any other number through the server.
 */
export function SamePersonHeader({ thread: c, senior }: { thread: Thread; senior: boolean }) {
  const t = useT();
  const toast = useToast();
  const { call, placing } = useCallActions();
  const callNew = useCallById((id) => `/whatsapp/conversations/${encodeURIComponent(id)}/call`);
  const q = useContactSummary({ conversationId: c.id });
  const canCall = c.canAct && !senior;
  const startCall = () => {
    if (c.person) {
      call({ subjectType: c.person.type, subjectId: c.person.id, purpose: 'general' });
      return;
    }
    callNew.mutate(c.id, {
      onSuccess: () => toast.success(t('wa.calling')),
      onError: (e) => {
        const record = recordToCall(e);
        if (record) call({ ...record, purpose: 'general' });
        else toast.error(isApiError(e) ? e.message : t('error.server'));
      },
    });
  };
  if (!q.data && !canCall) return null;
  return (
    <div className="sps-head">
      {q.data && <SamePersonStrip summary={q.data} hide={{ chat: true }} />}
      {canCall && (
        <Button variant="primary" className="lb-ca-small" loading={callNew.isPending} disabled={placing} onClick={startCall}>
          📞 {t('wa.callHeader')}
        </Button>
      )}
    </div>
  );
}
