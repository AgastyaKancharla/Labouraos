import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { stuckQueryKey, type StuckView } from '../../shared/StuckBox';
import { CopyLinkButton } from './CopyLinkButton';

/**
 * Owner, 22 Dec 2026: a job seeker's links, to send or copy (profile, chat, right after registering). "Make it easier so they
 * will not get confused": only what is still open shows. Before consent: the consent link and the ₹99 payment link. After
 * consent: the ₹99 payment link alone. Paid: a line that nothing is left to send. One payment button, always with its amount.
 */
export function ProfileLinkButtons({ jobSeekerId }: { jobSeekerId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  // The same answer the "Where they're stuck" box reads.
  const stuck = useQuery({
    queryKey: stuckQueryKey('job_seeker', jobSeekerId),
    queryFn: () => api.get<StuckView>('/profile-stuck', { query: { kind: 'job_seeker', id: jobSeekerId } }),
    enabled: Boolean(jobSeekerId),
    retry: false,
  });
  // Owner, 22 Dec 2026 (two-part fee): once the ₹99 is paid, the ₹499 button becomes "₹400 balance" (shown only while it is due).
  const balance = useQuery({
    queryKey: ['two-part-fee', 'balance', jobSeekerId],
    queryFn: () => api.get<{ balanceDue: boolean }>('/two-part-fee/balance', { query: { jobSeekerId } }),
    enabled: Boolean(jobSeekerId),
    retry: false,
  });
  if (stuck.isLoading) return null;
  const step = stuck.data?.step;
  const balanceBox = balance.data?.balanceDue ? (
    <div className="reg-links__one" data-testid="profile-balance">
      <p className="sub">{t('reg.balance.hint')}</p>
      <SendLinkButtons
        testId="profile-send-balance-link"
        label={t('reg.status.sendBalanceLink')}
        run={(channel) => api.post('/two-part-fee/balance-link', { jobSeekerId, channel })}
        onSent={() => void queryClient.invalidateQueries({ queryKey: ['two-part-fee', 'balance', jobSeekerId] })}
        memoryKey={`profile-balance:${jobSeekerId}`}
      />
      <CopyLinkButton jobSeekerId={jobSeekerId} kind="balance" testId="profile-copy-balance-link" />
    </div>
  ) : null;
  const send = (kind: 'registration' | 'first_payment') => (channel: 'whatsapp' | 'sms') => api.post('/consent/links', { jobSeekerId, channel, kind });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: stuckQueryKey('job_seeker', jobSeekerId) });
  if (step === 'closed') return null;
  if (step === 'complete') {
    return (
      <>
        <p className="sub" data-testid="profile-links-done">{t('reg.links.done')}</p>
        {balanceBox}
      </>
    );
  }
  // An answer that did not come (or a step this screen does not know) shows both: the server refuses what does not fit.
  const consentOpen = step !== 'payment';
  const paymentOpen = step !== 'id_check';
  return (
    <div className="reg-links" data-testid="profile-links">
      {consentOpen && (
        <div className="reg-links__one">
          <SendLinkButtons testId="profile-send-registration-link" label={t('reg.status.sendLink')} run={send('registration')} onSent={refresh} memoryKey={`profile-registration:${jobSeekerId}`} />
          <CopyLinkButton jobSeekerId={jobSeekerId} kind="registration" testId="profile-copy-registration-link" />
        </div>
      )}
      {paymentOpen && (
        <div className="reg-links__one">
          <SendLinkButtons testId="profile-send-first-payment-link" label={t('reg.status.sendFirstPaymentLink')} run={send('first_payment')} onSent={refresh} memoryKey={`profile-first-payment:${jobSeekerId}`} />
          <CopyLinkButton jobSeekerId={jobSeekerId} kind="first_payment" testId="profile-copy-first-payment-link" />
        </div>
      )}
      {balanceBox}
    </div>
  );
}
