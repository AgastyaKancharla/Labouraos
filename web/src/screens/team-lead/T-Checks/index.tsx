import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { ActionButton } from '../../ceo/_kit/actions';
import { Kv, humanize } from '../../ceo/_kit/kit';
import { OwnerPhotos } from '../../ceo/_kit/photos';
import { homeBack, useRecordsPortal } from '../../ceo/_kit/records';
import { BusinessTabs } from '../../ceo/_kit/tabs';
import { CeoOverrideApprove } from '../../ceo/_kit/ceoOverride';

/**
 * Businesses and vacancies to check — Master Guide rev 211–212 (25 Nov). Every business the
 * automatic check sent here (no sampling, no limit), oldest first, with every failed reason,
 * the proofs, the distance to the Maps pin and the owner's photos; a small business also shows
 * the owner's ID, business proof, address proof and the "Video call done" step, all needed
 * before Approve. Every vacancy held for an unusual salary or many openings, with why.
 * Approve and Reject are the existing routes; "Ask for a visit" sends a field agent.
 */
interface Reason { code: string; ok: boolean; detail: string }
interface SmallBusiness {
  ownerId: { method: string | null; type: string | null; result: string | null; last4: string | null; failureReason: string | null };
  ownerIdName: string | null;
  businessProof: { given: boolean; kind: string | null; fromProofs: boolean };
  businessProofValue: string | null;
  addressProof: { submitted: boolean; docType: string | null; result: string | null };
  addressMatched: string | null;
  videoCall: { done: boolean; at: string | null };
  videoCallNote: string | null;
  photos: { selfie: boolean; workspace: boolean };
  idPhotoWaiting: boolean;
  addressPhotoWaiting: boolean;
  missing: string[];
  /** 1 Dec (owner): the same ID (type and last 4) as other business owners, job seekers or partners. */
  sameIdAs?: { businesses: string[]; otherBusinesses: number; people: number } | null;
}
export function sameIdWords(x: { businesses: string[]; otherBusinesses: number; people: number }): string {
  const parts = [
    x.businesses.length ? x.businesses.join(', ') : null,
    x.otherBusinesses ? `${x.otherBusinesses} other business${x.otherBusinesses === 1 ? '' : 'es'}` : null,
    x.people ? `${x.people} job seeker${x.people === 1 ? '' : 's'} or partner${x.people === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  return `${parts.join(' · ')} · compare the cards before approving`;
}
interface BusinessRow {
  id: string;
  code: string;
  name: string;
  area: string | null;
  type: string | null;
  since: string;
  candidatesShownMeanwhile: boolean;
  owner: string | null;
  canDecide: boolean;
  /** 5 Dec 2026 (owner): whose check it is — the onboarding agent's Team Lead, else the Manager, else the CEO. */
  checkBy?: { to: 'team_lead' | 'manager' | 'ceo'; name: string | null; label: string };
  /** Who onboarded it (the account agent, else the lead's creator); null when nobody did. */
  onboardedBy?: { name: string; role: string; ownerAccount: boolean } | null;
  /** 5 Dec 2026: a Team Lead never approves a business he onboarded himself (server refuses too). */
  approveRefusedReason?: string | null;
  /** The check is the viewer's own (the CEO for the CEO queue). */
  waitingForYou?: boolean;
  /** C2-15 (owner, 5 Dec): the CEO may approve a check routed to the CEO with a written reason. */
  ceoOverride?: { minReason: number; checks: { key: string; label: string }[] } | null;
  visit: { id: string; purpose: string; status: string } | null;
  verification: {
    household: boolean;
    runsFromHome: boolean;
    autoCheck: { status: string; checkedAt: string | null; distanceMeters: number | null; reasons: Reason[]; failed: string[] } | null;
    proofs: { key: string; label: string; given: boolean; valid: boolean; detail: string | null }[];
    mapsPlaceName: string | null;
  };
  smallBusiness: SmallBusiness | null;
  /** 1 Dec: a business without documents needs the decider's answered verification call to the owner. */
  verificationCall?: { required: boolean; answeredAt: string | null };
  /** 1 Dec (owner): how far the visit and shop photos were taken from the business's pin. */
  photosFromPin?: PhotosFromPin;
}
interface PhotosFromPin {
  pinSet: boolean;
  warnAboveMeters: number;
  farthestMeters: number | null;
  warn: boolean;
  photos: { what: 'visit_photo' | 'shop_photo'; at: string; by: string | null; meters: number }[];
}
/** "180 m", "4.1 km". */
export function distanceWords(meters: number): string {
  return meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`;
}
function pinRow(p: PhotosFromPin | undefined): string {
  if (!p || !p.pinSet) return 'No pin on the business yet';
  if (p.farthestMeters === null) return 'No photo with a location yet';
  return p.photos.map((x) => `${x.what === 'visit_photo' ? 'Visit photo' : "Owner's shop photo"} ${distanceWords(x.meters)}${x.by ? ` · ${x.by}` : ''}`).join(' · ');
}
interface CallStatus { id: string; answered: boolean; endedAt: string | null; final: boolean; status: string; testMode?: boolean }
interface VacancyRow {
  id: string;
  code: string;
  trade: string;
  headcount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  usualSalary: { minPaise: number; maxPaise: number } | null;
  reasons: { code: string; detail: string }[];
  business: { id: string; code: string; name: string; locality: string | null };
}

const ROLE_WORD: Record<string, string> = { ceo: 'CEO', manager: 'Manager', team_lead: 'Team Lead', call_agent: 'Call agent', field_agent: 'Field agent', finance: 'Finance' };
const ID_WORD: Record<string, string> = { aadhaar: 'Aadhaar (QR)', pan: 'PAN', driving_licence: 'Driving licence', voter_id: 'Voter ID' };

function SmallBusinessChecks({ row }: { row: BusinessRow }) {
  const s = row.smallBusiness!;
  const idText = s.ownerId.result
    ? `${ID_WORD[s.ownerId.type ?? ''] ?? humanize(s.ownerId.type)}${s.ownerId.last4 ? ` ending ${s.ownerId.last4}` : ''}${s.ownerIdName ? ` · ${s.ownerIdName}` : ''} · ${humanize(s.ownerId.result)}`
    : 'Not given yet';
  return (
    <div data-testid="small-business-checks">
      <h4 style={{ margin: '12px 0 4px' }}>Small business checks (fewer than 2 proofs)</h4>
      <Kv
        rows={[
          ["Owner's ID", idText],
          ...(s.sameIdAs ? ([['Same ID (type and last 4) as', sameIdWords(s.sameIdAs)]] as [string, string][]) : []),
          ['Business proof', s.businessProof.given ? (s.businessProof.fromProofs && !s.businessProof.kind ? 'From the proofs above' : `${humanize(s.businessProof.kind)} · ${s.businessProofValue ?? ''}`) : 'Not given yet'],
          ['Address proof', s.addressProof.submitted ? `${humanize(s.addressProof.docType)} · ${humanize(s.addressProof.result)}${s.addressMatched ? ` · ${s.addressMatched}` : ''}` : 'Not given yet'],
          ['Video call', s.videoCall.done ? `Done ${formatDateIST(s.videoCall.at!)}${s.videoCallNote ? ` · ${s.videoCallNote}` : ''}` : 'Not done yet'],
        ]}
      />
      {row.canDecide && (
        <span className="ceo-actions" style={{ marginTop: 8 }}>
          {s.idPhotoWaiting && s.ownerId.result === 'pending' && (
            <>
              <ActionButton label="ID looks right" variant="success" title="Approve the owner's ID" description="Compare the card photo with the owner's selfie. The card photo is deleted after your decision." run={() => api.post(`/businesses/${row.id}/small-business/owner-id`, { decision: 'approve' })} success="Owner's ID approved" />
              <ActionButton label="Reject ID" variant="danger" title="Reject the owner's ID" reason run={({ reason }) => api.post(`/businesses/${row.id}/small-business/owner-id`, { decision: 'reject', reason })} success="Owner's ID rejected" />
            </>
          )}
          {s.addressPhotoWaiting && s.addressProof.result === 'pending' && (
            <>
              <ActionButton label="Address checked" variant="success" title="Address proof checked" description="Type the address as it is on the document. Only that is kept; the image is deleted." reason={{ label: 'Address on the document', required: true }} run={({ reason }) => api.post(`/businesses/${row.id}/small-business/address-proof`, { decision: 'approve', addressMatched: reason })} success="Address proof checked" />
              <ActionButton label="Reject address proof" variant="danger" title="Reject the address proof" reason run={({ reason }) => api.post(`/businesses/${row.id}/small-business/address-proof`, { decision: 'reject', reason })} success="Address proof rejected" />
            </>
          )}
          {!s.videoCall.done && (
            <ActionButton label="Video call done" title="Video call done" description="You saw the workspace on a short video call through Laboura. Write what it showed." reason={{ label: 'What the video call showed', required: true }} run={({ reason }) => api.post(`/businesses/${row.id}/small-business/video-call`, { note: reason })} success="Video call recorded" />
          )}
        </span>
      )}
      {s.missing.length > 0 && <p className="ceo-sub" data-testid="small-business-missing">Before Approve: {s.missing.join(', ')}.</p>}
    </div>
  );
}

/**
 * 1 Dec (owner): "Call the owner (verification call)" — through the calling system (recorded), so
 * Approve can see the answered call it needs for a business without documents. On the test site
 * the pretend phone system reports nothing, so the call's own test buttons stand in for it.
 */
function VerificationCall({ row, needed, ceo }: { row: BusinessRow; needed: boolean; ceo?: boolean }) {
  const client = useQueryClient();
  const [callId, setCallId] = useState<string | null>(null);
  const call = useQuery({
    queryKey: ['calls', callId],
    queryFn: () => api.get<CallStatus>(`/calls/${callId}`),
    enabled: Boolean(callId),
    refetchInterval: (q) => (q.state.data?.final || q.state.data?.endedAt ? false : 3000),
  });
  // Once the owner answers (a real report or the test button), the queue is read again so Approve unlocks.
  const answered = Boolean(call.data?.answered);
  useEffect(() => {
    if (answered) void client.invalidateQueries();
  }, [answered, client]);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['calls', callId] });
    void client.invalidateQueries();
  };
  const pretend = useMutation({
    mutationFn: (outcome: 'answered' | 'no_answer' | 'ended') => api.post(`/calls/${callId}/test-mode`, { outcome }),
    onSettled: refresh,
  });
  const c = call.data;
  // Once answered, the button goes but the call stays here until it ends (1 Dec: the "call ended"
  // test button vanished with it and left the Team Lead "On call").
  if (!needed && (!c || c.endedAt || c.final)) return null;
  return (
    <span className="ceo-actions" style={{ marginTop: 8 }} data-testid="verification-call">
      {needed && <ActionButton
        label="Call the owner (verification call)"
        title="Verification call to the owner"
        description="Your phone rings first, then the owner. The call is recorded. A business without documents is approved only after you have spoken to the owner on this call."
        confirmLabel="Call now"
        run={() => api.post<{ callRecordId: string }>('/calls', { subjectType: 'business', subjectId: row.id, purpose: 'verification' })}
        success={(r) => {
          setCallId((r as { callRecordId: string }).callRecordId);
          return 'Calling the owner through the calling system';
        }}
      />}
      {needed && ceo && (
        // C2-15 (5 Dec): the CEO's own phone rings first — say where to set it.
        <span className="ceo-sub" data-testid="ceo-calling-phone-hint">
          Your phone rings first. Not set yet? Team &amp; Access → Staff &amp; roles → your own row → Access → &quot;Set calling phone&quot;.
          {row.ceoOverride ? ' Or approve with a reason (CEO) without the call.' : ''}
        </span>
      )}
      {c && (
        <span className="ceo-sub" data-testid="verification-call-status">
          {c.answered ? (c.endedAt ? 'Call answered and ended.' : 'Owner answered · on the call.') : c.final ? 'Not answered. Try again.' : 'Ringing…'}
        </span>
      )}
      {c?.testMode && !c.final && (
        <span className="lb-calltest__buttons" data-testid="verification-call-test">
          {!c.answered ? (
            <>
              <button type="button" className="btn bs" disabled={pretend.isPending} onClick={() => pretend.mutate('answered')}>Pretend: owner answered</button>
              <button type="button" className="btn bs" disabled={pretend.isPending} onClick={() => pretend.mutate('no_answer')}>Pretend: no answer</button>
            </>
          ) : (
            !c.endedAt && <button type="button" className="btn bs" disabled={pretend.isPending} onClick={() => pretend.mutate('ended')}>Pretend: call ended</button>
          )}
        </span>
      )}
    </span>
  );
}

