import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { useT } from '../i18n/I18nProvider';

/**
 * 3 Dec test round (Agastya: "take a corporate approach"): starting work on a day of
 * approved leave cancels that day of the leave, so it is asked first. "Stay on leave"
 * keeps the leave and signs out ("Enjoy your leave — you've been signed out."): nobody stays
 * signed in on a leave day without attendance. Only the two buttons close it.
 */
export function LeaveStartDialog({ open, onStay, onConfirm, busy }: { open: boolean; onStay: () => void; onConfirm: () => void; busy: boolean }) {
  const t = useT();
  return (
    <Modal
      open={open}
      onClose={() => undefined}
      dismissible={false}
      title={t('att.onLeave.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onStay} disabled={busy}>
            {t('att.onLeave.stay')}
          </Button>
          <Button variant="primary" onClick={onConfirm} loading={busy}>
            {t('att.onLeave.confirm')}
          </Button>
        </>
      }
    >
      <p className="lb-att-modal-text">{t('att.onLeave.body')}</p>
    </Modal>
  );
}
