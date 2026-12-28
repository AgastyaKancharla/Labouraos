import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { callWorkKeys, useCallState } from '../../call-agent/_lib/api';
import { SkeletonCard } from '../../../components/Skeleton';
import { isMatchCall } from '../matchmaker-desk/match-call';
import { FitsLine, MatchOutcome } from './MatchOutcomeForm';
import { OutcomePicker } from './OutcomePicker';
import type { OutcomePayload } from './api';

interface OutcomeFormProps {
  callId: string;
  profileCode: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
  onSaved: (primary: boolean) => void;
  /** Show the grey "Save & call next" button (CA05). The gate leaves it out: it never dials. */
  withCallNext?: boolean;
  showLinks?: boolean;
}

/**
 * The outcome after any answered call (owner, 21 Dec 2026): the same list as chats and partner leads, shown even when the
 * caller has no record. The next call is refused by the server until it is saved (409 OUTCOME_REQUIRED).
 *
 * Used by the call page (CA05) and by the full-screen outcome gate. Saving never dials: `onSaved(primary)` decides where the
 * agent goes (`primary` is the main Save button; false is "Save & call next", offered only when `onSavedAndNext` is given).
 * `showLinks` adds "Book interview" and "Withdraw" for a call with a record (CA05 only: the gate never leaves its page).
 */
export function CallOutcomeForm(props: OutcomeFormProps) {
  const { callId, onSaved } = props;
  // Which questions the box shows depends on why the call happened (owner, 28 Dec 2026). The same box is used on the call
  // page and in the full-screen "outcome needed" box, so a forgotten outcome shows the same job questions.
  const call = useCallState(callId);
  const c = call.data;
  const normal = <NormalOutcome {...props} />;
  if (call.isPending) return <SkeletonCard height={220} />;
  if (c?.subjectId && isMatchCall(c) && (c.subjectType === 'job_seeker' || c.subjectType === 'business')) {
    return <MatchOutcome callId={callId} subjectType={c.subjectType} subjectId={c.subjectId} onSaved={() => onSaved(true)} normal={normal} />;
  }
  if (c?.subjectId && c.subjectType === 'job_seeker' && c.direction === 'inbound') {
    return <FitsLine callId={callId} jobSeekerId={c.subjectId} onSaved={() => onSaved(true)} normal={normal} />;
  }
  return normal;
}

function NormalOutcome({ callId, profileCode, relatedType, relatedId, onSaved, withCallNext, showLinks = true }: OutcomeFormProps) {
  const t = useT();
  const toast = useToast();
  const to = useScreenPath();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (payload: OutcomePayload) => api.post(`/calls/${encodeURIComponent(callId)}/outcome`, payload),
    onSuccess: () => {
      qc.removeQueries({ queryKey: callWorkKeys.home });
      void qc.invalidateQueries({ queryKey: ['call-work'] });
      void qc.invalidateQueries({ queryKey: ['contact-outcomes'] });
    },
  });
  const submit = (payload: OutcomePayload, primary: boolean) => {
    setError(null);
    save.mutate(payload, {
      onSuccess: () => {
        toast.success(t('co.saved'));
        onSaved(primary);
      },
      onError: (err) => setError(err instanceof ApiError ? err.message : String(err)),
    });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 className="h2">{t('co.title')}</h2>
      <OutcomePicker
        busy={save.isPending}
        error={error}
        onSubmit={submit}
        submitLabel={t('ca.call.save')}
        secondaryLabel={withCallNext ? t('ca.call.saveNext') : undefined}
        extra={
          showLinks && profileCode ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Link className="btn bs lb-btn" to={`${to('CA06-BookInterview')}?person=${encodeURIComponent(profileCode)}&call=${encodeURIComponent(callId)}${relatedType === 'vacancy' && relatedId ? `&vacancy=${encodeURIComponent(relatedId)}` : ''}`}>{t('ca.call.book')}</Link>
              <Link className="btn bd lb-btn" to={`${to('CA12-Withdraw')}?jobSeeker=${encodeURIComponent(profileCode)}&call=${encodeURIComponent(callId)}`}>{t('ca.call.withdraw')}</Link>
            </div>
          ) : undefined
        }
      />
    </div>
  );
}
