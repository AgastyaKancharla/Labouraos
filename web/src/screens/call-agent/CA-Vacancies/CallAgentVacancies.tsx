import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, ButtonLink } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SelectField, TextField } from '../../../components/fields';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { VacancyWorkCard } from '../../shared/VacancyWorkCard/VacancyWorkCard';
import { jobsText } from '../../shared/vacancies/format';
import type { VacancyInterestResponse, VacancyListResponse, VacancyRow } from '../../shared/vacancies/types';
import { VacancyJobsList } from '../../shared/vacancies/VacancyJobsList';
import type { VacancyBoard } from './api';
import { VacancyPanel } from './Board';
import { CloseJobMenu } from './CloseJobMenu';
import '../_lib/console.css';
import './vacancies.css';

const PAY_CHIPS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'Any' },
  { value: 12000, label: '₹12k' },
  { value: 15000, label: '₹15k' },
  { value: 20000, label: '₹20k' },
  { value: 25000, label: '₹25k+' },
];

/**
 * The call agent's Vacancies page (owner, locked 28 Dec 2026): no tiles; tap-only filters on top; every open job below.
 * Opened with `?person=JS-…` (from a job seeker's page or the registration) "Near" and "Pays at least" fill from his saved
 * details, so nothing is typed twice. "He wants this" records his yes for a job; "Open" shows the job (and books).
 */
export default function CallAgentVacancies() {
  const to = useScreenPath();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const person = (params.get('person') ?? '').trim();
  const [trades, setTrades] = useState<string[]>([]);
  // null: not picked by the agent, so the job seeker's saved detail (when there is one) is used.
  const [near, setNear] = useState<string | null>(null);
  const [pay, setPay] = useState<number | null>(null);
  const [canBookOnly, setCanBookOnly] = useState(false);
  const [prefill, setPrefill] = useState(true);
  const [wanted, setWanted] = useState<string[]>([]);
  const [asking, setAsking] = useState<VacancyRow | null>(null);
  const [opened, setOpened] = useState<VacancyRow | null>(null);
  // Jobs the server refused to close: their "Close this job" goes away.
  const [unclosable, setUnclosable] = useState<string[]>([]);

  const query = {
    trade: trades.length ? trades.join(',') : undefined,
    near: near || undefined,
    payAtLeast: pay === null ? undefined : String(pay),
    canBookOnly: canBookOnly ? 'true' : undefined,
    forJobSeeker: prefill && person ? person : undefined,
  };
  const list = useQuery({
    queryKey: ['lists', 'vacancies', query],
    queryFn: () => api.get<VacancyListResponse>('/lists/vacancies', { query }),
    placeholderData: keepPreviousData,
  });
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get<{ areas: Array<{ name: string }> }>('/areas'), staleTime: 300_000 });
  const data = list.data;

  const interest = useMutation({
    mutationFn: ({ row, jobSeekerId }: { row: VacancyRow; jobSeekerId: string }) =>
      api.post<VacancyInterestResponse>(`/lists/vacancies/${row.id}/interest`, { jobSeekerId }),
    onSuccess: (answer, { row, jobSeekerId }) => {
      setWanted((w) => [...w, `${jobSeekerId}:${row.id}`]);
      toast.success(answer.alreadyRecorded ? `Already saved for ${answer.vacancyCode}` : `Saved: he wants ${row.trade} at ${row.business.name}`);
    },
    onError: (error) => toast.error(isApiError(error) ? error.message : 'Could not save. Try again.'),
  });
  const wants = (row: VacancyRow) => {
    if (!person) setAsking(row);
    else interest.mutate({ row, jobSeekerId: person });
  };

  const nearShown = near ?? data?.applied.near ?? '';
  const payShown = pay ?? data?.applied.payAtLeast ?? 0;
  const areaNames = [...new Set([...(areas.data?.areas ?? []).map((a) => a.name), ...(nearShown ? [nearShown] : [])])];
  const facets = data?.facets.trades ?? [];
  const allJobs = facets.reduce((sum, f) => sum + f.jobs, 0);
  const toggle = (trade: string) => setTrades((t) => (t.includes(trade) ? t.filter((x) => x !== trade) : [...t, trade]));
  const clear = () => {
    setTrades([]);
    setNear(null);
    setPay(null);
    setCanBookOnly(false);
    setPrefill(false);
  };
  const measuring = Boolean(data?.applied.near && data.applied.nearKnown) || Boolean(data?.items.some((r) => r.distanceKm !== null));
  const seeker = data?.applied.forJobSeeker;

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="vacancies" iconTone="royal" title="Vacancies" subtitle="Filters on top, every open job below. Tap, don't type." actions={<ButtonLink to={to('CA09-AddVacancy')} variant="secondary">+ Add vacancy</ButtonLink>} />

      <section className="card vx-filter" aria-label="Filters">
        <div className="vx-chips" role="group" aria-label="Kind of work">
          <b>Kind of work</b>
          <button type="button" className="vx-chip" aria-pressed={trades.length === 0} onClick={() => setTrades([])}>All work · {allJobs}</button>
          {facets.map((f) => (
            <button key={f.trade} type="button" className="vx-chip" aria-pressed={trades.includes(f.trade)} onClick={() => toggle(f.trade)}>
              {f.trade} · {f.jobs}
            </button>
          ))}
        </div>
        <div className="vx-row">
          <SelectField label="Near" value={nearShown} onChange={(v) => setNear(v)} options={areaNames.map((n) => ({ value: n, label: n }))} placeholder="Pick his area" searchable />
          <div className="vx-chips" role="group" aria-label="Pays at least">
            <b>Pays at least</b>
            {[...PAY_CHIPS, ...(PAY_CHIPS.some((c) => c.value === payShown) ? [] : [{ value: payShown, label: `₹${payShown.toLocaleString('en-IN')}` }])].map((c) => (
              <button key={c.value} type="button" className="vx-chip" aria-pressed={payShown === c.value} onClick={() => setPay(c.value)}>{c.label}</button>
            ))}
          </div>
          <div className="vx-chips" role="group" aria-label="Show">
            <b>Show</b>
            <button type="button" className="vx-chip" aria-pressed={!canBookOnly} onClick={() => setCanBookOnly(false)}>All jobs</button>
            <button type="button" className="vx-chip" aria-pressed={canBookOnly} onClick={() => setCanBookOnly(true)}>Can book now only</button>
          </div>
          <button type="button" className="lb-ca-link" onClick={clear}>Clear</button>
        </div>
        {seeker && (
          <p className="sub" data-testid="vx-seeker">
            For <b>{seeker.name}</b> ({seeker.code}): “Near” and “Pays at least” come from his saved details.
          </p>
        )}
        {data && !data.applied.nearKnown && <p className="warn" role="status">We do not have the map position of {data.applied.near}, so no distances. Pick a nearby area.</p>}
      </section>

      {list.error && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {!data && !list.error && <SkeletonCard height={320} />}
      {data && (
        <section className="card vx-filter">
          <p className="sub" role="status" data-testid="vx-count">
            <b>{data.count === data.total ? `All ${jobsText(data.total)}` : `${data.count} of ${jobsText(data.total)}`}</b>
            {measuring && data.applied.near ? ` · nearest to ${data.applied.near} first` : ''}
          </p>
          {data.items.length === 0 ? (
            <EmptyState emoji="🔎" title="No job matches these filters." />
          ) : (
            <VacancyJobsList
              label="Open jobs"
              rows={data.items}
              near={measuring}
              actions={(row) => {
                const done = Boolean(person) && wanted.includes(`${person}:${row.id}`);
                return (
                  <>
                    <Button variant="primary" disabled={done || (interest.isPending && interest.variables?.row.id === row.id)} onClick={() => wants(row)}>
                      {done ? 'Saved ✓' : 'He wants this'}
                    </Button>
                    <Button variant="secondary" onClick={() => setOpened(row)}>Open</Button>
                    {!unclosable.includes(row.id) && (
                      <CloseJobMenu id={row.id} status={row.status} name={`${row.trade}, ${row.code}`} onRefused={() => setUnclosable((u) => [...u, row.id])} />
                    )}
                  </>
                );
              }}
            />
          )}
          <p className="sub">“He wants this” records his yes for that job (he can pick several). It goes to the owner side in Matches.</p>
        </section>
      )}

      {asking && (
        <WhoIsIt
          row={asking}
          register={to('CA08-Register')}
          onClose={() => setAsking(null)}
          onPick={(code) => {
            const next = new URLSearchParams(params);
            next.set('person', code);
            setParams(next, { replace: true });
            // Picking who he is must not move the filters under the agent's hand.
            setPrefill(false);
            interest.mutate({ row: asking, jobSeekerId: code });
            setAsking(null);
          }}
        />
      )}
      {opened && <OpenJob row={opened} person={person} onClose={() => setOpened(null)} />}
    </div>
  );
}

