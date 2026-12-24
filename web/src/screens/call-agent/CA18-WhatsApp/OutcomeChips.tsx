import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../lib/api/client';
import { useToast } from '../../../components/Toast';
import { isApiError } from '../../../lib/api/errors';
import { useT } from '../../../i18n/I18nProvider';
import { OutcomePicker } from '../../shared/ContactOutcome/OutcomePicker';
import { useOutcomeOptions, type OutcomePayload } from '../../shared/ContactOutcome/api';
import { useConversationAction } from './api';

/**
 * Outcome chips above the reply box (owner, 21 Dec 2026). One tap saves outcomes that need nothing more; the others open the
 * short form. The suggested chip is marked. Saving never closes the chat: only the agent closes it.
 */
export interface OutcomeDoneInfo {
  id: string;
  outcome: string;
  label: string;
  canChange: boolean;
}

export function OutcomeChips({ conversationId, suggested, noReply48h, done = null }: { conversationId: string; suggested: string | null; noReply48h: boolean; done?: OutcomeDoneInfo | null }) {
  const t = useT();
  const toast = useToast();
  const options = useOutcomeOptions();
  const save = useConversationAction<OutcomePayload>(conversationId, 'outcome');
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const list = options.data;
  if (!list) return null;
  // Outcome asked once (owner, 21 Dec 2026): already recorded since the person last wrote: one quiet line, no chips.
  if (done && !changing) {
    return (
      <div className="wa-outcome-chips" role="group" aria-label={t('co.chips.label')}>
        <p className="wa-outcome-done">
          {t('co.chips.set', { label: done.label })}
          {done.canChange && (
            <>
              {' · '}
              <button type="button" className="wa-linkbtn" onClick={() => { setError(null); setChanging(true); }}>{t('co.chips.change')}</button>
            </>
          )}
        </p>
      </div>
    );
  }
  // Changing corrects the same row (same-day own correction), it never adds a round.
  const correct = async (payload: OutcomePayload) => {
    if (!done) return;
    setBusy(true);
    try {
      await api.post(`/contact-outcomes/${encodeURIComponent(done.id)}/correct`, payload);
      setOpen(null);
      setChanging(false);
      toast.success(t('co.chips.changed'));
      void qc.invalidateQueries({ queryKey: ['whatsapp'] });
      void qc.invalidateQueries({ queryKey: ['contact-outcomes'] });
    } catch (e) {
      setError(isApiError(e) ? e.message : t('co.sweep.failed'));
    } finally {
      setBusy(false);
    }
  };
  const submit = (payload: OutcomePayload) => {
    setError(null);
    if (done) {
      void correct(payload);
      return;
    }
    save.mutate(payload, {
      onSuccess: () => {
        setOpen(null);
        toast.success(t('co.chips.saved'));
      },
      onError: (e) => setError(isApiError(e) ? e.message : t('co.sweep.failed')),
    });
  };
  return (
    <div className="wa-outcome-chips" role="group" aria-label={t('co.chips.label')}>
      <div className="wa-chips">
        {changing && (
          <button type="button" className="wa-linkbtn" onClick={() => { setChanging(false); setOpen(null); setError(null); }}>{t('co.chips.keep')}</button>
        )}
        {noReply48h && <span className="tag tg">{t('co.noReply48h')}</span>}
        {list.outcomes.map((o) => (
          <button
            key={o.code}
            type="button"
            className={`wa-chip${open === o.code || suggested === o.code ? ' on' : ''}`}
            aria-pressed={open === o.code}
            onClick={() => (o.needs === 'none' ? submit({ outcome: o.code }) : setOpen(open === o.code ? null : o.code))}
          >
            {o.label}
            {suggested === o.code ? ` · ${t('co.suggested')}` : ''}
          </button>
        ))}
      </div>
      {error && !open && <p className="vno" role="alert">{error}</p>}
      {open && <OutcomePicker key={open} compact initial={open} busy={save.isPending || busy} error={error} onSubmit={(p) => submit(p)} />}
    </div>
  );
}
