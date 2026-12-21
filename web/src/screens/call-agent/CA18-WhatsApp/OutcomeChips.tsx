import { useState } from 'react';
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
export function OutcomeChips({ conversationId, suggested, noReply48h }: { conversationId: string; suggested: string | null; noReply48h: boolean }) {
  const t = useT();
  const toast = useToast();
  const options = useOutcomeOptions();
  const save = useConversationAction<OutcomePayload>(conversationId, 'outcome');
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = options.data;
  if (!list) return null;
  const submit = (payload: OutcomePayload) => {
    setError(null);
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
      {open && <OutcomePicker key={open} compact initial={open} busy={save.isPending} error={error} onSubmit={(p) => submit(p)} />}
    </div>
  );
}
