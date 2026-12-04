import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ZoomablePhoto } from '../../../components/PhotoLightbox';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../../ceo/_kit/actions';
import { Kv } from '../../ceo/_kit/kit';
import { firstName, useTeam, type Brief } from '../_kit/api';
import '../_kit/tl.css';
import { AadhaarComparisonTable, AadhaarDecision, ComparisonPhoto, type AadhaarComparison } from '../../ceo/_kit/AadhaarReview';

/**
 * Check registrations — design T-Verify.dc.html. Aadhaar (guide, 14 Nov): the
 * live selfie next to the photo from the Aadhaar QR, the green "verified by
 * UIDAI" badge, the masked reference, the name match and whether his phone is
 * linked to that Aadhaar (a flag, not a block). Another ID (rev 154): the live
 * photo of the card next to the selfie, the ID type and the last 4 of the
 * number he typed — waiting for this check (registration doesn't go on until
 * it is approved), first on the list; referral partners too. "Looks right"
 * (approve) or "Fake · flag it" (reject) completes the check and deletes the
 * ID photo. Both photos come through 5-minute signed links.
 */
interface Registration {
  subjectType?: 'job_seeker' | 'referral';
  /** The job seeker or referral partner. */
  person?: { id: string; code: string; name: string };
  jobSeeker: { id: string; code: string; name: string } | null;
  trade: string | null;
  registeredBy: Brief | null;
  paid: boolean;
  hasSelfie: boolean;
  idCheck: {
    method: string;
    status: string;
    nameMatches: boolean | null;
    isAdult: boolean | null;
    /** Aadhaar QR: UIDAI's digital signature passed. */
    verifiedByUidai?: boolean;
    maskedReference?: string | null;
    phoneLinked?: 'linked' | 'not_linked' | 'unknown' | null;
    qrPhotoKept?: boolean;
    /** Another ID waiting for this check. */
    waitingForTeamLead?: boolean;
    /** 3 Dec: a genuine Aadhaar whose name differs, waiting for this check. */
    nameReview?: boolean;
    /** 4 Dec: someone asked him for another ID meanwhile (it keeps waiting). */
    anotherIdRequested?: boolean;
    idNumberLast4?: string | null;
    idPhotoKept?: boolean;
  } | null;
  /**
   * Rev 169: nobody checks a person they registered. needsAnotherTeamLead: a Team Lead registered the
   * person, or nobody's team did — another Team Lead of the city checks it (fromAnotherTeam: a row
   * from outside your team that you may check).
   */
  approval?: { canDecide: boolean; needsAnotherTeamLead: boolean; fromAnotherTeam: boolean; reason: string | null };
  /** 4 Dec 2026 (§4): the Aadhaar side by side — only on a row waiting for your own decision. */
  comparison?: AadhaarComparison | null;
  /** 4 Dec 2026 (§6): waiting for you, another ID, or a warning. The rest is folded away. */
  needsTeamLead?: boolean;
  duplicates: string[];
  /** 1 Dec: others with the same ID type and last 4 characters (a warning: compare the cards). */
  sameIdAs?: string[];
  /** Matches outside this Team Lead's team: a count only (never their codes). */
  sameIdOutside?: number;
  signals: string[];
  verdict: string;
}
interface Board {
  summary: { toCheck: number; idCardsToCheck?: number; possibleDuplicates: number; checkedThisMonth: number; fakesThisMonth: number; automatic?: number };
  rows: Registration[];
}

const METHOD: Record<string, string> = { aadhaar_qr: 'Aadhaar QR', aadhaar_older_check: 'Aadhaar (older check)', pan: 'PAN', driving_licence: 'Driving licence', voter_id: 'Voter ID' };
const PHONE_LINK: Record<string, string> = { linked: 'Yes', not_linked: 'No · flag', unknown: 'Not known' };

interface AadhaarCheckView {
  idPhotoUrl?: string | null;
  qrPhotoUrl: string | null;
  selfieUrl: string | null;
}

