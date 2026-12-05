import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppSignupBadgeFor } from '../../shared/AppSignupBadge';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { downloadTextFile } from '../../../lib/csv';
import { formatDateIST, formatDateTimeIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { formatMobile } from '../../../lib/format/phone';
import { useRecordsPortal } from '../_kit/records';
import { AssignmentLine, type Assignment } from '../_kit/assign';
import { StuckBox } from '../../shared/StuckBox';
import { ProfileHero } from '../_kit/photos';
import { ActionButton, CorrectNameButton } from '../_kit/actions';
import { useAuth } from '../../../auth/AuthProvider';
import { BanButton, LegalAcceptanceCard } from '../_kit/legal';
import { Kv, Timeline, dateOrDash, humanize } from '../_kit/kit';
import { SEEKER_STATUS, guaranteePill, seekerStatusOf } from '../_kit/labels';
import { AadhaarCheckCard } from '../_kit/AadhaarCheck';
import { PartlyVerifiedBox, type PartlyVerified } from '../../shared/PartlyVerifiedBox';

/** CEO job seeker page — design C-JobSeeker.dc.html. */
interface Detail {
  id: string;
  code: string;
  name: string;
  phone: string;
  status: string;
  refundBeingPaid?: boolean;
  createdAt: string;
  /** 4 Dec 2026: the terms version accepted; needsReconsent → "Send terms link" (Team Lead, Manager, CEO). */
  terms?: { needsReconsent: boolean; acceptedVersion: string | null; currentVersion: string } | null;
  /** Rev 211: startsAt = when his 30 days started (paid and ID passed); paidWaitingForId while the ID check has not passed. */
  guarantee: { days: number; paidAt: string | null; startsAt?: string | null; paidWaitingForId?: boolean; daysLeft: number | null; floorPaise: number | null };
  hits: { count: number; max: number };
  offersMade: number;
  interviews: number;
  whatsappPhone?: string | null;
  /** The CEO only: a Manager's answer has no payment or refunds. */
  activation?: { amountPaise: number; at: string; utr: string | null; confirmedBy: string | null } | null;
  refunds?: { id: string; code: string; amountPaise: number; status: string; at: string }[];
  /** Every consent item he is asked for, once each (17 Nov): given (when), withdrawn (when) or not given. */
  consents?: { purpose: string; required?: boolean; granted: boolean; withdrawn: boolean; at: string | null }[];
  profile: {
    pincode?: string | null;
    dateOfBirth?: string | null;
    bestTime?: { start: string; end: string } | null;
    trades: { trade: string; years: number; primary: boolean }[];
    locality: string | null;
    travelDistanceKm: number | null;
    salaryMinPaise: number;
    salaryMaxPaise: number;
    salaryPeriod: string | null;
    shiftPreference: string | null;
    jobType: string | null;
    languages: string[];
    qualification: string | null;
    referredBy: { id: string; code: string; name: string } | null;
    registeredBy: { id: string; name: string } | null;
    heardFrom: string | null;
  };
  registration: {
    phoneVerified: boolean;
    consentsGranted: number;
    consentsAsked: number;
    consentAt: string | null;
    selfieAt: string | null;
    /** A live selfie is kept: the picture comes from .../job-seekers/:id/selfie (a short-lived private link). */
    hasSelfie?: boolean;
    idCheck: { method: string; last4?: string | null; adult?: boolean | null; status?: string; failureReason?: string | null; partlyVerified?: PartlyVerified | null } | null;
    paymentAt: string | null;
  };
  hitList: { id: string; reason: string; at: string; reversed: boolean; superseded: boolean }[];
  activity: { at: string; business: string | null; businessId: string | null; what: string; status: string; hit: boolean; rescheduledTo?: string | null; cancelReason?: string | null }[];
  placements: { id: string; code: string; status: string; business: string; joinedDate: string | null }[];
  history: { at: string; kind: string; text: string; by: string | null; detail?: string | null }[];
  /** Team Lead and Manager only: the record's section and who holds it (rev 194). */
  assignment?: Assignment;
}

/** How the ID was checked (guide, 14 Nov: Aadhaar by its Secure QR, or another government ID). */
const ID_METHOD: Record<string, string> = {
  aadhaar_qr: 'Aadhaar QR',
  aadhaar_older_check: 'Aadhaar (older check)',
  pan: 'PAN',
  driving_licence: 'Driving licence',
  voter_id: 'Voter ID',
};

/** 4 Dec 2026: why staff cancelled an interview (never a hit). */
const CANCEL_REASON: Record<string, string> = {
  business_filled_elsewhere: 'business filled it elsewhere',
  business_closed_or_unavailable: 'business closed or not available',
  vacancy_changed: 'vacancy changed',
  booked_by_mistake: 'booked by mistake',
  business_suspended: 'business suspended',
  offer_not_followed_up: 'offer not followed up',
};
const ACTIVITY: Record<string, string> = {
  offered: 'Offer sent · waiting for reply',
  confirmed: 'Interview booked',
  declined: 'Offer declined',
  no_reply: 'No reply to the offer',
  completed: 'Interview done',
  no_show: "Didn't turn up",
  no_result: 'Waiting for the owner’s result',
  cancelled: 'Booking cancelled',
  rescheduled: 'Rescheduled',
  no_pickup: 'No pickup (calls + message)',
  offer_declined: 'Offer declined',
  // S10: the legacy code is the same thing as offer_declined.
  offer_rejected: 'Offer declined',
  offer_no_reply: 'No reply to the offer',
  interview_no_show: "Didn't turn up",
  reversed: 'Hit reversed',
};

/**
 * 3 Dec 2026: the registration link goes on WhatsApp first (SMS as backup), so
 * a consent given on it reads "via the registration link". Older rows were
 * stored as "..._via_sms_link"; they read the same way.
 */
const STATUS_REASON: Record<string, string> = {
  all_required_consents_granted_via_registration_link: 'All required consents granted via the registration link',
  all_required_consents_granted_via_sms_link: 'All required consents granted via the registration link',
  all_required_consents_restored_via_registration_link: 'All required consents given again via the registration link',
  all_required_consents_restored_via_sms_link: 'All required consents given again via the registration link',
};

function historyText(e: Detail['history'][number]): string {
  const by = e.by ? ` · ${e.by}` : '';
  switch (e.kind) {
    case 'registered':
      return `Registered${by}${e.detail ? ` · ${humanize(e.detail)}` : ''}`;
    case 'call_answered':
      return `Call answered${e.detail ? ` · ${e.detail}` : ''}${by} · ${humanize(e.text)}`;
    case 'call_missed':
      return `Call not answered${by} · ${humanize(e.text)}`;
    case 'hit':
      return `Hit recorded — ${ACTIVITY[e.text] ?? humanize(e.text)}`;
    case 'hit_reversed':
      return `Hit reversed${by}${e.detail ? ` — ${e.detail}` : ''}`;
    case 'name_corrected':
      // C2-19: who corrected the name and why (the names themselves stay out of the history).
      return `Name corrected${by}${e.detail ? ` — ${e.detail}` : ''}`;
    case 'offer':
      return `Offer · ${e.detail ?? ''} · ${ACTIVITY[e.text] ?? humanize(e.text)}`;
    case 'status':
      return `Status → ${SEEKER_STATUS[e.text]?.label ?? humanize(e.text)}${by}${e.detail ? ` · ${STATUS_REASON[e.detail] ?? humanize(e.detail)}` : ''}`;
    default:
      if (e.kind.startsWith('payment_')) return `${humanize(e.kind.slice(8))} payment ${humanize(e.text).toLowerCase()} · ${e.detail ?? ''}`;
      if (e.kind.startsWith('message_')) return `${e.kind.slice(8).toUpperCase()} · ${humanize(e.text)} · ${e.detail ?? ''}`;
      return humanize(e.text);
  }
}

export default function JobSeekerDetail() {
  const { id = '' } = useParams();
  const { api: base, ceo, teamLead, to } = useRecordsPortal();
  const query = useQuery({ queryKey: [base, 'job-seeker', id], queryFn: () => api.get<Detail>(`${base}/job-seekers/${id}`) });
  const d = query.data;
  const role = useAuth().session?.staff.role;
  const toast = useToast();
  const back = { to: to('JobSeekers'), label: 'Job Seekers' };

  if (query.isPending) {
    return (
      <div className="lb-page">
        <TopBar back={back} title="Job seeker" />
        <SkeletonCard height={120} />
        <SkeletonCard height={260} />
      </div>
    );
  }
  if (query.isError || !d) {
    return (
      <div className="lb-page">
        <TopBar back={back} title="Job seeker" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const primary = d.profile.trades[0]?.trade ?? 'No trade';
  const g = d.guarantee;
  const day = g.paidAt && g.daysLeft !== null ? Math.min(g.days, g.days - g.daysLeft) : null;
  const statusLabel = seekerStatusOf(d.status, d.refundBeingPaid).label;
  const subtitle =
    g.daysLeft !== null
      ? `${primary} · ${statusLabel.toLowerCase()} · ${g.daysLeft} days left on the ${g.days}-day guarantee${
          g.daysLeft <= 15 ? (ceo ? ` — needs a suitable offer now or they can claim ${formatINR(d.activation?.amountPaise ?? 0)}.` : ' — needs a suitable offer now.') : '.'
        }`
      : g.paidWaitingForId
        ? `${primary} · paid, waiting for ID — the ${g.days} days start when the ID check passes`
        : `${primary} · ${statusLabel.toLowerCase()}`;
  const liveHits = d.hitList.filter((h) => !h.reversed && !h.superseded);
  // A Manager's answer carries no payments or refunds (no money for Managers).
  const refundsActive = (d.refunds ?? []).filter((r) => !['failed', 'rejected', 'reversed'].includes(r.status));
  const activation = d.activation ?? null;

  // "Export record" is for Managers and above (owner decision 4 Dec 2026): the Team Lead portal has no
  // export route, and the file comes from the server's audited export (GET <portal>/job-seekers/:id/export).
  const exportRecord = async () => {
    try {
      const record = await api.get<Detail>(`${base}/job-seekers/${d.id}/export`);
      downloadTextFile(`${d.code}.json`, JSON.stringify(record, null, 2), 'application/json', { serverLogged: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not export the record');
    }
  };

  return (
    <div className="lb-page">
      <TopBar
        back={back}
        title={`${d.name} · ${d.code}`}
        titleBadge={<AppSignupBadgeFor type="job_seeker" id={d.id} />}
        subtitle={subtitle}
        actions={
          <div className="ceo-actions">
            <AssignmentLine assignment={d.assignment} kind="job_seeker" id={d.id} name={d.name} />
            {!teamLead && <Button onClick={() => void exportRecord()}>Export record</Button>}
            {/* 5 Dec (Team Lead plan M-1): the Team Lead reverses a wrong hit for his own team (AGENTS.md §6);
                the server checks the team, and a third removal on one job seeker goes to the Manager. */}
            <ActionButton
              label="Reverse a hit"
              title="Reverse a hit"
              description={
                teamLead
                  ? 'Only when the hit was recorded wrongly. The Manager and the CEO are told, and your reason is kept in the audit log. A third hit removal on one job seeker goes to the Manager.'
                  : 'Only when the hit was recorded wrongly. The CEO and the Manager are told, and the reason is kept in the audit log.'
              }
              disabled={liveHits.length === 0}
              choice={{ label: 'Which hit', options: liveHits.map((h) => ({ value: h.id, label: `${formatDateIST(h.at)} · ${ACTIVITY[h.reason] ?? humanize(h.reason)}` })) }}
              reason
              run={({ reason, choice }) => api.post(`/job-seeker-hits/${choice}/reverse`, { reversalReason: reason })}
              success="Hit reversed"
            />
            {ceo && (
              <ActionButton
                label="Approve refund early"
                title="Approve the ₹499 refund"
                variant="primary"
                description="The software checks the refund rules first (30 days over, no suitable offer turned down, refund-check call recorded). If they are not met, it tells you why."
                // CEO check 5 Dec 2026 (NB-07): not for someone placed, closed, deactivated or refunded, or with no 30-day clock.
                disabled={!activation || refundsActive.length > 0 || ['placed', 'closed', 'deactivated', 'refunded'].includes(d.status) || !(g.startsAt ?? null) || g.daysLeft === null}
                reason={{ label: 'Note (optional)' }}
                run={({ reason }) => api.post(`/job-seekers/${d.id}/refund`, reason ? { reason } : {})}
                success="Refund approved — Finance pays it and records the UTR"
              />
            )}
            {ceo && g.paidWaitingForId && (
              <ActionButton
                label="Refund requested (ID not verified)"
                title="Refund requested by the job seeker (ID not verified)"
                description="Only when they contacted us and asked. Under 18, or an ID that could not be verified: the full ₹499 goes back to whoever paid. Never for a forged or altered ID."
                disabled={!activation || refundsActive.length > 0}
                reason={{ label: 'Note (optional)' }}
                run={({ reason }) => api.post(`/job-seekers/${d.id}/refund`, { idNotVerified: true, ...(reason ? { reason } : {}) })}
                success="Refund approved — Finance pays it to whoever paid"
              />
            )}
            {(role === 'ceo' || role === 'manager' || role === 'team_lead') && <CorrectNameButton jobSeekerId={d.id} currentName={d.name} />}
            {(role === 'ceo' || role === 'manager') && <BanButton subjectType="job_seeker" subjectId={d.id} name={d.name} />}
          </div>
        }
      />
      {/* Photo at the top of the profile, the name and the ID under it (rev 198). */}
      <ProfileHero kind="job_seeker" id={d.id} name={d.name} code={d.code} hasPhoto={d.registration.hasSelfie} />
      {/* 21 Nov (rev 204): owner, step and the matching button, in every portal's scope. */}
      <StuckBox kind="job_seeker" id={d.id} />
      {d.terms?.needsReconsent && (role === 'ceo' || role === 'manager' || role === 'team_lead') && (
        <SendTermsLinkBox jobSeekerId={d.id} firstName={d.name.split(/\s+/)[0] ?? d.name} terms={d.terms} />
      )}

      <LegalAcceptanceCard subjectType="job_seeker" subjectId={d.id} />
      <StatGrid>
        <StatTile
          label={g.daysLeft !== null ? `${g.days}-day guarantee · ${g.daysLeft} days left` : `${g.days}-day guarantee`}
          value={day !== null ? `Day ${Math.max(1, day)} of ${g.days}` : g.paidWaitingForId ? 'Paid, waiting for ID' : 'Not started'}
          tone={g.daysLeft !== null && g.daysLeft <= 5 ? 'orange' : 'cyan'}
        />
        <StatTile label="Hits" value={`${d.hits.count} of ${d.hits.max}`} tone={d.hits.count >= d.hits.max - 1 ? 'gold' : 'royal'} />
        <StatTile label="Offers made" value={d.offersMade} tone="royal" />
        <StatTile label="Interviews" value={d.interviews} tone="navy" />
        {ceo ? (
          <>
            <StatTile
              label={activation ? `Paid ${formatDateIST(activation.at)}${activation.utr ? ` · UTR ${activation.utr.slice(0, 4)}…` : ''}` : 'Not paid yet'}
              value={activation ? formatINR(activation.amountPaise) : '—'}
              tone="good"
            />
            <StatTile label="Refunds" value={refundsActive.length} tone={refundsActive.length ? 'red' : 'royal'} />
          </>
        ) : (
          <StatTile label="Registration" value={g.paidWaitingForId ? 'Paid, waiting for ID' : d.registration.paymentAt ? 'Complete' : 'In progress'} tone="good" />
        )}
      </StatGrid>

      <div className="two-col">
        <Card title="Profile">
          <Kv
            rows={[
              [
                'Phone',
                <>
                  {d.phone.includes('*') ? d.phone : formatMobile(d.phone.replace(/^\+91/, ''))} ·{' '}
                  <span className="ceo-sub">{ceo ? 'full number shown to the CEO; every view is logged' : 'last 4 digits; calls go through the calling system'}</span>
                </>,
              ],
              ...(d.whatsappPhone && d.whatsappPhone !== d.phone ? ([['WhatsApp', d.whatsappPhone]] as [string, string][]) : []),
              ['Best time to call', d.profile.bestTime ? `${d.profile.bestTime.start} – ${d.profile.bestTime.end}` : '—'],
              ['Date of birth', d.profile.dateOfBirth ? formatDateIST(d.profile.dateOfBirth) : '—'],
              ['Trade', d.profile.trades.map((t) => `${t.trade} · ${t.years} yr${t.years === 1 ? '' : 's'}`).join(' · ') || '—'],
              [
                'Area',
                `${d.profile.locality ?? '—'}${d.profile.pincode ? ` · ${d.profile.pincode}` : ''}${d.profile.travelDistanceKm ? ` · travels up to ${d.profile.travelDistanceKm} km` : ''}`,
              ],
              [
                'Expected salary',
                `${formatINR(d.profile.salaryMinPaise)} – ${formatINR(d.profile.salaryMaxPaise).replace('₹', '')} ${d.profile.salaryPeriod === 'daily' ? 'a day' : 'a month'}${g.floorPaise ? ` · guarantee floor ${formatINR(g.floorPaise)}` : ''}`,
              ],
              ['Shift / type', [humanize(d.profile.shiftPreference), humanize(d.profile.jobType)].join(' · ')],
              ['Speaks', d.profile.languages.join(', ') || '—'],
              ['Qualification', d.profile.qualification ? humanize(d.profile.qualification) : '—'],
              [
                'Referred by',
                d.profile.referredBy ? (
                  <Link to={to('C-Partner', { id: d.profile.referredBy.id })}>
                    {d.profile.referredBy.code} · {d.profile.referredBy.name}
                  </Link>
                ) : (
                  '—'
                ),
              ],
              ['Registered by', `${d.profile.registeredBy?.name ?? '—'} · ${formatDateIST(d.createdAt)}${d.profile.heardFrom ? ` · ${humanize(d.profile.heardFrom)}` : ''}`],
            ]}
          />
        </Card>
        <Card title="Registration">
          <Kv
            rows={[
              ['Phone verified', d.registration.phoneVerified ? <StatusPill tone="good">Verified by OTP</StatusPill> : <StatusPill tone="warn">Not yet</StatusPill>],
              [
                `Consent (${d.registration.consentsGranted} of ${d.registration.consentsAsked || d.registration.consentsGranted})`,
                d.registration.consentAt ? <StatusPill tone="good">{formatDateTimeIST(d.registration.consentAt)}</StatusPill> : <StatusPill tone="muted">Not given</StatusPill>,
              ],
              ['Selfie', d.registration.selfieAt ? <StatusPill tone="good">{formatDateTimeIST(d.registration.selfieAt)}</StatusPill> : <StatusPill tone="muted">Not taken</StatusPill>],
              [
                'ID check',
                d.registration.idCheck?.last4 !== undefined && !d.registration.idCheck?.status ? (
                  <StatusPill tone="good">
                    {ID_METHOD[d.registration.idCheck.method] ?? humanize(d.registration.idCheck.method)}
                    {d.registration.idCheck.last4 ? ` · last 4: ${d.registration.idCheck.last4}` : ''}
                    {d.registration.idCheck.adult ? ' · 18+' : ''}
                  </StatusPill>
                ) : d.registration.idCheck?.partlyVerified ? (
                  <StatusPill tone="warn">{d.registration.idCheck.partlyVerified.status}</StatusPill>
                ) : d.registration.idCheck ? (
                  <StatusPill tone={d.registration.idCheck.status === 'failed' ? 'danger' : 'warn'}>
                    {humanize(d.registration.idCheck.status)}
                    {d.registration.idCheck.failureReason ? ` · ${humanize(d.registration.idCheck.failureReason)}` : ''}
                  </StatusPill>
                ) : (
                  <StatusPill tone="muted">Not started</StatusPill>
                ),
              ],
              ceo
                ? [
                    `${formatINR(activation?.amountPaise ?? 49900)} payment`,
                    activation ? (
                      <StatusPill tone="good">
                        {formatDateIST(activation.at)} · {activation.confirmedBy === 'bank_feed' ? 'bank matched' : humanize(activation.confirmedBy)}
                      </StatusPill>
                    ) : (
                      <StatusPill tone="muted">Not paid</StatusPill>
                    ),
                  ]
                : ['Registration fee', d.registration.paymentAt ? <StatusPill tone="good">Confirmed {formatDateIST(d.registration.paymentAt)}</StatusPill> : <StatusPill tone="muted">Not yet</StatusPill>],
              ['Status', <StatusPill tone={seekerStatusOf(d.status, d.refundBeingPaid).tone}>{statusLabel}</StatusPill>],
              ['Guarantee', guaranteePill(g.daysLeft)],
            ]}
          />
          <PartlyVerifiedBox info={d.registration.idCheck?.partlyVerified} />
          {(d.consents ?? []).length > 0 && (
            <div className="ceo-note" style={{ marginTop: 8 }} data-testid="consent-items">
              <div>Consent items</div>
              <ul className="ceo-list" aria-label="Consent items">
                {(d.consents ?? []).map((c) => (
                  <li key={c.purpose}>
                    {humanize(c.purpose)}
                    {c.required === false ? ' (optional)' : ''} ·{' '}
                    <StatusPill tone={c.granted ? 'good' : c.withdrawn ? 'danger' : 'muted'}>
                      {c.granted ? `Given${c.at ? ` ${formatDateTimeIST(c.at)}` : ''}` : c.withdrawn ? `Withdrawn${c.at ? ` ${formatDateTimeIST(c.at)}` : ''}` : 'Not given'}
                    </StatusPill>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <AadhaarCheckCard jobSeekerId={d.id} />
      </div>

      <div className="two-col">
        <Card title="Offers, interviews and hits" flush>
          <div className="scrollx">
            <table>
              <caption className="sr-only">Offers, interviews and hits</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Business</th>
                  <th scope="col">What happened</th>
                  <th scope="col">Hit</th>
                </tr>
              </thead>
              <tbody>
                {d.activity.map((a, i) => (
                  <tr key={i}>
                    <td>{dateOrDash(a.at)}</td>
                    <td>{a.businessId ? <Link to={to('C-Business', { id: a.businessId })}>{a.business}</Link> : '—'}</td>
                    <td>
                      {a.what && a.businessId ? `${a.what} · ` : ''}
                      {ACTIVITY[a.status] ?? ACTIVITY[a.what] ?? humanize(a.status)}
                      {a.status === 'rescheduled' && a.rescheduledTo ? ` to ${formatDateTimeIST(a.rescheduledTo)}` : ''}
                      {a.status === 'cancelled' && a.cancelReason ? ` · ${CANCEL_REASON[a.cancelReason] ?? humanize(a.cancelReason)}` : ''}
                    </td>
                    <td>{a.hit ? <StatusPill tone="crit">Hit</StatusPill> : a.status === 'reversed' ? <StatusPill tone="muted">Reversed</StatusPill> : <StatusPill tone="muted">Not a hit</StatusPill>}</td>
                  </tr>
                ))}
                {d.activity.length === 0 && (
                  <tr>
                    <td colSpan={4} className="ceo-sub">
                      No offers, interviews or hits yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {d.placements.length > 0 && (
            <div className="ceo-note" style={{ padding: '8px 16px' }}>
              Placements:{' '}
              {d.placements.map((p) => (
                <Link key={p.id} to={to('C-Placement', { id: p.id })} style={{ marginRight: 10 }}>
                  {p.code} · {p.business}
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card title="History">
          <Timeline events={d.history.map((e) => ({ at: e.at, text: historyText(e), tone: e.kind === 'hit' ? 'var(--gold-raw)' : e.kind.startsWith('payment') ? 'var(--good)' : undefined }))} />
        </Card>
      </div>
    </div>
  );
}

/**
 * 4 Dec 2026 (live test): someone on older terms can book no interview and accept no offer until they
 * accept the new version on their link. A Team Lead (own team), a Manager (own tree) or the CEO sends
 * that link here — the same route as the agents' "Send terms link" (POST /consent/links), audited.
 */
function SendTermsLinkBox({ jobSeekerId, firstName, terms }: { jobSeekerId: string; firstName: string; terms: { acceptedVersion: string | null; currentVersion: string } }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const send = async (channel: 'whatsapp' | 'sms') => {
    setBusy(true);
    try {
      await api.post('/consent/links', { jobSeekerId, channel });
      toast.success(channel === 'sms' ? 'Terms link sent by SMS' : 'Terms link sent on WhatsApp');
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Could not send the link. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="warn" role="status" data-testid="send-terms-link-box">
      <strong>
        {firstName} accepted terms {terms.acceptedVersion ?? 'an older version'} · version {terms.currentVersion} is new.
      </strong>{' '}
      No interview can be booked and no offer accepted until {firstName} accepts it on the link (a 1-minute step).
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <Button size="compact" variant="primary" loading={busy} onClick={() => void send('whatsapp')}>
          Send terms link
        </Button>
        <Button size="compact" disabled={busy} onClick={() => void send('sms')}>
          Send by SMS
        </Button>
      </div>
    </div>
  );
}
