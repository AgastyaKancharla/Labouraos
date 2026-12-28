import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { ProfileGrid, ProfileSection, ProfileTop, BusinessTracker, SeekerTracker, useFeePlanText, type ProfileFact } from '../../../components/profile';
import { DeleteProfileButton } from '../../../components/DeleteProfile/DeleteProfile';
import { AppSignupBadgeFor } from '../../shared/AppSignupBadge';
import { businessTypeLabel } from '../_registration/businessTypes';
import '../_registration/registration.css';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatDateIST, formatDayMonthIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { useJobs, useProfile, type BusinessProfile, type Profile, type ReferralProfile, type SeekerProfile, type WorkItem } from '../_lib/api';
import { clock12, followUpKindLabel, salaryRange, whyText } from '../_lib/format';
import { SignupHelpBox } from '../_lib/SignupHelpBox';
import { StuckBox } from '../../shared/StuckBox';
import { PartlyVerifiedBox } from '../../shared/PartlyVerifiedBox';
import { FirstHireCard } from '../../shared/FirstHireCard';
import { AgentChecksSection } from '../../shared/RegistrationStatus';
import { NoWhatsAppToggle } from '../_lib/NoWhatsApp';
import { StartWhatsAppButton } from '../_lib/StartWhatsApp';
import { BestJobs, feeLabel, Glance, History } from '../_lib/ProfileParts';
import { useCallActions } from '../_lib/useCallActions';
import { TermsUpdateBox } from '../_lib/TermsUpdateBox';
import { MyWorkTodayButton } from '../_lib/WorkListAside';
import { InterviewChangeButtons, RescheduledTo } from '../../../interviews/InterviewChange';
import { AskToRemoveHit } from '../../../hits/AskToRemoveHit';
import { ExtraNumbersSection } from '../../shared/ExtraNumbers';
import { PaymentProofBox } from '../../shared/PaymentProofBox';
import { ManualHitButton } from '../../../hits/ManualHitButton';
import { JobSeekerPayLinks } from '../../shared/PayLinks/JobSeekerPayLinks';

/**
 * The one full profile — designs CA04-Profile and CA04b-FollowUpProfile.
 * Opened from Home, My follow-ups, search or an incoming call: why the
 * person is on the list, Call (through the calling system, at any time of
 * day — his best time is shown, never a lock: owner, 5 Dec 2026), details or the businesses he was
 * introduced to, at a glance, best matching jobs and the history.
 */
export default function PersonProfile() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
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
        {data && <ProfileBody profile={data} followUpView={Boolean(params.get('followUp')) || isFollowUp(data.onList)} />}
      </div>
    </div>
  );
}

function isFollowUp(item: WorkItem | null): boolean {
  return item?.kind === 'follow_up' || item?.kind === 'refund_check';
}

function callBlockReason(profile: Profile, t: ReturnType<typeof useT>): string | null {
  if (profile.contactBlocks?.includes('do_not_call')) return t('ca.locked.do_not_call');
  if (!profile.attendanceAvailable) return t('ca.blocked.not_available');
  if (profile.type === 'job_seeker') {
    if (!profile.glance.callRecordingConsent && profile.onList?.call.purpose !== 'consent_explain') return t('ca.locked.no_call_consent');
  }
  return null;
}

const SEEKER_STATUSES = ['lead', 'consented', 'pending_activation', 'paid_waiting_id', 'active', 'paused', 'deactivated', 'placed', 'closed', 'refunded'];

