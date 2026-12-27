import { CopyLinkButton } from './CopyLinkButton';
import { Button } from '../../../components/Button';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api/errors';
import { useResendRegistration, type SeekerProfile } from './api';

/**
 * A job seeker who accepted an older terms version: no interview can be booked and no offer
 * accepted until he accepts the new one on his link (RECONSENT_REQUIRED). The box says so and
 * sends his link, which opens on "We've updated our terms" (POST /consent/links).
 */
export function TermsUpdateBox({ profile }: { profile: SeekerProfile }) {
  const toast = useToast();
  const send = useResendRegistration();
  const terms = profile.terms;
  if (!terms?.needsReconsent) return null;
  const first = profile.name.split(' ')[0] ?? profile.name;
  const go = (channel: 'whatsapp' | 'sms') =>
    send.mutate(
      { jobSeekerId: profile.id, channel },
      {
        onSuccess: () => toast.success(channel === 'sms' ? 'Terms link sent by SMS' : 'Terms link sent on WhatsApp'),
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not send the link. Try again.'),
      },
    );
  return (
    <div className="warn" role="status" data-testid="terms-update-box">
      <strong>
        {first} accepted terms {terms.acceptedVersion ?? 'an older version'} · version {terms.currentVersion} is new.
      </strong>{' '}
      No interview can be booked and no offer accepted until {first} accepts it on the link (a 1-minute step).
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <Button size="compact" variant="primary" loading={send.isPending} onClick={() => go('whatsapp')}>
          Send terms link
        </Button>
        <CopyLinkButton copyPath="/consent/links/copy" copyBody={{ jobSeekerId: profile.id, kind: 'registration' }} testId="terms-copy-link" />
        <Button size="compact" disabled={send.isPending} onClick={() => go('sms')}>
          Send by SMS
        </Button>
      </div>
    </div>
  );
}
