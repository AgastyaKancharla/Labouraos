import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ButtonLink, Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { useToast } from '../../../components/Toast';
import { LogOutPersonButton } from '../../../attendance/LogOutPersonButton';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { minutesText, useRefreshTodayBoard, type ActRow, type TodayBoard } from './todayBoard';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * "Act now" on the Team Lead's Today page (Team Lead redesign, owner 21 Dec 2026): one list, the latest red first,
 * and every line has a button. A shared piece, so the Manager's pages can use it later.
 *
 * Giving work away is one item at a time (owner: whatever an agent takes stays with that agent; only leave moves
 * work, and that is automatic). So "Give to…" is only on a waiting chat or missed call, never "all of an agent's work".
 */
interface MissedCallNumbers {
  rows: Array<{ id: string; ids: string[]; maskedPhone: string }>;
}

function GiveTo({ row, agents, url, done }: { row: ActRow; agents: TodayBoard['giveTo']; url: string; done: () => void }) {
  const toast = useToast();
  const [staffId, setStaffId] = useState('');
  const others = agents.filter((a) => a.id !== row.holder?.id);
  const give = useMutation({
    mutationFn: () => api.post(url, { staffId }),
    onSuccess: () => {
      toast.success(`Given to ${agents.find((a) => a.id === staffId)?.name ?? 'the agent'}`);
      setStaffId('');
      done();
    },
    onError: (e) => toast.error(isApiError(e) ? e.message : 'Could not give it. Try again.'),
  });
  if (others.length === 0) return null;
  return (
    <span className="tl-give">
      <SearchSelect aria-label={`Give to (${row.title})`} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
        <option value="">Give to…</option>
        {others.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
            {a.loggedIn ? '' : ' (not logged in)'}
          </option>
        ))}
      </SearchSelect>
      {staffId && (
        <Button size="compact" variant="primary" loading={give.isPending} onClick={() => give.mutate()}>
          Give
        </Button>
      )}
    </span>
  );
}

function Remind({ staffId, name, text, label = 'Remind' }: { staffId: string; name: string; text: string; label?: string }) {
  const toast = useToast();
  const remind = useMutation({
    mutationFn: () => api.post('/team-lead/remind', { staffId, text }),
    onSuccess: () => toast.success(`Reminder sent to ${name}`),
    onError: (e) => toast.error(isApiError(e) ? e.message : 'Could not send the reminder'),
  });
  return (
    <Button size="compact" loading={remind.isPending} onClick={() => remind.mutate()}>
      {label}
    </Button>
  );
}