function BusinessCard({ row, link, ceo }: { row: BusinessRow; link: string | null; ceo?: boolean }) {
  const v = row.verification;
  const failed = v.autoCheck?.failed ?? [];
  const callNeeded = Boolean(row.verificationCall?.required && !row.verificationCall.answeredAt);
  const blocked = Boolean(row.smallBusiness && row.smallBusiness.missing.length > 0) || callNeeded;
  return (
    <Card title={<>{link ? <Link to={link}>{row.name}</Link> : row.name} <span className="ceo-cell-sub">{row.code}{row.area ? ` · ${row.area}` : ''}</span></>}>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
        <div>
          <p style={{ margin: '0 0 6px' }}>
            {v.household ? <StatusPill tone="info">Household · visit and Team Lead check</StatusPill> : row.smallBusiness ? <StatusPill tone="warn">Small business</StatusPill> : <StatusPill tone="warn">Automatic check did not pass</StatusPill>}{' '}
            {v.runsFromHome && <StatusPill tone="info">Workplace is the owner's home</StatusPill>}{' '}
            {row.candidatesShownMeanwhile && <StatusPill tone="info">Candidates already shown (onboarded in person)</StatusPill>}{' '}
            {row.checkBy && (
              <StatusPill tone={row.waitingForYou ? 'crit' : 'muted'}>
                {row.waitingForYou ? `Waiting for your check${row.checkBy.to === 'ceo' ? ' (CEO)' : ''}` : row.checkBy.label}
              </StatusPill>
            )}
          </p>
          {row.photosFromPin?.warn && row.photosFromPin.farthestMeters !== null && (
            <p role="alert" data-testid="pin-warning" className="warn" style={{ margin: '0 0 8px', padding: '8px 10px', borderRadius: 8 }}>
              ⚠ Photo taken {distanceWords(row.photosFromPin.farthestMeters)} from the shop's pin (more than {row.photosFromPin.warnAboveMeters} m). Check the photos and call the owner to confirm the address before approving.
            </p>
          )}
          {failed.length > 0 && (
            <ul data-testid="failed-reasons" style={{ margin: '0 0 8px', paddingLeft: 18 }}>
              {failed.map((f) => <li key={f}>{f}</li>)}
            </ul>
          )}
          <Kv
            rows={[
              ['Proofs', v.proofs.map((p) => `${p.label}: ${p.valid ? 'valid' : p.given ? `not valid${p.detail ? ` (${p.detail})` : ''}` : 'not given'}`).join(' · ')],
              ['Shop photo to Maps pin', v.autoCheck?.distanceMeters != null ? `${v.autoCheck.distanceMeters} m${v.mapsPlaceName ? ` · ${v.mapsPlaceName}` : ''}` : '—'],
              ['Photos to the pin', pinRow(row.photosFromPin)],
              ['Waiting since', `${formatDateIST(row.since)}${row.owner ? ` · ${row.owner}` : ''}`],
              ...(row.checkBy
                ? ([['Onboarded by', row.onboardedBy ? `${row.onboardedBy.name} · ${row.onboardedBy.ownerAccount ? 'owner account' : ROLE_WORD[row.onboardedBy.role] ?? humanize(row.onboardedBy.role)}` : 'Nobody (no agent)'], ['Check by', row.checkBy.label]] as [string, string][])
                : []),
              ['Visit', row.visit ? `${humanize(row.visit.purpose)} · ${humanize(row.visit.status)}` : 'None'],
              ...(row.verificationCall?.required
                ? ([['Verification call', row.verificationCall.answeredAt ? `Answered ${formatDateIST(row.verificationCall.answeredAt)}` : 'Not yet · needed before Approve (no documents)']] as [string, string][])
                : []),
            ]}
          />
          {row.canDecide && row.verificationCall?.required && <VerificationCall row={row} needed={callNeeded} ceo={ceo} />}
          {row.smallBusiness && <SmallBusinessChecks row={row} />}
        </div>
        <OwnerPhotos businessId={row.id} businessName={row.name} />
      </div>
      {row.canDecide ? (
        <span className="ceo-actions" style={{ marginTop: 10 }}>
          {row.approveRefusedReason ? (
            <span className="ceo-sub" data-testid="own-business-note">{row.approveRefusedReason}</span>
          ) : (
            <ActionButton label="Approve" variant="success" title="Approve the business" description="The business is verified and candidates can be shown." disabled={blocked} run={() => api.post(`/businesses/${row.id}/verification/approve`, {})} success={`${row.name} is verified`} />
          )}
          {row.ceoOverride && blocked && <CeoOverrideApprove businessId={row.id} businessName={row.name} checks={row.ceoOverride.checks} minReason={row.ceoOverride.minReason} />}
          <ActionButton label="Reject" variant="danger" title="Reject the business" reason run={({ reason }) => api.post(`/businesses/${row.id}/verification/reject`, { reason })} success={`${row.name} rejected`} />
          {!row.smallBusiness && !row.visit && (
            <ActionButton label="Ask for a visit" title="Ask a field agent to visit" description="The nearest available field agent is suggested on Visit proof; the business keeps waiting for your check." run={() => api.post(`/businesses/${row.id}/visit-assignments`, { purpose: 'verification' })} success="Visit requested" />
          )}
        </span>
      ) : (
        <p className="ceo-sub">Not assigned to your team: assign it to your team on the business page to decide.</p>
      )}
    </Card>
  );
}

export default function BusinessChecks() {
  const { api: base, link, ceo } = useRecordsPortal();
  // The CEO opens this as the Businesses "To check (reasons)" tab: same back link and tabs as the others (browser test 5 Dec, NB-13).
  const businesses = ceo ? link('C-Businesses') : null;
  const query = useQuery({ queryKey: [base, 'business-checks'], queryFn: () => api.get<{ businesses: BusinessRow[]; vacancies: VacancyRow[] }>(`${base}/business-checks`) });
  const d = query.data;
  const money = (v: VacancyRow) => `${v.salaryMinPaise !== null ? formatINR(v.salaryMinPaise) : '—'}${v.salaryMaxPaise && v.salaryMaxPaise !== v.salaryMinPaise ? `–${formatINR(v.salaryMaxPaise).replace('₹', '')}` : ''}${v.salaryPeriod === 'daily' ? ' a day' : ' a month'}`;
  return (
    <div className="lb-page">
      <TopBar back={businesses ? { to: businesses, label: 'Businesses' } : homeBack(link)} title="Businesses and vacancies to check" subtitle="Everything the automatic check could not confirm — every one, oldest first." />
      {businesses && <BusinessTabs />}
      <StatGrid>
        <StatTile label="Businesses to check" value={d?.businesses.length ?? '—'} tone="gold" loading={query.isPending} />
        <StatTile label="Waiting for your check" value={d?.businesses.filter((b) => b.waitingForYou).length ?? '—'} tone="red" loading={query.isPending} />
        <StatTile label="Small businesses" value={d?.businesses.filter((b) => b.smallBusiness).length ?? '—'} tone="orange" loading={query.isPending} />
        <StatTile label="Vacancies to check" value={d?.vacancies.length ?? '—'} tone="royal" loading={query.isPending} />
      </StatGrid>
      {query.isPending ? (
        <SkeletonCard height={220} />
      ) : query.isError || !d ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {d.businesses.length === 0 && <EmptyState title="No business waits for your check." />}
          {d.businesses.map((row) => <BusinessCard key={row.id} row={row} link={link('C-Business', { id: row.id })} ceo={ceo} />)}
          <Card title="Vacancies to check" flush>
            {d.vacancies.length === 0 ? (
              <EmptyState title="No vacancy waits for your check." />
            ) : (
              <div className="scrollx">
                <table>
                  <caption className="sr-only">Vacancies to check</caption>
                  <thead>
                    <tr>
                      <th scope="col">Vacancy</th>
                      <th scope="col">Business</th>
                      <th scope="col">Openings · salary</th>
                      <th scope="col">Why</th>
                      <th scope="col" />
                    </tr>
                  </thead>
                  <tbody>
                    {d.vacancies.map((v) => (
                      <tr key={v.id}>
                        <td>{v.trade}<div className="ceo-cell-sub">{v.code}</div></td>
                        <td>{v.business.name}<div className="ceo-cell-sub">{v.business.code}</div></td>
                        <td>{v.headcount} · {money(v)}{v.usualSalary && <div className="ceo-cell-sub">Usual for the trade: {formatINR(v.usualSalary.minPaise)}–{formatINR(v.usualSalary.maxPaise).replace('₹', '')}</div>}</td>
                        <td>{v.reasons.map((r) => r.detail).join('; ')}</td>
                        <td>
                          <span className="ceo-actions">
                            <ActionButton label="Approve" variant="success" title="Approve the vacancy" description="It goes live and candidates can be shown." run={() => api.post(`/vacancies/${v.id}/tl-check`, { decision: 'approve' })} success="Vacancy approved" />
                            <ActionButton label="Reject" variant="danger" title="Reject the vacancy" reason run={({ reason }) => api.post(`/vacancies/${v.id}/tl-check`, { decision: 'reject', reason })} success="Vacancy rejected" />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
