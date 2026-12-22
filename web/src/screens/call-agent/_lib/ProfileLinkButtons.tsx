import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { CopyLinkButton } from './CopyLinkButton';

/**
 * Owner, 22 Dec 2026: the consent link and the payment link, to send or copy, always on the job seeker's profile (also after
 * registration is done), so an agent can send either again. The server still refuses a payment link to someone who has paid.
 */
export function ProfileLinkButtons({ jobSeekerId, paid = false }: { jobSeekerId: string; /** Paid already: no payment links. */ paid?: boolean }) {
  const t = useT();
  const send = (kind: 'registration' | 'payment' | 'first_payment') => (channel: 'whatsapp' | 'sms') => api.post('/consent/links', { jobSeekerId, channel, kind });
  return (
    <div className="reg-links" data-testid="profile-links">
      <div className="reg-links__one">
        <SendLinkButtons testId="profile-send-registration-link" label={t('reg.status.sendLink')} run={send('registration')} memoryKey={`profile-registration:${jobSeekerId}`} />
        <CopyLinkButton jobSeekerId={jobSeekerId} kind="registration" testId="profile-copy-registration-link" />
      </div>
      {!paid && <div className="reg-links__one">
        <SendLinkButtons testId="profile-send-first-payment-link" label={t('reg.status.sendFirstPaymentLink')} run={send('first_payment')} memoryKey={`profile-first-payment:${jobSeekerId}`} />
        <CopyLinkButton jobSeekerId={jobSeekerId} kind="first_payment" testId="profile-copy-first-payment-link" />
      </div>}
      {!paid && <div className="reg-links__one">
        <SendLinkButtons testId="profile-send-payment-link" label={t('reg.status.sendPaymentLink')} run={send('payment')} memoryKey={`profile-payment:${jobSeekerId}`} />
        <CopyLinkButton jobSeekerId={jobSeekerId} kind="payment" testId="profile-copy-payment-link" />
      </div>}
    </div>
  );
}
