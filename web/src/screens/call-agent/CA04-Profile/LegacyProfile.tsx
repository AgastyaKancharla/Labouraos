import { Link, useParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { ProfileGrid, ProfileSection, ProfileTop, BusinessTracker, useFeePlanText, type ProfileFact } from '../../../components/profile';
import { DeleteProfileButton } from '../../../components/DeleteProfile/DeleteProfile';
import { AppSignupBadgeFor } from '../../shared/AppSignupBadge';
import { businessTypeLabel } from '../_registration/businessTypes';
import '../_registration/registration.css';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { useScreenPath } from '../../../portals/PortalContext';
import { useProfile, type BusinessProfile, type Profile, type ReferralProfile, type SeekerProfile } from '../_lib/api';
import { whyText } from '../_lib/format';
import { SignupHelpBox } from '../_lib/SignupHelpBox';
import { StuckBox } from '../../shared/StuckBox';
import { FirstHireCard } from '../../shared/FirstHireCard';
import { AgentChecksSection } from '../../shared/RegistrationStatus';
import { NoWhatsAppToggle } from '../_lib/NoWhatsApp';
import { StartWhatsAppButton } from '../_lib/StartWhatsApp';
import { History } from '../_lib/ProfileParts';
import { useCallActions } from '../_lib/useCallActions';
import { MyWorkTodayButton } from '../_lib/WorkListAside';
import { ExtraNumbersSection } from '../../shared/ExtraNumbers';
import { PaymentProofBox } from '../../shared/PaymentProofBox';

/**
 * The old full profile — designs CA04-Profile and CA04b — kept for businesses and referral partners until their own page
 * (job seekers now open the one-page profile, see ./index.tsx). Opened from Home, search or a call: why the
 * person is on the list, Call (through the calling system, at any time of
 * day — his best time is shown, never a lock: owner, 5 Dec 2026), details or the businesses he was
 * introduced to, at a glance, best matching jobs and the history.
 */
export default function LegacyPersonProfile() {
  const { id = '' } = useParams();
  const t = useT();
  const profile = useProfile(id);
  const data = profile.data;
  return (
    <div className="lb-page lb-ca">
      {/* Owner, 20 Dec 2026: the profile uses the full width; "My work today" opens from the top bar. */}
      <TopBar title={data?.name ?? t('screen.CA04-Profile')} titleHidden actions={<MyWorkTodayButton currentId={data?.id} />} />
      <div className="lb-ca-main pf-page">
        {profile.error && <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />}
        {!data && !profile.error && <SkeletonCard height={320} />}
        {data && data.type !== 'job_seeker' && <ProfileBody profile={data} />}
      </div>
    </div>
  );
}

function callBlockReason(profile: Profile, t: ReturnType<typeof useT>): string | null {
  if (profile.contactBlocks?.includes('do_not_call')) return t('ca.locked.do_not_call');
  if (!profile.attendanceAvailable) return t('ca.blocked.not_available');
  return null;
}

function ProfileBody({ profile }: { profile: Exclude<Profile, SeekerProfile> }) {
  const t = useT();
  const to = useScreenPath();
  const { call, placing } = useCallActions();
  // 30 Nov: a business is called through its contact person ("Call Murugan", not "Call Sri" from "Sri Sai Tea Stall").
  const callee = profile.type === 'business' && profile.contactName ? profile.contactName : profile.name;
  const first = callee.split(/\s+/)[0] ?? callee;
  const blocked = callBlockReason(profile, t);
  const feePlan = useFeePlanText(profile.type === 'business' ? profile.id : undefined);
  const purpose = profile.onList?.call ?? { purpose: 'general', relatedType: null, relatedId: null };
  const placeCall = () =>
    call({ subjectType: profile.type, subjectId: profile.id, purpose: purpose.purpose, relatedType: purpose.relatedType, relatedId: purpose.relatedId });

  const facts = factsOf(profile, t, feePlan);
  const statusText = profile.type === 'business' ? (profile.verificationStatus ?? '') : profile.type === 'referral' ? t('ca.ref.referred', { referred: profile.referred, joined: profile.joined }) : '';

  return (
    <>
      <ProfileTop
        name={profile.name}
        code={profile.code}
        badge={<AppSignupBadgeFor type={profile.type} id={profile.id} />}
        status={statusText ? <span className="tag tn">{statusText}</span> : undefined}
        facts={facts}
        next={
          <>
            {profile.onList && (
              <div className={profile.onList.priority ? 'warn' : 'lb-ca-why'}>
                <strong>{t('ca.profile.why')}</strong> {whyText(profile.onList, t)}
              </div>
            )}
            {profile.contactBlocks?.map((kind) => (
              <div key={kind} className="warn" role="status">{t(`ca.block.${kind}`)}</div>
            ))}
            <SignupHelpBox item={profile.onList} />
            <StuckBox kind={profile.type} id={profile.id} />
            <NoWhatsAppToggle kind={profile.type} id={profile.id} />
          </>
        }
        tracker={profile.type === 'business' ? <BusinessTracker businessId={profile.id} /> : undefined}
        actions={
          <>
            <Button variant="primary" onClick={placeCall} loading={placing} disabled={Boolean(blocked)}>
              ☎ {t('ca.profile.call', { name: first })}
            </Button>
            <StartWhatsAppButton kind={profile.type} id={profile.id} />
            {profile.type === 'business' && (
              <Link className="btn bs lb-btn" to={`${to('CA09-AddVacancy')}?business=${encodeURIComponent(profile.code)}`}>{t('ca.addVacancy')}</Link>
            )}
            {profile.type !== 'referral' && <DeleteProfileButton kind={profile.type} id={profile.id} code={profile.code} />}
            {blocked && <p className="sub" role="status" style={{ flexBasis: '100%', margin: 0 }}>{blocked}</p>}
            <p className="sub" style={{ flexBasis: '100%', margin: 0 }}>{t('ca.profile.callingNote')}</p>
          </>
        }
      />

      <ProfileGrid>
        {profile.type === 'business' && <BusinessDetails profile={profile} />}
        {profile.type === 'business' && (
          <div className="pf-section--wide">
            <FirstHireCard businessId={profile.id} viewer="agent" canChoosePlan={(profile.verificationStatus ?? 'lead') === 'lead'} />
          </div>
        )}
        {profile.type === 'referral' && <ReferralDetails profile={profile} />}
        {/* Owner, 21 Dec 2026: up to 3 extra numbers (manager, partner, family…), each with a Call through the calling system. */}
        {profile.type !== 'referral' && (
          <ExtraNumbersSection
            subjectType={profile.type}
            subjectId={profile.id}
            callBlocked={blocked}
            onCall={(extraNumberId) => call({ subjectType: profile.type, subjectId: profile.id, purpose: 'general', extraNumberId })}
          />
        )}
        {/* Owner, 27 Dec 2026: what a customer says about a payment (the 12-digit UPI number): a note only, never marks anyone paid. */}
        {profile.type === 'business' && <PaymentProofBox subjectType={profile.type} subjectId={profile.id} />}
        {/* Owner, 18 Dec 2026: what the CEO's profile shows about registration, now as compact checks (the steps are in the tracker above). */}
        {profile.type !== 'referral' && <AgentChecksSection refId={profile.id} title={t('profile.sec.checks')} />}
        <History rows={profile.history} />
      </ProfileGrid>
    </>
  );
}

/** The few facts that matter, at the top (owner, 20 Dec 2026). Empty ones are left out. */
function factsOf(profile: Exclude<Profile, SeekerProfile>, t: ReturnType<typeof useT>, feePlan: string | null): ProfileFact[] {
  if (profile.type === 'business') {
    const hiring = profile.openVacancies.map((v) => `${v.roleTitle ?? v.tradeSkill} × ${v.headcount}`).join(', ');
    return [
      { label: t('profile.fact.contact'), value: [profile.contactName, profile.contactRole].filter(Boolean).join(' · ') },
      { label: t('profile.fact.phone'), value: profile.maskedPhone },
      { label: t('profile.fact.type'), value: profile.businessType ? businessTypeLabel(profile.businessType, profile.businessTypeOther) : null },
      { label: t('profile.fact.area'), value: profile.locality },
      { label: t('profile.fact.feePlan'), value: feePlan },
      { label: t('profile.fact.status'), value: profile.verificationStatus },
      { label: t('profile.fact.agent'), value: profile.accountAgent },
      { label: t('profile.fact.hiring'), value: hiring },
    ];
  }
  return [
    { label: t('profile.fact.phone'), value: profile.maskedPhone },
    { label: t('profile.fact.partnerType'), value: t(`ca.ref.kind.${profile.partnerType === 'business' ? 'business' : 'individual'}` as MessageKey) },
    { label: t('profile.fact.occupation'), value: profile.occupation },
    { label: t('profile.fact.area'), value: profile.locality },
    { label: t('profile.fact.referred'), value: t('ca.ref.referred', { referred: profile.referred, joined: profile.joined }) },
  ];
}

function BusinessDetails({ profile }: { profile: BusinessProfile }) {
  const t = useT();
  return (
    <>
      <ProfileSection title={t('profile.sec.details')}>
      <div className="row"><span>{t('ca.biz.contact')}</span><b>{[profile.contactName, profile.contactRole].filter(Boolean).join(' · ') || '—'}</b></div>
      <div className="row"><span>{t('ca.biz.status')}</span><b>{profile.verificationStatus ?? '—'}</b></div>
      <div className="row"><span>{t('ca.biz.agent')}</span><b>{profile.accountAgent ?? t('ca.biz.agentNone')}</b></div>
      </ProfileSection>
      <ProfileSection title={t('ca.biz.vacancies')} count={profile.openVacancies.length}>
      {profile.openVacancies.length === 0 && <p className="sub">{t('ca.biz.noVacancies')}</p>}
      {profile.openVacancies.map((v) => (
        <div className="row" key={v.id}>
          <span>{v.roleTitle ?? v.tradeSkill}</span>
          <span className="tag tb">
            {[
              v.code,
              t('ca.biz.headcount', { count: v.headcount }),
              v.status === 'draft' || v.status === 'awaiting_confirmation' ? t('ca.biz.waitingOwner') : v.status === 'pending_tl_check' ? t('ca.biz.waitingCheck') : null,
            ].filter(Boolean).join(' · ')}
          </span>
        </div>
      ))}
      </ProfileSection>
    </>
  );
}

function ReferralDetails({ profile }: { profile: ReferralProfile }) {
  const t = useT();
  return (
    <ProfileSection title={t('profile.sec.details')}>
      <div className="row"><span>{t('ca.ref.type')}</span><b>{t(`ca.ref.kind.${profile.partnerType === 'business' ? 'business' : 'individual'}` as MessageKey)}</b></div>
      <div className="row"><span>{t('ca.ref.results')}</span><b>{t('ca.ref.referred', { referred: profile.referred, joined: profile.joined })}</b></div>
    </ProfileSection>
  );
}
