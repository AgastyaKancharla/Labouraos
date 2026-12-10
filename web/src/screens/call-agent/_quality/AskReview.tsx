import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST } from '../../../lib/format/date';
import { qualityKeys } from './api';

const MIN = 10;
const MAX = 300;

/**
 * "I think this score is wrong — ask for a review" (audit feedback, 9 Dec 2026). One request per audit, for 48 hours
 * after the review first reached him (the server counts it and refuses a late or second request; this box only shows
 * its words). His Team Lead and the reviewer are told and talk about it in the chat below.
 */
export function AskReview({ auditId, windowOpen, openUntil }: { auditId: string; windowOpen: boolean; openUntil: string }) {
  const t = useT();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => api.post(`/me/quality/${encodeURIComponent(auditId)}/review`, { reason: reason.trim() }),
    onSuccess: () => {
      toast.success(t('mqr.review.sent'));
      setOpen(false);
      setReason('');
      void queryClient.invalidateQueries({ queryKey: qualityKeys.detail(auditId) });
      void queryClient.invalidateQueries({ queryKey: ['me-quality'] });
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : t('mqr.review.error'));
      if (e instanceof ApiError && e.status === 409) void queryClient.invalidateQueries({ queryKey: qualityKeys.detail(auditId) });
    },
  });
  if (!windowOpen) return <p className="sub" data-testid="review-ended">{t('mqr.review.ended')}</p>;
  const ok = reason.trim().length >= MIN;
  return (
    <section className="card" aria-label={t('mqr.review.ask')} data-testid="ask-review">
      {!open ? (
        <>
          <p className="sub">{t('mqr.review.askHelp', { date: `${formatDateIST(openUntil)} ${formatTimeIST(openUntil)}` })}</p>
          <Button onClick={() => setOpen(true)}>{t('mqr.review.ask')}</Button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) send.mutate();
          }}
        >
          <label className="lbl" htmlFor="review-reason">{t('mqr.review.reason')}</label>
          <textarea id="review-reason" value={reason} maxLength={MAX} onChange={(e) => setReason(e.target.value)} />
          <span className="sub">{t('mqr.review.reasonNote', { min: MIN, count: reason.length })}</span>
          {error && <p className="sub" role="alert" style={{ color: 'var(--bad, #b3261e)' }}>{error}</p>}
          <div>
            <Button variant="primary" type="submit" disabled={!ok} loading={send.isPending}>{t('mqr.review.send')}</Button>{' '}
            <Button onClick={() => setOpen(false)}>{t('mqr.review.cancel')}</Button>
          </div>
        </form>
      )}
    </section>
  );
}