export default function TeamLeadVerify() {
  const to = useScreenPath();
  const team = useTeam();
  const board = useQuery({ queryKey: ['team-lead', 'registrations'], queryFn: () => api.get<Board>('/team-lead/registrations') });
  const b = board.data;
  const mgr = team.data?.manager ? firstName(team.data.manager.name) : 'the Manager';
  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={{ to: to('T-Home'), label: 'My team' }} title="Check registrations" subtitle="Catch fake or duplicate registrations before they cost money." />
      <StatGrid>
        <StatTile label="To check today" value={b?.summary.toCheck ?? '—'} tone="gold" loading={board.isPending} />
        <StatTile label="ID cards waiting" value={b?.summary.idCardsToCheck ?? 0} tone="orange" loading={board.isPending} />
        <StatTile label="Possible duplicate" value={b?.summary.possibleDuplicates ?? '—'} tone="red" loading={board.isPending} />
        <StatTile label="Checked this month" value={b?.summary.checkedThisMonth ?? '—'} tone="good" loading={board.isPending} />
        <StatTile label="Fakes found this month" value={b?.summary.fakesThisMonth ?? '—'} tone="orange" loading={board.isPending} />
      </StatGrid>
      {board.error ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} />
      ) : !b ? (
        <SkeletonCard />
      ) : (
        <VerifyList rows={b.rows} automaticCount={b.summary.automatic} managerName={mgr} />
      )}
      <div className="tl-note">
        The system checks every registration (ID check, same phone or name and date of birth, who paid) and sends you the ones to look at, plus the newest paid ones. "Fake" opens a flag that {mgr} sees.
      </div>
    </div>
  );
}

/** Needs this Team Lead: waiting for him, another ID, or any warning (older answers: anything but "Looks normal"). */
function needsTeamLead(row: Registration): boolean {
  if (typeof row.needsTeamLead === 'boolean') return row.needsTeamLead;
  return Boolean(row.idCheck?.waitingForTeamLead) || row.verdict !== 'Looks normal';
}

/** §6 of the design (4 Dec): by default only what needs you; automatic passes in a closed section. */
function VerifyList({ rows, automaticCount, managerName }: { rows: Registration[]; automaticCount?: number; managerName: string }) {
  const needing = rows.filter(needsTeamLead);
  const automatic = rows.filter((r) => !needsTeamLead(r));
  const card = (r: Registration) => <RegistrationCard key={`${r.subjectType ?? 'job_seeker'}-${personOf(r).id}`} row={r} managerName={managerName} />;
  return (
    <>
      {needing.length ? (
        needing.map(card)
      ) : (
        <Card>
          <EmptyState title="Nothing to check right now." />
        </Card>
      )}
      {automatic.length ? (
        <details className="card" data-testid="verified-automatically" style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Verified automatically · no action needed ({automaticCount ?? automatic.length})</summary>
          <div style={{ marginTop: 10 }}>{automatic.map(card)}</div>
        </details>
      ) : null}
    </>
  );
}

function personOf(row: Registration): { id: string; code: string; name: string } {
  return row.person ?? row.jobSeeker ?? { id: '', code: '', name: '' };
}

