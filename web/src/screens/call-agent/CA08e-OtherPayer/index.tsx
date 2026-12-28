import { SendLinkButtons, notSent, sentResultKey, sentResultVars, type SendChannel } from '../../../components/SendLinkButtons';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { PayerNumberPicker } from '../../shared/PayLinks/ToNumberPicker';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Modal } from '../../../components/Modal';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { SelectField } from '../../../components/fields';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isValidMobile } from '../../../lib/format/phone';
import { useScreenPath } from '../../../portals/PortalContext';
import { qk, useJobSeekerStatus } from '../_registration/api';
import { choiceOptions } from '../_registration/kit';
import { PAYER_RELATIONS } from '../_registration/options';
import '../_registration/registration.css';

/**
 * Send payment link to another number — design CA08e-OtherPayer. The payer
 * sees only his first name, JS- ID and ₹499; the link works for the minutes set
 * in Settings (15 by default).
 */
export default function OtherPayer() {
  const t = useT();
  const { id = '' } = useParams();
  const to = useScreenPath();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const status = useJobSeekerStatus(id);
  const [mobile, setMobile] = useState('');
  const [relation, setRelation] = useState('');
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = status.data;
  const first = s?.name.split(/\s+/)[0] ?? '';
  const minutes = s?.paymentOnlyLinkMinutes ?? 15;
  // Rev 211: Consent → Selfie → Payment → ID check — someone else can pay once consent and selfie are done.
  // Owner, 21 Dec 2026: on a consent-only link the selfie is not asked, so consent alone is enough.
  const reached = s ? [s.steps.consent, ...(s.selfieIdRequired === false ? [] : [s.steps.selfie])].every((step) => step.state === 'done') : true;

  // Rev 211: "Send on WhatsApp" (SMS as backup) or "Send by SMS"; the toast says which carried it.
  const send = (channel: SendChannel) =>
    api.post<{ expiresAt: string; validMinutes?: number; sentBy?: string | null }>(`/job-seekers/${s!.id}/payment-only-link`, { phone: mobile, relation: relation || undefined, channel });
  const afterSend = (res: unknown, channel: SendChannel) => {
    const key = sentResultKey(channel, res);
    if (notSent(res)) {
      setError(t(key, sentResultVars(res)));
      return;
    }
    toast.success(`${t('reg.payer.sent', { minutes: (res as { validMinutes?: number } | undefined)?.validMinutes ?? minutes })} ${t(key)}`);
    void queryClient.invalidateQueries({ queryKey: qk.jobSeeker(id) });
    navigate(to('CA08c-InProgress', { id }));
  };

  return (
    <div className="reg">
      <TopBar icon="payments" iconTone="gold" title={t('reg.payer.title')} subtitle={t('reg.payer.subtitle', { name: first || '…' })} />
      <Card className="fg" as="div">
        {s && <PayerNumberPicker subjectId={s.id} value={mobile} onChange={setMobile} />}
        <SelectField label={t('reg.payer.who')} value={relation} onChange={setRelation} options={choiceOptions(t, PAYER_RELATIONS)} />
      </Card>
      <div className="warn">{t('reg.payer.warn', { minutes })}</div>
      {!reached && (
        <div className="warn" role="alert">
          {t('reg.payer.notYet')}
        </div>
      )}
      {error && (
        <div className="warn" role="alert">
          {error}
        </div>
      )}
      <div className="reg-actions">
        <SendLinkButtons sentTimes label={t('reg.payer.send')} run={send} onSent={afterSend} disabled={!s || !reached || !isValidMobile(mobile)} />
        <CopyLinkButton copyPath={`/job-seekers/${s?.id ?? ''}/payment-only-link/copy`} copyBody={{ phone: mobile, ...(relation ? { relation } : {}) }} disabled={!s || !reached || !isValidMobile(mobile)} testId="payer-copy-link" />
        <Button onClick={() => setPreview(true)}>{t('reg.payer.see')}</Button>
        <ButtonLink to={to('CA08c-InProgress', { id })}>{t('common.cancel')}</ButtonLink>
      </div>
      <Modal open={preview} onClose={() => setPreview(false)} title={t('reg.payer.see')}>
        <p>{t('reg.payer.preview', { name: first, code: s?.code ?? '' })}</p>
      </Modal>
    </div>
  );
}
