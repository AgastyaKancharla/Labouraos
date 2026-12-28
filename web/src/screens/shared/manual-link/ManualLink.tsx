import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { Book } from '../matchmaker-desk/ByBusiness';
import '../matchmaker-desk/desk.css';
import './manual-link.css';

interface Picked { id: string; label: string }
interface VacancyRow { id: string; code: string; trade: string; business: string; area: string | null; openings: number }
interface SeekerRow { id: string; code: string; name: string; area: string | null; trades: string[] }
interface Warning { code: string; message: string }
interface Linked {
  matchInterestId: string;
  vacancyId: string;
  signed: boolean;
  jobSeeker: { id: string; code: string; name: string; paid99: boolean };
}

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

/** Owner, 28 Dec 2026: the CEO and call agents join a job seeker to a vacancy by hand. The server enforces the same. */
export function ManualLinkButton({ jobSeeker, vacancy, label = '🔗 Link', className = 'btn bs' }: {
  jobSeeker?: Picked;
  vacancy?: Picked;
  label?: string;
  className?: string;
}) {
  const role = useAuth().session?.staff.role;
  const [open, setOpen] = useState(false);
  if (role !== 'ceo' && role !== 'call_agent') return null;
  const title = jobSeeker && vacancy ? `Link ${jobSeeker.label} to ${vacancy.label}` : jobSeeker ? `Link ${jobSeeker.label} to a vacancy` : `Link a job seeker to ${vacancy?.label ?? 'this vacancy'}`;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} width={620}>
        {open && <LinkDialog jobSeeker={jobSeeker} vacancy={vacancy} onClose={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

function LinkDialog({ jobSeeker, vacancy, onClose }: { jobSeeker?: Picked; vacancy?: Picked; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [linked, setLinked] = useState<Linked | null>(null);
  const [booked, setBooked] = useState(false);
  const vacancyId = vacancy?.id ?? picked?.id;
  const jobSeekerId = jobSeeker?.id ?? picked?.id;
  const ready = Boolean(vacancyId && jobSeekerId);
  const preview = useQuery({
    queryKey: ['manual-link', 'preview', vacancyId, jobSeekerId],
    queryFn: () => api.get<{ warnings: Warning[] }>('/matchmaking/manual-link/preview', { query: { vacancyId: vacancyId!, jobSeekerId: jobSeekerId! } }),
    enabled: ready && !linked,
    retry: false,
  });
  const link = useMutation({
    mutationFn: () => api.post<Linked>('/matchmaking/manual-link', { vacancyId, jobSeekerId }),
    onSuccess: (result) => {
      setLinked(result);
      toast.success('Linked. Both are marked yes.');
      void qc.invalidateQueries({ queryKey: ['matches'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
    },
  });
  const warnings = preview.data?.warnings ?? [];
  return (
    <div className="md ml-dialog">
      {!(vacancy && jobSeeker) && !picked && <Search kind={jobSeeker ? 'vacancy' : 'seeker'} onPick={setPicked} />}
      {picked && (
        <p className="ml-picked">
          <b>{picked.label}</b>
          {!linked && <button type="button" className="linkbtn" onClick={() => { setPicked(null); link.reset(); }}>Change</button>}
        </p>
      )}
      {ready && !linked && (
        <>
          {preview.error && <p className="ml-refused" role="alert">{message(preview.error)}</p>}
          {warnings.length > 0 && (
            <ul className="ml-warnings" aria-label="Gaps">
              {warnings.map((w) => <li key={w.code}>⚠ {w.message}</li>)}
            </ul>
          )}
          {preview.data && (
            <>
              <p className="sub">This marks both sides Yes: the job seeker said yes to this vacancy, and the owner said yes to this person. Then book the interview.</p>
              {link.error && <p className="ml-refused" role="alert">{message(link.error)}</p>}
              <Button variant="primary" loading={link.isPending} onClick={() => link.mutate()}>Link · both said yes</Button>
            </>
          )}
        </>
      )}
      {linked && !booked && (
        <>
          <p className="ml-done">✓ Both said yes. Book the interview now, or later from Matches.</p>
          <Book p={linked} vacancyId={linked.vacancyId} signed={linked.signed} onBooked={() => { setBooked(true); void qc.invalidateQueries({ queryKey: ['profile'] }); }} />
        </>
      )}
      {booked && (
        <>
          <p className="ml-done">✓ Interview booked. Both are told.</p>
          <Button onClick={onClose}>Close</Button>
        </>
      )}
    </div>
  );
}

function Search({ kind, onPick }: { kind: 'vacancy' | 'seeker'; onPick: (p: Picked) => void }) {
  const [q, setQ] = useState('');
  const path = kind === 'vacancy' ? '/matchmaking/manual-link/vacancies' : '/matchmaking/manual-link/job-seekers';
  const found = useQuery({
    queryKey: ['manual-link', kind, q.trim()],
    queryFn: () => api.get<{ rows: Array<VacancyRow | SeekerRow> }>(path, { query: { q: q.trim() } }),
    placeholderData: (previous) => previous,
  });
  const hint = kind === 'vacancy' ? 'Business name, kind of work or VC- code' : 'Name or JS- code';
  return (
    <div className="ml-search">
      <input type="search" aria-label={kind === 'vacancy' ? 'Search open vacancies' : 'Search job seekers'} placeholder={hint} value={q} onChange={(e) => setQ(e.target.value)} />
      {found.error && <ErrorState error={found.error} onRetry={() => void found.refetch()} />}
      {found.data?.rows.length === 0 && <p className="sub">{kind === 'vacancy' ? 'No open vacancy matches.' : 'Nobody matches.'}</p>}
      <ul className="ml-results">
        {found.data?.rows.map((r) => {
          const [name, detail] = 'business' in r
            ? [`${r.business} · ${r.trade}`, `${r.code}${r.area ? ` · ${r.area}` : ''} · needs ${r.openings}`]
            : [r.name, `${r.code}${r.area ? ` · ${r.area}` : ''}${r.trades.length ? ` · ${r.trades.join(', ')}` : ''}`];
          return (
            <li key={r.id}>
              <button type="button" onClick={() => onPick({ id: r.id, label: name })}>
                <b>{name}</b>
                <span className="sub">{detail}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
