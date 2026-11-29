import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { callWorkKeys, type CallState } from './api';

/**
 * Call test mode (29 Nov): the pretend phone system never reports anything, so
 * the server offers these on the test server only (`testMode` on the call). Each
 * button pretends what the phone system would report, and the screen moves on
 * exactly as it would after a real report. Never shown with real calling.
 */
export function CallTestButtons({ call }: { call: CallState }) {
  const t = useT();
  const qc = useQueryClient();
  const pretend = useMutation({
    mutationFn: (outcome: 'answered' | 'no_answer' | 'ended') => api.post(`/calls/${call.id}/test-mode`, { outcome }),
    onSettled: () => void qc.invalidateQueries({ queryKey: callWorkKeys.call(call.id) }),
  });
  if (!call.testMode || call.final) return null;
  return (
    <div className="lb-calltest" role="group" aria-label={t('ca.callTest.title')}>
      <strong>{t('ca.callTest.title')}</strong>
      <span>{t('ca.callTest.note')}</span>
      <span className="lb-calltest__buttons">
        {!call.answered ? (
          <>
            <button type="button" className="btn bs" disabled={pretend.isPending} onClick={() => pretend.mutate('answered')}>
              {t('ca.callTest.answered')}
            </button>
            <button type="button" className="btn bs" disabled={pretend.isPending} onClick={() => pretend.mutate('no_answer')}>
              {t('ca.callTest.noAnswer')}
            </button>
          </>
        ) : (
          !call.endedAt && (
            <button type="button" className="btn bs" disabled={pretend.isPending} onClick={() => pretend.mutate('ended')}>
              {t('ca.callTest.ended')}
            </button>
          )
        )}
      </span>
    </div>
  );
}