export function ActNow({ board }: { board: TodayBoard }) {
  const to = useScreenPath();
  const refresh = useRefreshTodayBoard();
  const done = () => void refresh();
  const rows = board.actNow;
  // A missed caller's whole number comes from the missed-call list (that answer is audit-logged), read once per set
  // of missed calls on the page, never on the 10-second refresh.
  const missedIds = rows.filter((r) => r.ref.callbackId).map((r) => String(r.ref.callbackId)).sort();
  const numbers = useQuery({
    queryKey: ['telephony', 'missed-calls', 'numbers', missedIds.join(',')],
    queryFn: () => api.get<MissedCallNumbers>('/telephony/missed-calls'),
    enabled: missedIds.length > 0,
    staleTime: Infinity,
    retry: false,
  });
  const numberOf = (callbackId: unknown) => numbers.data?.rows.find((r) => r.id === callbackId || r.ids.includes(String(callbackId)))?.maskedPhone ?? null;

  if (rows.length === 0) {
    return (
      <Card title="Act now">
        <p className="tl-sub" style={{ fontSize: 14 }}>
          Nothing needs you right now. Next check: the floor below.
        </p>
      </Card>
    );
  }

  const buttons = (row: ActRow): ReactNode => {
    const staffId = typeof row.ref.staffId === 'string' ? row.ref.staffId : null;
    const name = row.title.split(' is ')[0].split(' has ')[0];
    switch (row.kind) {
      case 'chat_waiting':
        return (
          <>
            <GiveTo row={row} agents={board.giveTo} url={`/whatsapp/conversations/${row.ref.conversationId}/assign`} done={done} />
            <ButtonLink size="compact" to={`${to('CA18-WhatsApp')}?c=${row.ref.conversationId}`}>
              Open chat
            </ButtonLink>
          </>
        );
      case 'missed_call':
        return (
          <>
            <GiveTo row={row} agents={board.giveTo} url={`/telephony/callbacks/${row.ref.callbackId}/assign`} done={done} />
            <ButtonLink size="compact" to={to('T-MissedCalls')}>
              Open missed calls
            </ButtonLink>
          </>
        );
      case 'nobody_has_it':
        return row.ref.what === 'chat' ? (
          <>
            <GiveTo row={row} agents={board.giveTo} url={`/whatsapp/conversations/${row.ref.conversationId}/assign`} done={done} />
            <ButtonLink size="compact" to={to('CA18-WhatsApp')}>
              Open WhatsApp
            </ButtonLink>
          </>
        ) : (
          <>
            <GiveTo row={row} agents={board.giveTo} url={`/telephony/callbacks/${row.ref.callbackId}/assign`} done={done} />
            <ButtonLink size="compact" to={to('T-MissedCalls')}>
              Open missed calls
            </ButtonLink>
          </>
        );
      case 'login_code':
      case 'password_reset':
        return (
          <ButtonLink size="compact" variant="primary" to={`${to('T-Approvals')}?tab=login`}>
            Show code
          </ButtonLink>
        );
      case 'id_check':
        return (
          <ButtonLink size="compact" variant="primary" to={`${to('T-Approvals')}?tab=id-checks`}>
            Check
          </ButtonLink>
        );
      case 'agent_over_break':
      case 'agent_idle':
      case 'agent_not_logged_in':
        return staffId ? (
          <>
            <Remind staffId={staffId} name={name} text={row.kind === 'agent_not_logged_in' ? 'Your shift has started. Please log in.' : row.kind === 'agent_over_break' ? 'Your break is over. Please come back.' : 'You are idle. Please pick up your next task.'} />
            {row.kind !== 'agent_not_logged_in' && <LogOutPersonButton staffId={staffId} name={name} status={row.kind === 'agent_idle' ? 'idle' : 'short_break'} />}
          </>
        ) : null;
      case 'request':
        return (
          <ButtonLink size="compact" variant="primary" to={to('T-Req-Sneha', { id: String(row.ref.ref) })}>
            Approve or reject
          </ButtonLink>
        );
      case 'interview_result_overdue':
        return (
          <>
            {staffId && row.holder && <Remind staffId={staffId} name={row.holder.name} label="Remind agent" text={`${row.title}. Please call the owner for the result.`} />}
            <ButtonLink size="compact" to={`${to('T-Team')}?tab=work`}>
              Open
            </ButtonLink>
          </>
        );
      case 'no_show_to_review':
        return (
          <ButtonLink size="compact" to={`${to('T-Team')}?tab=work`}>
            Review
          </ButtonLink>
        );
      case 'visit_proof':
        return (
          <ButtonLink size="compact" variant="primary" to={`${to('T-Approvals')}?tab=visit-proof`}>
            Check proof
          </ButtonLink>
        );
      default:
        return null;
    }
  };

  return (
    <Card title={`Act now (${rows.length})`}>
      <div className="tl-act" role="list" aria-label="Act now">
        {rows.map((row) => {
          const number = row.ref.callbackId && row.kind === 'missed_call' ? numberOf(row.ref.callbackId) : null;
          const meta = [row.holder ? `With ${row.holder.name}` : null, number, row.detail].filter(Boolean).join(' · ');
          return (
            <div key={row.key} role="listitem" className={row.tone === 'red' ? 'tl-act__row is-red' : 'tl-act__row'}>
              <span className="tl-act__bar" aria-hidden="true" />
              <div>
                <div className="tl-act__title">{row.title}</div>
                <div className="tl-act__meta">
                  {row.minutes !== null && <span className={row.tone === 'red' ? 'tl-act__late' : undefined}>{minutesText(row.minutes)}</span>}
                  {row.minutes !== null && meta ? ' · ' : ''}
                  {meta}
                </div>
              </div>
              <div className="tl-act__btns">{buttons(row)}</div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
