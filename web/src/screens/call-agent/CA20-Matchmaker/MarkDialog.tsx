import { useState } from 'react';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { useMarkChasing, type ChaseTask } from './api';

/** "Mark chasing": a note and when to call next, kept on the chase task (the server checks it is his own). */
export function MarkDialog({ task, onClose }: { task: ChaseTask | null; onClose: () => void }) {
  return task ? <Form key={task.taskId} task={task} onClose={onClose} /> : null;
}

function Form({ task, onClose }: { task: ChaseTask; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const mark = useMarkChasing();
  const [note, setNote] = useState(task.note ?? '');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    setError(null);
    mark.mutate(
      { taskId: task.taskId, note: note.trim() || undefined, nextCallAt: next ? new Date(next).toISOString() : undefined },
      {
        onSuccess: () => { toast.success(t('mm.mark.saved')); onClose(); },
        onError: (e) => setError(e instanceof Error ? e.message : String(e)),
      },
    );
  };
  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!mark.isPending}
      title={t('mm.mark.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mark.isPending}>{t('mm.result.cancel')}</Button>
          <Button onClick={save} disabled={!note.trim() && !next} loading={mark.isPending}>{t('mm.mark.save')}</Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="sub">{t('mm.mark.hint')}</p>
        <label className="lbl">
          {t('mm.mark.note')}
          <textarea className="inp" rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="lbl">
          {t('mm.mark.next')}
          <input className="inp" type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        {error && <div className="warn" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}
