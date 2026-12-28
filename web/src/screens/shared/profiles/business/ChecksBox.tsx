import { useQuery } from '@tanstack/react-query';
import { useBusinessCheckRequired } from '../../../../lib/api/serverFeatures';
import { Kv } from '../../../ceo/_kit/kit';
import { LegalAcceptanceCard, SuspensionBanner } from '../../../ceo/_kit/legal';
import { OwnerPhotos, VisitPhotos } from '../../../ceo/_kit/photos';
import { api } from '../../../../lib/api/client';
import { AgentChecksSection, verificationRows, type BusinessVerificationView } from '../../RegistrationStatus';
import { useT } from '../../../../i18n/I18nProvider';
import { Box } from '../kit/Box';
import type { BusinessProfile } from './api';
import { dayMonth, fullDate, humanize } from './words';

/** What the CEO's existing record answers that the one-page answer does not carry: the check, photos, suspension. */
interface CeoDetail {
  verification?: BusinessVerificationView;
  visits?: Array<{ id?: string; at: string; by: string | null; purpose: string | null; geofenceFlag: boolean; hasSelfie: boolean; hasBoardPhoto?: boolean; photoLive: boolean | null }>;
  suspension?: { since: string | null; until: string | null; permanent: boolean; reason: string | null } | null;
}

/** Agreement, ID and proofs, and field visits. */
export function ChecksBox({ profile: p, role }: { profile: BusinessProfile; role: 'ceo' | 'call_agent' }) {
  const t = useT();
  const checkRequired = useBusinessCheckRequired();
  const ceo = role === 'ceo';
  const id = p.header.id;
  const detail = useQuery({ queryKey: ['/ceo', 'business', id], queryFn: () => api.get<CeoDetail>(`/ceo/businesses/${id}`), enabled: ceo, retry: false });
  const d = detail.data;
  const a = p.agreement;
  const ids = p.idAndProofs;
  return (
    <Box title="Agreement, ID and visits" height="h-jobs" testId="checks">
      <SuspensionBanner suspension={d?.suspension} />
      <Kv
        rows={[
          ['Agreement', a ? `v${a.version} · signed ${fullDate(a.signedAt)} by ${a.signedName}${a.signedRole ? ` (${humanize(a.signedRole).toLowerCase()})` : ''}` : 'Not signed'],
          ['Owner ID', humanize(ids.ownerIdResult) || '—'],
          ['Business proof', humanize(ids.businessProof) || '—'],
          ['Address proof', humanize(ids.addressResult) || '—'],
          ['Numbers saved', `GST ${ids.gstSaved ? 'yes' : 'no'} · FSSAI ${ids.fssaiSaved ? 'yes' : 'no'}`],
        ]}
      />
      {d?.verification && (
        <>
          <Kv rows={verificationRows(d.verification, checkRequired)} />
          <OwnerPhotos businessId={id} businessName={p.header.name} />
        </>
      )}
      <span className="l">Field visits</span>
      {p.fieldVisits.visits.length === 0 && p.fieldVisits.asked.length === 0 && <p className="s">No field visit yet.</p>}
      {p.fieldVisits.asked.map((v) => (
        <p className="s" key={v.id}>Visit asked · {humanize(v.purpose)} · {v.assignedTo ?? 'no field agent yet'}{v.requestedFor ? ` · ${dayMonth(v.requestedFor)}` : ''}</p>
      ))}
      {p.fieldVisits.visits.map((v) => (
        <p className="s" key={v.id}>{dayMonth(v.at)} · {v.by ?? '—'} · {[humanize(v.purpose), humanize(v.outcome), v.spokeTo].filter((x) => x && x !== '—').join(' · ')}</p>
      ))}
      {d?.visits?.slice(0, 2).map((v, i) => <VisitPhotos key={v.id ?? i} businessId={id} businessName={p.header.name} visit={v} />)}
      {ceo ? <LegalAcceptanceCard subjectType="business" subjectId={id} /> : <AgentChecksSection refId={id} title={t('profile.sec.checks')} />}
    </Box>
  );
}
