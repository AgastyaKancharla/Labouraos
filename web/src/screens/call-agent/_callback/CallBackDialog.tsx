import { useState } from 'react';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { useT } from '../../../i18n/I18nProvider';
import { useNow } from '../../../lib/useNow';
import { callBackAtOf, eveningOffered, type WhenChoice } from './api';

/**
 * When to call back (quick choices or a picked date and time) and an optional short note. Used by "Call back later" on
 * the registration form and by Reschedule on the call-back list.
 */
export function CallBackDialog({
  open,
  title,
  who,
  intro,
  initialNote = '',
  saving,
  error,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  who?: string;
  intro?: string;
  initialNote?: string;
  saving: boolean;
  error?: string | null;
  onClose: () => void;
  onSave: (value: { callBackAt: string; note: string | null }) => void;
}) {
  const t = useT();
  const now = useNow(30_000);
  const evening = eveningOffered(now);
  const [choice, setChoice] = useState<WhenChoice>('hour');
  const [picked, setPicked] = useState('');
  const [note, setNote] = useState(initialNote);
  const [tried, setTried] = useState(false);
  const at = callBackAtOf(choice === 'evening' && !evening ? 'hour' : choice, now, picked);
  const choices: WhenChoice[] = evening ? ['hour', 'evening', 'tomorrow', 'pick'] : ['hour', 'tomorrow', 'pick'];

  const save = () => {
    setTried(true);
    if (!at) return;
    onSave({ callBackAt: at, note: note.trim() || null });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!saving}
      title={title}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            {t('cb.dialog.cancel')}
          </Button>
          <Button variant="primary" onClick={save} loading={saving}>
            {t('cb.dialog.save')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {who && <strong>{who}</strong>}
        {intro && <p className="sub">{intro}</p>}
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <legend className="lbl">{t('cb.dialog.when')}</legend>
          {choices.map((c) => (
            <label key={c} className="chk-row" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="radio" name="cb-when" value={c} checked={choice === c} onChange={() => setChoice(c)} />
              {t(`cb.when.${c}`)}
            </label>
          ))}
        </fieldset>
        {choice === 'pick' && (
          <label className="lbl">
            {t('cb.when.pickLabel')}
            <input className="inp" type="datetime-local" value={picked} onChange={(e) => setPicked(e.target.value)} />
          </label>
        )}
        {choice === 'pick' && tried && !at && (
          <span className="vno" role="alert">
            {t('cb.when.pickPast')}
          </span>
        )}
        <label className="lbl">
          {t('cb.dialog.note')}
          <textarea className="inp" rows={2} maxLength={200} value={note} placeholder={t('cb.dialog.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && (
          <div className="warn" role="alert">
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
