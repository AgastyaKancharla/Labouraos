import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useT } from '../../../i18n/I18nProvider';
import { OutcomePicker } from './OutcomePicker';
import { outcomeKeys, type OutcomePayload } from './api';

interface SweepChat {
  conversationId: string;
  name: string | null;
  preview: string | null;
}

/**
 * End-of-day sweep (owner, 21 Dec 2026): before Log out a call agent sees the chats he replied to today that still have no
 * outcome. Soft: "Later" lets him leave anyway. Chats are never closed for him.
 */
export function useSweepBeforeLogout(enabled: boolean, finish: () => void) {
  const qc = useQueryClient();
  const [chats, setChats] = useState<SweepChat[] | null>(null);
  const start = async () => {
    if (!enabled) return finish();
    try {
      const res = await qc.fetchQuery({ queryKey: outcomeKeys.sweep, queryFn: () => api.get<{ chats: SweepChat[] }>('/contact-outcomes/sweep'), staleTime: 0 });
      if (res.chats.length === 0) return finish();
      setChats(res.chats);
    } catch {
      finish(); // the sweep is soft: never trap someone who cannot log out
    }
  };
  const modal = chats ? <EndOfDaySweep chats={chats} onDone={() => { setChats(null); finish(); }} onCancel={() => setChats(null)} /> : null;
  return { start, modal };
}

function EndOfDaySweep({ chats, onDone, onCancel }: { chats: SweepChat[]; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [left, setLeft] = useState(chats);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const save = async (id: string, payload: OutcomePayload) => {
    setBusy(id);
    setError(null);
    try {
      await api.post(`/whatsapp/conversations/${encodeURIComponent(id)}/outcome`, payload);
      setLeft((rows) => rows.filter((r) => r.conversationId !== id));
    } catch (e) {
      setError(isApiError(e) ? e.message : t('co.sweep.failed'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal
      open
      onClose={onCancel}
      title={t('co.sweep.title')}
      width={560}
      footer={
        <>
          <Button onClick={onCancel}>{t('co.sweep.stay')}</Button>
          <Button variant="primary" onClick={onDone}>{left.length === 0 ? t('co.sweep.logout') : t('co.sweep.later')}</Button>
        </>
      }
    >
      <p>{t('co.sweep.body', { count: String(left.length) })}</p>
      {left.map((c) => (
        <section key={c.conversationId} aria-label={c.name ?? c.conversationId}>
          <strong>{c.name ?? t('co.sweep.unnamed')}</strong>
          {c.preview ? <span> · {c.preview}</span> : null}
          <OutcomePicker compact busy={busy === c.conversationId} error={error} submitLabel={t('co.save')} onSubmit={(p) => void save(c.conversationId, p)} />
        </section>
      ))}
    </Modal>
  );
}