function WhoIsIt({ row, register, onPick, onClose }: { row: VacancyRow; register: string; onPick: (code: string) => void; onClose: () => void }) {
  const [code, setCode] = useState('');
  return (
    <Modal open onClose={onClose} width={440} title="Who wants this job?">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) onPick(code.trim().toUpperCase());
        }}
      >
        <p className="sub">{row.trade} at {row.business.name}</p>
        <TextField label="His job seeker ID" value={code} onChange={setCode} placeholder="JS-00001" maxLength={40} />
        <div className="vx-row">
          <Button variant="primary" type="submit" disabled={!code.trim()}>Save his yes</Button>
          <Link to={register}>Not registered yet? Register him</Link>
        </div>
      </form>
    </Modal>
  );
}

/** "Open": the job's usual panel (book, add to the call, change) when it is on the open board, else its work card. */
function OpenJob({ row, person, onClose }: { row: VacancyRow; person: string; onClose: () => void }) {
  const board = useQuery({
    queryKey: ['call-work', 'vacancies', 'one', row.code],
    queryFn: () => api.get<VacancyBoard>('/call-work/vacancies', { query: { q: row.code, limit: 20 } }),
  });
  const found = board.data?.rows.find((v) => v.id === row.id);
  if (found) return <VacancyPanel v={found} lane={board.data!.lane} person={person} callAgent onClose={onClose} />;
  return (
    <Modal open onClose={onClose} width={600} title={`${row.trade} · ${row.business.name}`}>
      {board.isPending ? <p className="sub">Loading…</p> : <VacancyWorkCard vacancyId={row.id} portalKey="call-agent" />}
    </Modal>
  );
}