function ProfileBody({ profile, followUpView }: { profile: Profile; followUpView: boolean }) {
  const t = useT();
  const to = useScreenPath();
  const { call, placing } = useCallActions();
  // 30 Nov: a business is called through its contact person ("Call Murugan", not "Call Sri" from "Sri Sai Tea Stall").
  const callee = profile.type === 'business' && profile.contactName ? profile.contactName : profile.name;
  const first = callee.split(/\s+/)[0] ?? callee;
  const blocked = callBlockReason(profile, t);
  const feePlan = useFeePlanText(profile.type === 'business' ? profile.id : undefined);
  const purpose =
    profile.onList?.call ??
    (profile.type === 'job_seeker' && profile.liveOffer
      ? { purpose: 'offer', relatedType: 'interview', relatedId: profile.liveOffer.interviewId }
      : { purpose: 'general', relatedType: null, relatedId: null });
  const placeCall = () =>
    call({ subjectType: profile.type, subjectId: profile.id, purpose: purpose.purpose, relatedType: purpose.relatedType, relatedId: purpose.relatedId });

  const facts = factsOf(profile, t, feePlan);
  const statusText =
    profile.type === 'job_seeker'
      ? SEEKER_STATUSES.includes(profile.status)
        ? t(`ca.seekerStatus.${profile.status}` as MessageKey)
        : profile.status
      : profile.type === 'business'
        ? (profile.verificationStatus ?? '')
        : t('ca.ref.referred', { referred: profile.referred, joined: profile.joined });

  return (
    <>
      <ProfileTop
        name={profile.name}
        code={profile.code}
        badge={<AppSignupBadgeFor type={profile.type} id={profile.id} />}
        status={statusText ? <span className={`tag ${profile.type === 'job_seeker' && profile.status === 'active' ? 'tg' : 'tn'}`}>{statusText}</span> : undefined}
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
            <StuckBox kind={profile.type} id={profile.id} linksBelow={profile.type === 'job_seeker'} />
            {profile.type === 'job_seeker' && <PartlyVerifiedBox info={profile.partlyVerified} />}
            {profile.type === 'job_seeker' && profile.terms?.needsReconsent && <TermsUpdateBox profile={profile} />}
            {profile.type === 'job_seeker' && <JobSeekerPayLinks jobSeekerId={profile.id} />}
            <NoWhatsAppToggle kind={profile.type} id={profile.id} />
          </>
        }
        tracker={
          // Owner, 20 Dec 2026: one step tracker per person, the same as the registration page.
          profile.type === 'job_seeker' ? (
            <SeekerTracker id={profile.id} />
          ) : profile.type === 'business' ? (
            <BusinessTracker businessId={profile.id} />
          ) : undefined
        }
        actions={
          <>
            <Button variant="primary" onClick={placeCall} loading={placing} disabled={Boolean(blocked)}>
              ☎ {t('ca.profile.call', { name: first })}
            </Button>
            <StartWhatsAppButton kind={profile.type} id={profile.id} />
            {profile.type === 'job_seeker' && (
              <>
                <Link className="btn bs lb-btn" to={to('CA08d-SignedConsent', { id: profile.code })}>{t('ca.profile.viewConsent')}</Link>
                <Link to={to('CA08c-InProgress', { id: profile.code })} className={`tag ${profile.registration.done === profile.registration.total ? 'tg' : 'ta'}`}>
                  {profile.registration.done === profile.registration.total
                    ? t('ca.profile.registrationDone')
                    : t('ca.profile.registration', { done: profile.registration.done, total: profile.registration.total })}
                </Link>
              </>
            )}
            {profile.type === 'business' && (
              <Link className="btn bs lb-btn" to={`${to('CA09-AddVacancy')}?business=${encodeURIComponent(profile.code)}`}>{t('ca.addVacancy')}</Link>
            )}
            {profile.type === 'job_seeker' && profile.onList?.detail.likedVacancyId && (
              <Link
                className="btn bs lb-btn"
                data-testid="book-liked"
                to={`${to('CA06-BookInterview')}?person=${encodeURIComponent(profile.code)}&vacancy=${encodeURIComponent(String(profile.onList.detail.likedVacancyId))}`}
              >
                {t('ca.profile.bookLiked', { trade: String(profile.onList.detail.likedTrade ?? ''), business: String(profile.onList.detail.likedBusiness ?? '') })}
              </Link>
            )}
            {profile.type !== 'referral' && <DeleteProfileButton kind={profile.type} id={profile.id} code={profile.code} />}
            {blocked && <p className="sub" role="status" style={{ flexBasis: '100%', margin: 0 }}>{blocked}</p>}
            <p className="sub" style={{ flexBasis: '100%', margin: 0 }}>{t('ca.profile.callingNote')}</p>
          </>
        }
      />

      <ProfileGrid>
        {profile.type === 'job_seeker' && !followUpView && <LiveInterviews profile={profile} />}
        {profile.type === 'job_seeker' && (followUpView ? <FollowUpView profile={profile} /> : <SeekerDetails profile={profile} />)}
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
        {/* Owner, 26 Dec 2026: the manual "Add hit" button and the hit list (job seekers only). */}
        {profile.type === 'job_seeker' && <ManualHitButton jobSeekerId={profile.id} code={profile.code} />}
        {/* Owner, 27 Dec 2026: what a customer says about a payment (the 12-digit UPI number): a note only, never marks anyone paid. */}
        {(profile.type === 'job_seeker' || profile.type === 'business') && <PaymentProofBox subjectType={profile.type} subjectId={profile.id} />}
        {/* Owner, 18 Dec 2026: what the CEO's profile shows about registration, now as compact checks (the steps are in the tracker above). */}
        {profile.type !== 'referral' && <AgentChecksSection refId={profile.id} title={profile.type === 'business' ? t('profile.sec.checks') : t('profile.sec.consentId')} />}
        <History rows={profile.history} />
      </ProfileGrid>
    </>
  );
}

