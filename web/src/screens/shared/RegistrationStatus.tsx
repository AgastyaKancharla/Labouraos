import { useBusinessCheckRequired } from '../../lib/api/serverFeatures';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../components/Card';
import { StatusPill } from '../../components/Badge';
import { SkeletonCard } from '../../components/Skeleton';
import { ErrorState } from '../../components/ErrorState';
import { api } from '../../lib/api/client';
import { ApiError } from '../../lib/api/errors';
import { formatDateIST, formatDateTimeIST } from '../../lib/format/date';
import { Kv, humanize } from '../ceo/_kit/kit';
import { BUSINESS_STATUS, businessStatusLabel, guaranteePill, seekerStatusOf } from '../ceo/_kit/labels';
import { PartlyVerifiedBox, type PartlyVerified } from './PartlyVerifiedBox';
import { ProfileSection } from '../../components/profile';

/**
 * The step-by-step registration status of a job seeker or a business, as the CEO's profile
 * shows it on the right ("Registration" / "Agreement" / "Verification"). One component for the
 * CEO, Manager and Team Lead profiles (C-JobSeeker, C-Business) and the call agent console
 * (owner, 18 Dec 2026: "like how the Registration status is shown in CEO, same in Agent
 * console"). Money rows are passed in only by the CEO's page; the agent's answer
 * (GET /call-work/people/:ref/registration-status) carries no amount at all.
 */

/** How the ID was checked (guide, 14 Nov: Aadhaar by its Secure QR, or another government ID). */
export const ID_METHOD: Record<string, string> = {
  aadhaar_qr: 'Aadhaar QR',
  aadhaar_older_check: 'Aadhaar (older check)',
  pan: 'PAN',
  driving_licence: 'Driving licence',
  voter_id: 'Voter ID',
};

export interface SeekerRegistration {
  phoneVerified: boolean;
  consentsGranted: number;
  consentsAsked: number;
  consentAt: string | null;
  selfieAt: string | null;
  hasSelfie?: boolean;
  /** last4 null: passed, digits not shown to this viewer (call agents). */
  idCheck: { method: string; last4?: string | null; adult?: boolean | null; status?: string; failureReason?: string | null; partlyVerified?: PartlyVerified | null } | null;
  paymentAt: string | null;
}

export interface ConsentItem {
  purpose: string;
  required?: boolean;
  granted: boolean;
  withdrawn: boolean;
  at: string | null;
}

export interface SeekerRegistrationView {
  status: string;
  refundBeingPaid?: boolean;
  guarantee: { daysLeft: number | null };
  registration: SeekerRegistration;
  consents?: ConsentItem[];
}

/** The rows of the job seeker's "Registration" card. `paymentRow` replaces the fee row (the CEO's, with the amount). */
export function SeekerRegistrationSteps({
  d,
  paymentRow,
  showPartlyVerified = true,
}: {
  d: SeekerRegistrationView;
  paymentRow?: [ReactNode, ReactNode];
  /** The agent's pages show the partly-verified box already (with what to tell him): not twice. */
  showPartlyVerified?: boolean;
}) {
  const r = d.registration;
  const status = seekerStatusOf(d.status, d.refundBeingPaid);
  return (
    <>
      <Kv
        rows={[
          ['Phone verified', r.phoneVerified ? <StatusPill tone="good">Checked with a code</StatusPill> : <StatusPill tone="warn">Not yet</StatusPill>],
          [
            `Consent (${r.consentsGranted} of ${r.consentsAsked || r.consentsGranted})`,
            r.consentAt ? <StatusPill tone="good">{formatDateTimeIST(r.consentAt)}</StatusPill> : <StatusPill tone="muted">Not given</StatusPill>,
          ],
          ['Selfie', r.selfieAt ? <StatusPill tone="good">{formatDateTimeIST(r.selfieAt)}</StatusPill> : <StatusPill tone="muted">Not taken</StatusPill>],
          ['ID check', idCheckPill(r.idCheck)],
          paymentRow ?? ['Registration fee', r.paymentAt ? <StatusPill tone="good">Confirmed {formatDateIST(r.paymentAt)}</StatusPill> : <StatusPill tone="muted">Not yet</StatusPill>],
          ['Status', <StatusPill tone={status.tone}>{status.label}</StatusPill>],
          ['Guarantee', guaranteePill(d.guarantee.daysLeft)],
        ]}
      />
      {showPartlyVerified && <PartlyVerifiedBox info={r.idCheck?.partlyVerified} />}
      <ConsentItemsList consents={d.consents} />
    </>
  );
}