function RegistrationCard({ row, managerName }: { row: Registration; managerName: string }) {
  const toast = useToast();
  const [photos, setPhotos] = useState<AadhaarCheckView | null>(null);
  const person = personOf(row);
  const partner = row.subjectType === 'referral';
  const load = useMutation({
    mutationFn: () => api.get<AadhaarCheckView>(`/identity/${partner ? 'referrals' : 'job-seekers'}/${person.id}/aadhaar-check`),
    onSuccess: (res) => setPhotos(res),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not load the photos'),
  });
  const ok = row.verdict === 'Looks normal';
  const id = row.idCheck;
  const qr = id?.method === 'aadhaar_qr';
  const card = Boolean(id && !qr && (id.waitingForTeamLead || id.idPhotoKept));
  const approval = row.approval ?? { canDecide: true, needsAnotherTeamLead: false, fromAnotherTeam: false, reason: null };
  const photoKept = Boolean(id?.idPhotoKept ?? id?.qrPhotoKept);
  const idPhotoUrl = photos?.idPhotoUrl ?? photos?.qrPhotoUrl ?? null;
  const canShow = row.hasSelfie || photoKept;
  const checkBody = (extra: Record<string, unknown>) => ({ ...extra, ...(partner ? { subjectType: 'referral' } : {}) });
  // 4 Dec 2026: a partly verified Aadhaar waiting for this Team Lead's own decision, side by side.
  const review = row.comparison && approval.canDecide ? row.comparison : null;
  return (
    <Card
      title={`${person.code} · ${person.name}`}
      aside={
        approval.needsAnotherTeamLead ? (
          <StatusPill tone={approval.canDecide ? 'warn' : 'muted'}>{approval.canDecide ? 'Needs another Team Lead · you can check it' : 'Needs another Team Lead'}</StatusPill>
        ) : id?.nameReview ? (
          <StatusPill tone="warn">Aadhaar partly verified · waiting for you</StatusPill>
        ) : id?.waitingForTeamLead ? (
          <StatusPill tone="warn">ID card to check</StatusPill>
        ) : (
          <StatusPill tone={ok ? 'good' : row.duplicates.length || row.sameIdAs?.length || row.sameIdOutside ? 'danger' : 'warn'}>{row.verdict}</StatusPill>
        )
      }
    >
      <p className="tl-sub" style={{ marginTop: -6 }}>
        {partner ? 'Referral partner · ' : ''}Registered by {row.registeredBy?.name ?? '—'}
        {row.trade ? ` · ${row.trade}` : ''}
        {approval.fromAnotherTeam ? ' · From another team in your city: its own Team Lead may not check it' : ''}
      </p>
      {!approval.canDecide && approval.reason ? <p className="tl-sub">{approval.reason}</p> : null}
      {review ? (
        <div data-testid="partly-verified-review">
          <AadhaarComparisonTable
            comparison={review}
            registeredBy={row.registeredBy ? [row.registeredBy.code, row.registeredBy.name].filter(Boolean).join(' · ') : null}
            selfie={<ComparisonPhoto url={photos?.selfieUrl} alt={`Selfie of ${person.name}`} missing={!row.hasSelfie ? 'No selfie' : photos ? 'Not stored' : 'Live selfie'} />}
            qrPhoto={<ComparisonPhoto url={idPhotoUrl} alt={`Photo from the Aadhaar QR of ${person.name}`} missing={photoKept && !photos ? 'QR photo' : 'Photo not available'} />}
          />
          {id?.anotherIdRequested ? <p className="tl-sub">Another ID was asked for. It keeps waiting until he sends it, or until you decide.</p> : null}
          {canShow && !photos ? (
            <div style={{ marginTop: 10 }}>
              <Button size="compact" onClick={() => load.mutate()} loading={load.isPending}>
                Show photos
              </Button>
            </div>
          ) : null}
          <AadhaarDecision
            comparison={review}
            photosOpened={Boolean(photos)}
            anotherIdRequested={id?.anotherIdRequested}
            managerName={managerName}
            post={(body) => api.post(`/team-lead/registrations/${person.id}/check`, checkBody(body))}
          />
        </div>
      ) : (
      <div className="tl-reg tl-reg--pair">
        <div className="tl-photos">
        <div>
          <div className="tl-photo">
            {photos?.selfieUrl ? (
              <ZoomablePhoto src={photos.selfieUrl} alt={`Selfie of ${person.name}`}>
                <img src={photos.selfieUrl} alt={`Selfie of ${person.name}`} style={{ objectFit: 'contain' }} />
              </ZoomablePhoto>
            ) : !row.hasSelfie ? 'No selfie yet' : photos ? 'No selfie stored' : 'Selfie'}
          </div>
          <div className="tl-sub">Live selfie</div>
        </div>
        <div>
          <div className="tl-photo">
            {idPhotoUrl ? (
              <ZoomablePhoto src={idPhotoUrl} alt={card ? `Photo of the ${METHOD[id!.method] ?? 'ID'} card of ${person.name}` : `Photo from the Aadhaar QR of ${person.name}`}>
                <img src={idPhotoUrl} alt={card ? `Photo of the ${METHOD[id!.method] ?? 'ID'} card of ${person.name}` : `Photo from the Aadhaar QR of ${person.name}`} style={{ objectFit: 'contain' }} />
              </ZoomablePhoto>
            ) : !id ? (
              'ID not checked yet'
            ) : photoKept && !photos ? (
              card ? 'Photo of the card' : 'Photo from the QR'
            ) : photoKept ? (
              'Photo not available'
            ) : !qr && !card ? (
              `${METHOD[id.method] ?? id.method} · ${id.status}`
            ) : (
              'Photo deleted after the check'
            )}
          </div>
          <div className="tl-sub">{qr ? 'Photo from the Aadhaar QR' : card ? `Live photo of the ${METHOD[id!.method] ?? 'ID'} card` : 'ID check'}</div>
        </div>
        </div>
        <div>
          {qr && id?.verifiedByUidai ? (
            <p style={{ margin: '0 0 8px' }}>
              <StatusPill tone="good">Aadhaar verified by UIDAI</StatusPill> <span className="tl-sub">{id.maskedReference ?? ''}</span>
            </p>
          ) : null}
          {id?.waitingForTeamLead && approval.canDecide ? (
            <p style={{ margin: '0 0 8px' }}>
              <StatusPill tone="warn">Waiting for your check</StatusPill>{' '}
              <span className="tl-sub">
                {id.nameReview
                  ? 'The Aadhaar is genuine, but its name differs from the registered name. Compare the QR photo with the selfie, and check the names are the same person (initials, spelling, surname order).'
                  : 'Compare the card with the selfie: the face, the name and the date of birth (18 or over).'}
              </span>
            </p>
          ) : null}
          <Kv
            rows={[
              ...(id && !qr
                ? ([
                  ['ID', METHOD[id.method] ?? id.method],
                  ['Number typed ends in', id.idNumberLast4 ? `…${id.idNumberLast4}` : '—'],
                ] as [string, string][])
                : []),
              ['Name matches the ID', id?.nameReview ? 'No · you decide' : id?.waitingForTeamLead ? 'You decide' : id?.nameMatches === null || id?.nameMatches === undefined ? '—' : id.nameMatches ? 'Yes' : 'No'],
              ['18 or over', id?.waitingForTeamLead && !id.nameReview ? 'You decide' : id?.isAdult === null || id?.isAdult === undefined ? '—' : id.isAdult ? 'Yes' : 'No'],
              ...(qr ? ([['Phone linked to this Aadhaar', PHONE_LINK[id?.phoneLinked ?? 'unknown'] ?? '—']] as [string, string][]) : []),
              ['Same phone or name as someone else', row.duplicates.length ? `Yes · ${row.duplicates.join(', ')}` : 'No'],
              ...(row.sameIdAs?.length || row.sameIdOutside
                ? [['Same ID (type and last 4) as', [
                    row.sameIdAs?.length ? `${row.sameIdAs.join(', ')} · compare the cards` : '',
                    row.sameIdOutside ? `${row.sameIdOutside} ${row.sameIdOutside === 1 ? 'person' : 'people'} outside your team · ask your Manager` : '',
                  ].filter(Boolean).join(' · ')] as [string, string]]
                : []),
              ...(partner ? [] : ([['Paid the registration fee', row.paid ? 'Yes' : 'Not yet']] as [string, string][])),
            ]}
          />
          {canShow && !photos ? (
            <div style={{ marginTop: 10 }}>
              <Button size="compact" onClick={() => load.mutate()} loading={load.isPending}>
                Show photos
              </Button>
            </div>
          ) : null}
          {approval.canDecide && id?.waitingForTeamLead && !photos ? (
            <p className="tl-sub" style={{ marginTop: 8 }}>
              {id.nameReview
                ? 'Open the photos first: "Looks right" needs you to have compared the QR photo with the selfie.'
                : 'Open the photos first: "Looks right" needs you to have compared the card with the selfie.'}
            </p>
          ) : null}
          {approval.canDecide ? (
          <div className="tl-actions" style={{ marginTop: 12 }}>
            <ActionButton
              label="Looks right"
              variant="success"
              title={`${person.code} looks right`}
              description={
                id?.nameReview
                  ? 'Approves his Aadhaar: the QR photo is him and the name on it is his (initials, spelling or order differ). His 30 days start, and the photo from the QR is deleted.'
                  : id?.waitingForTeamLead
                  ? `Approves the ${METHOD[id.method] ?? 'ID'} (the face, name and 18+ match) so registration can go on, and deletes the photo of the card.`
                  : qr
                    ? 'Approves the check and deletes the photo from the Aadhaar QR.'
                    : undefined
              }
              run={() => api.post(`/team-lead/registrations/${person.id}/check`, checkBody({ verdict: 'ok' }))}
              success="Marked as checked"
            />
            <ActionButton
              label={id?.nameReview ? 'Not him · reject' : 'Fake · flag it'}
              variant="danger"
              title={id?.nameReview ? `Reject the Aadhaar of ${person.code}` : `Flag ${person.code} as fake`}
              description={
                id?.nameReview
                  ? `The Aadhaar is rejected (he is asked for another ID or told how a refund works), the photo from the QR is deleted, and ${managerName} sees a flag.`
                  : `This opens a flag that ${managerName} sees.${id?.waitingForTeamLead ? ' The ID is rejected and the photo of the card deleted.' : qr ? ' The photo from the Aadhaar QR is deleted.' : ''}`
              }
              reason={{ label: id?.nameReview ? 'Why it is not him' : 'What looks fake', required: true }}
              run={({ reason }) => api.post(`/team-lead/registrations/${person.id}/check`, checkBody({ verdict: 'fake', note: reason }))}
              success={`Flagged · ${managerName} will see it`}
            />
          </div>
          ) : null}
        </div>
      </div>
      )}
    </Card>
  );
}