/** The few facts that matter, at the top (owner, 20 Dec 2026). Empty ones are left out. */
function factsOf(profile: Profile, t: ReturnType<typeof useT>, feePlan: string | null): ProfileFact[] {
  if (profile.type === 'job_seeker') {
    const g = profile.glance;
    const period = profile.salary.period === 'daily' ? ' a day' : ' a month';
    return [
      { label: t('profile.fact.phone'), value: profile.maskedPhone },
      { label: t('profile.fact.age'), value: profile.about?.age != null ? `${profile.about.age}${profile.about.gender ? ` · ${profile.about.gender}` : ''}` : null },
      { label: t('profile.fact.trade'), value: profile.trades.map((tr) => `${tr.trade}${tr.typedAs ? ` (said “${tr.typedAs}”)` : ''} · ${t('ca.years', { count: tr.years })}`).join(', ') },
      { label: t('profile.fact.area'), value: [profile.locality, profile.about?.pincode].filter(Boolean).join(' · ') },
      { label: t('profile.fact.salary'), value: `${salaryRange(profile.salary.minPaise, profile.salary.maxPaise)}${period}${profile.salary.warning ? ' · Check this pay' : ''}` },
      { label: t('profile.fact.languages'), value: profile.languages.join(', ') },
      { label: t('profile.fact.guarantee'), value: <span className={`tag ${g.paid ? (g.priority ? 'tr' : 'tg') : 'tn'}`}>{feeLabel(profile, t)}</span> },
      { label: t('profile.fact.hits'), value: <span className={`tag ${g.hits >= g.maxHits - 1 && g.hits > 0 ? 'tr' : 'tn'}`}>{t('ca.glance.hitsValue', { hits: g.hits, max: g.maxHits })}</span> },
      { label: t('ca.glance.bestTime'), value: `${clock12(profile.bestTime.start)} – ${clock12(profile.bestTime.end)}` },
      { label: t('profile.fact.registeredBy'), value: profile.registeredBy ? `${profile.registeredBy} · ${formatDateIST(profile.registeredAt)}` : null },
      { label: t('profile.fact.heardFrom'), value: profile.about?.heardFrom },
    ];
  }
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

/** Owner, 19 Dec 2026: every detail we take from a job seeker, on his profile. Empty ones show "—". */
function AboutRows({ profile }: { profile: SeekerProfile }) {
  const a = profile.about;
  const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? '—' : v ? 'Yes' : 'No');
  const list = (v: string[] | undefined) => (v && v.length ? v.join(', ') : '—');
  const rupees = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatINR(v));
  const period = profile.salary.period === 'daily' ? 'a day' : 'a month';
  const rows: Array<[string, string]> = [
    ['Expected salary', `${formatINR(profile.salary.minPaise)} – ${formatINR(profile.salary.maxPaise)} ${period}${profile.salary.warning ? ' · Check this pay' : ''}`],
    ['Languages', list(profile.languages)],
  ];
  if (a) {
    rows.push(
      ['Date of birth', a.dateOfBirth ? `${formatDateIST(a.dateOfBirth)}${a.age !== null ? ` (${a.age} years)` : ''}` : '—'],
      ['Gender', a.gender ?? '—'],
      ['WhatsApp number', a.whatsappNumber ?? 'Same as phone'],
      ['Area', [profile.locality, a.city].filter(Boolean).join(', ') || '—'],
      ['PIN code', a.pincode ?? '—'],
      ['Other areas he would work in', list(a.preferredLocalities)],
      ['Will move for a job', a.willingToRelocate === null || a.willingToRelocate === undefined ? 'Ask' : yesNo(a.willingToRelocate)],
      ['Needs a place to stay', yesNo(a.needsAccommodation)],
      ['Job type', a.jobType ?? '—'],
      ['Looking for work since', a.lookingSince ? formatDateIST(a.lookingSince) : '—'],
      ['Working now', yesNo(a.currentlyWorking)],
      ['Current salary', rupees(a.currentSalaryPaise)],
      ['Last job', [a.lastRole, a.lastEmployer].filter(Boolean).join(' at ') || '—'],
      ['Last salary', rupees(a.lastSalaryPaise)],
      ['Education', [a.educationLevel, a.qualification].filter(Boolean).join(' · ') || '—'],
      ['Skills', list(a.keySkills)],
      ['Certificates', list(a.certificates)],
      ['Driving licence', a.drivingLicenceType ?? '—'],
      ['Own vehicle', yesNo(a.ownVehicle)],
      ['Smartphone', yesNo(a.hasSmartphone)],
      ['Heard about us from', a.heardFrom ?? '—'],
    );
  }
  return (
    <>
      {rows.map(([label, value]) => (
        <div className="row" key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </>
  );
}

function SeekerDetails({ profile }: { profile: SeekerProfile }) {
  const t = useT();
  return (
    <>
      <ProfileSection title={t('profile.sec.details')}>
        <div className="row">
          <span>{t('ca.profile.trades')}</span>
          <b>{profile.trades.map((tr) => `${tr.trade} (${t('ca.years', { count: tr.years })})`).join(' · ') || '—'}</b>
        </div>
        <div className="row">
          <span>{t('ca.profile.travels')}</span>
          <b>{profile.travelDistanceKm !== null ? t('ca.profile.travelsValue', { km: profile.travelDistanceKm, place: profile.locality ?? '—' }) : '—'}</b>
        </div>
        <div className="row">
          <span>{t('ca.profile.shift')}</span>
          <b>{profile.shiftPreference ?? '—'}</b>
        </div>
        <div className="row">
          <span>{t('ca.profile.availableFrom')}</span>
          <b>{profile.availableFrom ? formatDateIST(profile.availableFrom) : '—'}</b>
        </div>
        <AboutRows profile={profile} />
        {profile.editLocked && <p className="sub" style={{ marginTop: 8 }}>{t('ca.profile.editLocked')}</p>}
      </ProfileSection>
      <Glance profile={profile} />
      <BestJobs profile={profile} />
    </>
  );
}

function introLabel(i: SeekerProfile['introductions'][number], t: ReturnType<typeof useT>): { text: string; tone: string } {
  if (i.result === 'not_selected') return { text: t('ca.intro.notSelected'), tone: 'tn' };
  if (i.result === 'selected') return { text: t('ca.intro.selected'), tone: 'tg' };
  if (i.needsNewTime) return { text: t('iv.status.needsNewTime'), tone: 'ta' };
  switch (i.status) {
    case 'declined':
      return { text: t('ca.intro.declined'), tone: 'tr' };
    case 'no_reply':
      return { text: t('ca.intro.noReply'), tone: 'tr' };
    case 'no_show':
      return { text: t('ca.intro.noShow'), tone: 'tr' };
    case 'offered':
      return { text: t('ca.intro.offered'), tone: 'ta' };
    case 'confirmed':
      return { text: t('ca.intro.confirmed'), tone: 'tb' };
    case 'cancelled':
      return { text: t('ca.intro.cancelled'), tone: 'tn' };
    case 'rescheduled':
      return { text: t('iv.status.rescheduled'), tone: 'tn' };
    default:
      return { text: i.status.replace(/_/g, ' '), tone: 'tn' };
  }
}

/**
 * 4 Dec 2026 (owner): his interviews that can still change — offered or booked, no result, the
 * time not over (or waiting for a new time) — with "Change time" and "Cancel interview".
 */
function LiveInterviews({ profile }: { profile: SeekerProfile }) {
  const t = useT();
  const live = profile.introductions.filter((i) => i.canChange);
  if (live.length === 0) return null;
  return (
    <ProfileSection title={t('ca.intro.title')} count={live.length} wide testId="live-interviews">
      {live.map((i) => {
        const label = introLabel(i, t);
        return (
          <div className="row" key={i.interviewId} style={{ flexWrap: 'wrap', gap: 6 }}>
            <span>
              {i.businessName} · {i.trade} · {t('ca.intro.interview', { date: formatDayMonthIST(i.slotStartsAt) })}
            </span>
            <span className={`tag ${label.tone}`}>{label.text}</span>
            <InterviewChangeButtons interviewId={i.interviewId} />
          </div>
        );
      })}
    </ProfileSection>
  );
}

function FollowUpView({ profile }: { profile: SeekerProfile }) {
  const t = useT();
  const now = useNow();
  const jobs = useJobs(profile.code, 1);
  const next = jobs.data?.jobs[0];
  const g = profile.glance;
  return (
    <>
      <ProfileSection title={t('ca.intro.title')} count={profile.introductions.length}>
        {profile.introductions.length === 0 && <p className="sub">{t('ca.intro.none')}</p>}
        {profile.introductions.map((i) => {
          const label = introLabel(i, t);
          return (
            <div className="row" key={i.interviewId}>
              <span>
                {i.businessName} · {i.trade} · {t('ca.intro.interview', { date: formatDayMonthIST(i.slotStartsAt) })}
              </span>
              <span className={`tag ${label.tone}`}>{label.text}</span>
              {/* 4 Dec 2026: "Rescheduled to <time>", and Change time / Cancel on a live interview. */}
              {i.status === 'rescheduled' && <RescheduledTo at={i.rescheduledTo} />}
              {i.canChange && <InterviewChangeButtons interviewId={i.interviewId} />}
            </div>
          );
        })}
        {next && (
          <div className="row">
            <span>{t('ca.intro.nextMatch', { job: `${next.roleTitle ?? next.trade}${next.locality ? ` · ${next.locality}` : ''} · ${t('ca.km', { km: next.distanceKm })}` })}</span>
            <span className="tag tn">{t('ca.intro.notOffered')}</span>
          </div>
        )}
      </ProfileSection>
      <ProfileSection title={t('ca.status.title')}>
        <div className="row">
          <span>{t('ca.status.registration')}</span>
          <b>{profile.registration.done === profile.registration.total ? t('ca.status.allDone') : `${profile.registration.done} / ${profile.registration.total}`}</b>
        </div>
        {g.hits > 0 && (
          <div className="row">
            <span>{t('ca.glance.hits')}</span>
            <AskToRemoveHit jobSeekerId={profile.id} hitCount={g.hits} />
          </div>
        )}
        {profile.followUpDue && (
          <div className="row">
            <span>{t('ca.status.followUpDue')}</span>
            <b>
              {new Date(profile.followUpDue.dueAt) <= now ? t('ca.today') : formatDayMonthIST(profile.followUpDue.dueAt)} · {followUpKindLabel(profile.followUpDue.kind, t)}
            </b>
          </div>
        )}
      </ProfileSection>
    </>
  );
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