/** "Consent items": each item he is asked for, once, with when it was given or withdrawn. */
export function ConsentItemsList({ consents }: { consents: ConsentItem[] | undefined }) {
  const list = consents ?? [];
  if (list.length === 0) return null;
  return (
    <div className="ceo-note" style={{ marginTop: 8 }} data-testid="consent-items">
      <div>Consent items</div>
      <ul className="ceo-list" aria-label="Consent items">
        {list.map((c) => (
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
  );
}

/**
 * Owner, 20 Dec 2026 (profile layout): the job seeker's step tracker now shows consent, selfie, ID and
 * payment, so the old "Registration" card is gone. What the tracker does not carry stays here, compact:
 * phone verified, how the ID was checked (method and last 4 for those who see it), the registration fee
 * (the CEO's row carries the amount, UTR and who confirmed it) and the consent items.
 */
export function SeekerChecks({
  d,
  paymentRow,
  showPartlyVerified = false,
}: {
  d: SeekerRegistrationView;
  paymentRow?: [ReactNode, ReactNode];
  showPartlyVerified?: boolean;
}) {
  const r = d.registration;
  return (
    <>
      <Kv
        rows={[
          ['Phone verified', r.phoneVerified ? <StatusPill tone="good">Checked with a code</StatusPill> : <StatusPill tone="warn">Not yet</StatusPill>],
          [`Consent (${r.consentsGranted} of ${r.consentsAsked || r.consentsGranted})`, r.consentAt ? <StatusPill tone="good">{formatDateTimeIST(r.consentAt)}</StatusPill> : <StatusPill tone="muted">Not given</StatusPill>],
          ['ID check', idCheckPill(r.idCheck)],
          paymentRow ?? ['Registration fee', r.paymentAt ? <StatusPill tone="good">Confirmed {formatDateIST(r.paymentAt)}</StatusPill> : <StatusPill tone="muted">Not yet</StatusPill>],
        ]}
      />
      {showPartlyVerified && <PartlyVerifiedBox info={r.idCheck?.partlyVerified} />}
      <ConsentItemsList consents={d.consents} />
    </>
  );
}

function idCheckPill(idCheck: SeekerRegistration['idCheck']): ReactNode {
  if (idCheck && idCheck.last4 !== undefined && !idCheck.status) {
    return (
      <StatusPill tone="good">
        {ID_METHOD[idCheck.method] ?? humanize(idCheck.method)}
        {idCheck.last4 ? ` · last 4: ${idCheck.last4}` : ''}
        {idCheck.adult ? ' · 18+' : ''}
      </StatusPill>
    );
  }
  if (idCheck?.partlyVerified) return <StatusPill tone="warn">{idCheck.partlyVerified.status}</StatusPill>;
  if (idCheck) {
    return (
      <StatusPill tone={idCheck.status === 'failed' ? 'danger' : 'warn'}>
        {humanize(idCheck.status)}
        {idCheck.failureReason ? ` · ${humanize(idCheck.failureReason)}` : ''}
      </StatusPill>
    );
  }
  return <StatusPill tone="muted">Not started</StatusPill>;
}

export interface BusinessAgreementView {
  signedAt: string;
  signedName: string | null;
  signedRole?: string | null;
  version: string;
  feePercent?: number;
  gstPercent?: number;
  noBypassMonths: number;
  noBypassPenaltyPercent?: number;
}

export interface BusinessVerificationView {
  /** 27 Dec 2026: a warning only; absent on an older server, null for households and home businesses. */
  googleListing?: 'matched' | 'not_picked' | 'name_differs' | null;
  household: boolean;
  runsFromHome: boolean;
  autoCheck: { status: string; checkedAt: string | null; verifiedAutomatically: boolean; distanceMeters: number | null; reasons: { code: string; ok: boolean; detail: string }[]; failed: string[] } | null;
  proofs: { key: string; label: string; given: boolean; valid: boolean; detail: string | null }[];
}

/** The rows of the business's "Agreement" card. `ceo`: the fee terms (money) are the CEO's only. */
export function agreementRows(agreement: BusinessAgreementView, callRecordingConsent: boolean | null, ceo: boolean): [ReactNode, ReactNode][] {
  return [
    ['Signed', <StatusPill tone="good">{`${formatDateIST(agreement.signedAt)}${agreement.signedName ? ` · by ${agreement.signedName}` : ''}`}</StatusPill>],
    [
      'Version',
      ceo
        ? `${agreement.version} · fee ${agreement.feePercent}% + GST · no-bypass ${agreement.noBypassMonths} months + ${agreement.noBypassPenaltyPercent}%`
        : `${agreement.version} · no-bypass ${agreement.noBypassMonths} months`,
    ],
    ['Call-recording consent', callRecordingConsent ? <StatusPill tone="good">Given</StatusPill> : <StatusPill tone="warn">Not recorded</StatusPill>],
  ];
}

export const AGREEMENT_NOT_SIGNED = 'Not signed yet — no candidate is shown until the contact person signs with the code sent to their phone.';

/** The rows of the business's "Verification" card (the automatic check and the proofs). */
export function verificationRows(v: BusinessVerificationView, checkRequired = true): [ReactNode, ReactNode][] {
  return [
    ...(v.googleListing === 'not_picked' || v.googleListing === 'name_differs'
      ? ([['Google listing', <StatusPill tone="warn">{v.googleListing === 'name_differs' ? 'Not matched to a Google listing (the name differs)' : 'Not matched to a Google listing'}</StatusPill>]] as [string, ReactNode][])
      : []),
    [
      'Automatic check',
      v.household
        ? checkRequired ? 'Household: verification visit and Team Lead check' : 'Household: not needed'
        : v.autoCheck
          ? v.autoCheck.status === 'passed'
            ? `Passed${v.autoCheck.checkedAt ? ` ${formatDateIST(v.autoCheck.checkedAt)}` : ''}${v.autoCheck.verifiedAutomatically ? ' · verified automatically' : ''}`
            : v.autoCheck.failed.length
              ? `Did not pass: ${v.autoCheck.failed.join('; ')}`
              : 'Did not pass'
          : 'Not run yet (runs after the agreement)',
    ],
    ...(v.proofs.length ? ([['Proofs', v.proofs.map((p) => `${p.label}: ${p.valid ? 'valid' : p.given ? 'not valid' : 'not given'}`).join(' · ')]] as [string, string][]) : []),
    ...(v.autoCheck?.distanceMeters != null || v.proofs.length ? ([['Shop photo to Maps pin', v.autoCheck?.distanceMeters != null ? `${v.autoCheck.distanceMeters} m` : '—']] as [string, string][]) : []),
    ...(v.runsFromHome ? ([['Workplace', "Inside the owner's home: first meeting by phone or at the Laboura office"]] as [string, string][]) : []),
  ];
}

// ---------------------------------------------------------------- call agent console

interface AgentSeekerStatus extends SeekerRegistrationView {
  type: 'job_seeker';
  id: string;
  code: string;
  name: string;
}

interface AgentBusinessStatus {
  type: 'business';
  id: string;
  code: string;
  name: string;
  status: string;
  check: { label: string; onboardedBy: { name: string } | null } | null;
  suspension: { since: string | null; until: string | null; permanent: boolean } | null;
  noDocuments: boolean;
  accountAgent: { id: string; name: string | null } | null;
  agreement: BusinessAgreementView | null;
  callRecordingConsent: boolean | null;
  verification: BusinessVerificationView;
  /** M2: a business the agent does not hold comes without the signer and the proofs. */
  detailsLimited: boolean;
}

export type AgentRegistrationStatus = AgentSeekerStatus | AgentBusinessStatus;

export const agentRegistrationStatusKey = (ref: string) => ['call-work', 'registration-status', ref] as const;

/**
 * The call agent's "Registration status" card on a job seeker or business he opens: the same
 * steps as the CEO's profile, from GET /call-work/people/:ref/registration-status (call agents
 * only; the server decides what he may see). Refreshes every 15 seconds while he looks at it.
 */
export function AgentRegistrationStatusCard({ refId }: { refId: string }) {
  const q = useQuery({
    queryKey: agentRegistrationStatusKey(refId),
    queryFn: () => api.get<AgentRegistrationStatus>(`/call-work/people/${encodeURIComponent(refId)}/registration-status`),
    enabled: Boolean(refId),
    refetchInterval: 15_000,
    // It refreshes every 15 seconds anyway.
    retry: false,
  });
  const title = 'Registration status';
  if (q.isPending) return <SkeletonCard height={200} />;
  // Not his to see (a matchmaker-lane agent on a job seeker): nothing, like the profile itself.
  if (q.error instanceof ApiError && q.error.status === 403) return null;
  if (q.isError || !q.data) {
    return (
      <Card title={title}>
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </Card>
    );
  }
  const d = q.data;
  return (
    <Card title={title}>
      <div data-testid="registration-status">{d.type === 'job_seeker' ? <SeekerRegistrationSteps d={d} showPartlyVerified={false} /> : <BusinessRegistrationSteps d={d} />}</div>
    </Card>
  );
}

/**
 * The call agent's compact checks on CA04 (profile layout, 20 Dec 2026): the same data as the old
 * "Registration status" card, minus the steps the tracker at the top of the page now shows. A job
 * seeker: phone, ID check, fee and consent items. A business: status, agreement and verification rows.
 * Same route, same rules: a record he may not see (403) shows nothing.
 */
export function AgentChecksSection({ refId, title }: { refId: string; title: string }) {
  const q = useQuery({
    queryKey: agentRegistrationStatusKey(refId),
    queryFn: () => api.get<AgentRegistrationStatus>(`/call-work/people/${encodeURIComponent(refId)}/registration-status`),
    enabled: Boolean(refId),
    refetchInterval: 15_000,
    retry: false,
  });
  if (q.isPending) return <SkeletonCard height={120} />;
  if (q.error instanceof ApiError && q.error.status === 403) return null;
  if (q.isError || !q.data) {
    return (
      <ProfileSection title={title}>
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </ProfileSection>
    );
  }
  const d = q.data;
  return (
    <ProfileSection title={title} testId="registration-status">
      {d.type === 'job_seeker' ? <SeekerChecks d={d} /> : <BusinessRegistrationSteps d={d} />}
    </ProfileSection>
  );
}

function BusinessRegistrationSteps({ d }: { d: AgentBusinessStatus }) {
  const checkRequired = useBusinessCheckRequired();
  // 27 Dec 2026: with no business check, "visit needed" and "not verified" are not said; the signature is what matters.
  const unchecked = !checkRequired && !d.check && ['lead', 'pending_visit', 'pending_tl_check'].includes(d.status);
  const tone = unchecked ? 'info' : BUSINESS_STATUS[d.status]?.tone ?? 'muted';
  const statusWords = unchecked ? (d.agreement ? 'Agreement signed' : 'Agreement not signed') : businessStatusLabel(d.status, d.check?.label);
  return (
    <>
      <Kv
        rows={[
          ['Status', <StatusPill tone={tone}>{statusWords}</StatusPill>],
          ...(d.check ? ([['Verification check', `${d.check.label}${d.check.onboardedBy ? ` · registered by ${d.check.onboardedBy.name}` : ' · nobody registered it'}`]] as [string, string][]) : []),
          ...(d.suspension
            ? ([['Suspended', <StatusPill tone="danger">{d.suspension.permanent ? 'Permanently' : `Until ${d.suspension.until ? formatDateIST(d.suspension.until) : '—'}`}</StatusPill>]] as [string, ReactNode][])
            : []),
          ['Account agent', d.accountAgent?.name ?? 'Not assigned'],
          ...(d.noDocuments ? ([['Documents', checkRequired ? 'No documents (Team Lead approval before any candidate)' : 'No documents']] as [string, string][]) : []),
        ]}
      />
      <h3 className="lbl" style={{ marginTop: 12 }}>Agreement</h3>
      {d.agreement ? <Kv rows={agreementRows(d.agreement, d.callRecordingConsent, false)} /> : <p className="ceo-sub">{AGREEMENT_NOT_SIGNED}</p>}
      <h3 className="lbl" style={{ marginTop: 12 }}>Verification</h3>
      <Kv rows={verificationRows(d.verification, checkRequired)} />
      {d.detailsLimited && <p className="ceo-sub" style={{ marginTop: 8 }}>The signer and the proofs show only to the business's own agent.</p>}
    </>
  );
}
