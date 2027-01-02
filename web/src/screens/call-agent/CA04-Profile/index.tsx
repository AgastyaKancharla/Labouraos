import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatDayMonthIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { useProfile, type BusinessProfile as AgentBusiness, type SeekerProfile } from '../_lib/api';
import { followUpKindLabel, whyText } from '../_lib/format';
import { NoWhatsAppToggle } from '../_lib/NoWhatsApp';
import { SignupHelpBox } from '../_lib/SignupHelpBox';
import { TermsUpdateBox } from '../_lib/TermsUpdateBox';
import { MyWorkTodayButton } from '../_lib/WorkListAside';
import { PartlyVerifiedBox } from '../../shared/PartlyVerifiedBox';
import { BusinessProfile } from '../../shared/profiles/business/BusinessProfile';
import { JobSeekerProfile } from '../../shared/profiles/job-seeker/JobSeekerProfile';
import LegacyPersonProfile from './LegacyProfile';

/**
 * The call agent's profile route (CA04 and CA04b), picked by what the record is: a job seeker opens the one-page profile
 * (owner, 28 Dec 2026), with why they are on the agent's list and what is due above it; a business
 * opens the one-page business profile, and a referral partner the page as before.
 */
export default function PersonProfile() {
  const { id = '' } = useParams();
  const t = useT();
  const profile = useProfile(id);
  if (profile.data?.type === 'job_seeker') return <SeekerPage profile={profile.data} />;
  if (profile.data?.type === 'business') return <BusinessPage profile={profile.data} />;
  if (profile.data) return <LegacyPersonProfile />;
  // The error is shown here: mounting the old page on a failed read would ask again and swap the two for ever.
  return (
    <div className="lb-page lb-ca">
      <TopBar title={t('screen.CA04-Profile')} titleHidden />
      {profile.isError ? <ErrorState error={profile.error} onRetry={() => void profile.refetch()} /> : <SkeletonCard height={320} />}
    </div>
  );
}

function BusinessPage({ profile }: { profile: AgentBusiness }) {
  const t = useT();
  const item = profile.onList;
  const blocked = profile.contactBlocks?.includes('do_not_call') ? t('ca.locked.do_not_call') : !profile.attendanceAvailable ? t('ca.blocked.not_available') : null;
  const purpose = item?.call ?? { purpose: 'general', relatedType: null, relatedId: null };
  return (
    <BusinessProfile
      id={profile.id}
      agent={{
        title: <MyWorkTodayButton currentId={profile.id} />,
        call: { subjectType: 'business', subjectId: profile.id, purpose: purpose.purpose, relatedType: purpose.relatedType, relatedId: purpose.relatedId },
        callBlocked: blocked,
        banners: (
          <div className="lb-ca" style={{ display: 'grid', gap: 8 }} data-testid="agent-banners">
            {item && (
              <div className={item.priority ? 'warn' : 'lb-ca-why'}>
                <strong>{t('ca.profile.why')}</strong> {whyText(item, t)}
              </div>
            )}
            {profile.contactBlocks?.map((kind) => (
              <div key={kind} className="warn" role="status">{t(`ca.block.${kind}` as MessageKey)}</div>
            ))}
            <SignupHelpBox item={item} />
            <NoWhatsAppToggle kind="business" id={profile.id} />
          </div>
        ),
      }}
    />
  );
}

function SeekerPage({ profile }: { profile: SeekerProfile }) {
  const t = useT();
  const to = useScreenPath();
  const now = useNow();
  const [params] = useSearchParams();
  const item = profile.onList;
  const followUp = Boolean(params.get('followUp')) || item?.kind === 'follow_up' || item?.kind === 'refund_check';
  // Not answered the recording question yet: call anyway, as a general call (the server makes it the consent call).
  // Answered and not given: no call.
  const noConsent = !profile.glance.callRecordingConsent;
  const withdrawn = noConsent && Boolean(profile.glance.callRecordingAnswered);
  const blocked = profile.contactBlocks?.includes('do_not_call')
    ? t('ca.locked.do_not_call')
    : !profile.attendanceAvailable
      ? t('ca.blocked.not_available')
      : withdrawn
        ? 'They took back (or refused) consent for call recording, so we cannot call them.'
        : null;
  const general = { purpose: 'general', relatedType: null, relatedId: null };
  const purpose =
    (noConsent && item?.call.purpose !== 'consent_explain' ? general : item?.call) ??
    (profile.liveOffer ? { purpose: 'offer', relatedType: 'interview', relatedId: profile.liveOffer.interviewId } : general);
  const liked = item?.detail.likedVacancyId;
  return (
    <JobSeekerProfile
      id={profile.id}
      agent={{
        title: <MyWorkTodayButton currentId={profile.id} />,
        call: { subjectType: 'job_seeker', subjectId: profile.id, purpose: purpose.purpose, relatedType: purpose.relatedType, relatedId: purpose.relatedId },
        callBlocked: blocked,
        banners: (
          <div className="lb-ca" style={{ display: 'grid', gap: 8 }} data-testid="agent-banners">
            {item && (
              <div className={item.priority ? 'warn' : 'lb-ca-why'}>
                <strong>{t('ca.profile.why')}</strong> {whyText(item, t)}
              </div>
            )}
            {followUp && profile.followUpDue && (
              <div className="lb-ca-why" data-testid="follow-up-due">
                <strong>{t('ca.status.followUpDue')}:</strong>{' '}
                {new Date(profile.followUpDue.dueAt) <= now ? t('ca.today') : formatDayMonthIST(profile.followUpDue.dueAt)} · {followUpKindLabel(profile.followUpDue.kind, t)}
              </div>
            )}
            {profile.contactBlocks?.map((kind) => (
              <div key={kind} className="warn" role="status">{t(`ca.block.${kind}` as MessageKey)}</div>
            ))}
            <SignupHelpBox item={item} />
            <PartlyVerifiedBox info={profile.partlyVerified} />
            {profile.terms?.needsReconsent && <TermsUpdateBox profile={profile} />}
            <NoWhatsAppToggle kind="job_seeker" id={profile.id} />
          </div>
        ),
        actions: liked ? (
          <Link className="b" data-testid="book-liked" to={`${to('CA06-BookInterview')}?person=${encodeURIComponent(profile.code)}&vacancy=${encodeURIComponent(String(liked))}`}>
            {t('ca.profile.bookLiked', { trade: String(item?.detail.likedTrade ?? ''), business: String(item?.detail.likedBusiness ?? '') })}
          </Link>
        ) : undefined,
      }}
    />
  );
}
