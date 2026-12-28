import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Modal } from '../../../../components/Modal';
import { useToast } from '../../../../components/Toast';
import { api } from '../../../../lib/api/client';
import { isApiError } from '../../../../lib/api/errors';
import { useScreenPath, usePortal } from '../../../../portals/PortalContext';
import { useAskCallTeam } from '../../../call-agent/CA-CallRequests/api';
import { BookInterviewBox } from '../../BookInterviewBox';
import { Box } from '../kit/Box';
import type { JobSeekerProfile } from './api';
import { dayMonth, pay, when } from './words';

/** "Trying to reach him": when we last did, what still waits for a reply, and the ways to ring. */
export function ReachBox({ profile: p, onCall, callDisabled }: { profile: JobSeekerProfile; onCall?: () => void; callDisabled?: boolean }) {
  const to = useScreenPath();
  const portal = usePortal();
  const toast = useToast();
  const ask = useAskCallTeam();
  const { reach, contact } = p;
  const chatId = contact.chat?.id ?? null;
  const reply = chatId && portal.screens.some((s) => s.id === 'CA18-WhatsApp') ? `${to('CA18-WhatsApp')}?c=${encodeURIComponent(chatId)}` : null;
  return (
    <Box id="reach" title="Trying to reach him" height="h-reach" testId="reach">
      <div className="stats">
        <div>
          <div className="l">We last reached</div>
          <div className="v">{reach.lastReached ? when(reach.lastReached.at) : 'Never'}</div>
          <div className="s">{reach.lastReached?.durationSec ? `call ${reach.lastReached.durationSec} s` : ''}</div>
        </div>
        <div>
          <div className="l">He last wrote</div>
          <div className="v">{reach.lastWroteAt ? when(reach.lastWroteAt) : 'Nothing yet'}</div>
          <div className="s">{reach.lastWroteAt ? 'WhatsApp' : ''}</div>
        </div>
        <div>
          <div className="l">Tries since</div>
          <div className="v">{reach.triesSince}</div>
        </div>
      </div>
      {reach.waitingCount > 0 && (
        <div className="panel" style={{ marginTop: 0, borderColor: '#f5c2c2', background: '#fff7f7' }}>
          <div className="hd">
            <b>Waiting for our reply · {reach.waitingCount}</b>
            {reply && <Link className="b pr" to={reply}>Reply</Link>}
          </div>
          {reach.waiting.map((m) => (
            <div className="hd" key={m.id}>
              <span>{m.text ? `“${m.text}”` : `Message in ${contact.chat?.with ?? 'another agent'}’s chat`}</span>
              <span className="tm">{when(m.at)}</span>
            </div>
          ))}
        </div>
      )}
      {reach.recentCalls.length === 0 && <p className="s">No calls yet.</p>}
      {reach.recentCalls.map((c) => (
        <div className="kvr" key={c.id}>
          <span>
            <b>{c.answered ? 'Call answered' : 'Call not answered'}</b>
            {c.by ? ` · ${c.by}` : ''}
          </span>
          <span className="tm">{when(c.at)}</span>
        </div>
      ))}
      <div className="row-btns">
        {onCall && <button type="button" className="b" disabled={callDisabled} onClick={onCall}>Call now</button>}
        {chatId && (
          <button
            type="button"
            className="b"
            disabled={ask.isPending}
            onClick={() =>
              ask.mutate(chatId, {
                onSuccess: (r) => toast.success(r.alreadyAsked ? 'The call team was already asked to ring.' : 'Call team asked to ring. Nothing was sent.'),
                onError: (e) => toast.error(isApiError(e) ? e.message : 'Could not ask the call team. Try again.'),
              })
            }
          >
            Ask call team to ring
          </button>
        )}
      </div>
    </Box>
  );
}

interface FitRow {
  id: string;
  code: string;
  trade: string;
  roleTitle: string | null;
  area: string | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  business: { name: string };
  bookable: boolean;
}

/** "Job matching": the counts, the vacancies the Matches rules give for this person, and booking from them. */
export function MatchBox({ profile: p }: { profile: JobSeekerProfile }) {
  const manager = p.viewer.role === 'manager';
  const m = p.matching;
  const [book, setBook] = useState<string | null>(null);
  const jobs = useQuery({
    queryKey: ['matches', 'job-seeker', p.id],
    queryFn: () => api.get<{ jobs: FitRow[] }>(`/matches/job-seekers/${encodeURIComponent(p.id)}/vacancies`),
    enabled: m.matches !== null,
    retry: false,
  });
  const rows = jobs.data?.jobs ?? [];
  const trade = p.wants.trades[0]?.trade;
  return (
    <Box id="match" title="Job matching" height="h-jobs" testId="matching" aside={<span className={`p ${m.matches ? 'g' : 'a'}`}>{m.matches ?? 0} matches</span>}>
      <div className="row-btns">
        <span>Matches <b>{m.matches ?? 0}</b></span>
        <span>Offers <b>{m.offers}</b></span>
        <span>Interviews <b>{m.interviews}</b></span>
      </div>
      {m.matches === null && <p className="s">He is not in the matching list now.</p>}
      {m.matches === 0 && <p className="s">None of the {m.openVacancies} open vacancies fits {trade ?? 'his work'} today.</p>}
      {jobs.isError && <p className="s red" role="alert">The fitting jobs could not be loaded.</p>}
      {rows.map((v) => (
        <div className="kvr" key={v.id}>
          <div>
            <b>{v.roleTitle ?? v.trade} · {v.business.name}{v.area ? `, ${v.area}` : ''}</b>
            <div className="s">
              {v.code}
              {v.salaryMinPaise !== null && v.salaryMaxPaise !== null ? ` · ${pay(v.salaryMinPaise, manager)} – ${pay(v.salaryMaxPaise, manager).replace('₹', '')}` : ''}
            </div>
          </div>
          <button type="button" className="b pr" disabled={!v.bookable} onClick={() => setBook(v.id)}>Book interview</button>
        </div>
      ))}
      {rows.length === 0 && (
        <div className="row-btns">
          <button type="button" className="b" disabled>Book interview</button>
          <span className="s">Book opens when a vacancy fits</span>
        </div>
      )}
      <div>
        <div className="l">Interviews and offers</div>
        {p.interviews.length === 0 && <p className="s">No interviews yet.</p>}
        {p.interviews.map((i) => (
          <div className="kvr" key={i.id}>
            <span>{i.vacancy.trade} · {i.business.name}</span>
            <span className="s">{dayMonth(i.steps.find((s) => s.key === 'interview')?.at)}</span>
          </div>
        ))}
      </div>
      <p className="s">Saying no to a job that does not fit what he asked for is not a hit.</p>
      <Modal open={book !== null} onClose={() => setBook(null)} title="Book interview" width={560}>
        {book && <BookInterviewBox vacancyId={book} jobSeekerId={p.id} onClose={() => setBook(null)} />}
      </Modal>
    </Box>
  );
}
