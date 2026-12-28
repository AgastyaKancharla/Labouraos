import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { firstName, leaveWorkCount, leaveWorkLine, type RequestDetail, type RequestView } from './api';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * 5 Dec 2026 (Team Lead and Manager test plans, S-5 / S11): approving a leave
 * gives the same choices wherever it is clicked. The quick Approve on Home and
 * the Requests lists loads the request, offers the same hand-over of the
 * absent person's follow-ups, missed calls and app sign-ups as the one-request
 * screen, and says how many days are unpaid.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Wed 25 Nov" for a yyyy-mm-dd day. */
export function leaveDayLabel(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? ymd : `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Every calendar day from..to (yyyy-mm-dd), inclusive. */
export function leaveDaysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return out;
  for (let t = start.getTime(); t <= end.getTime() && out.length < 100; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * The days to send with a part approval. The From/To pickers start empty
 * (meaning the first and last asked day), so the values are worked out here
 * and sent as they are shown — never an empty string (Manager plan S2).
 */
export function partDays(range: string[], pickedFrom: string, pickedTo: string): { from: string; to: string; all: boolean } {
  const from = pickedFrom && range.includes(pickedFrom) ? pickedFrom : range[0] ?? '';
  const to = pickedTo && range.includes(pickedTo) && pickedTo >= from ? pickedTo : range[range.length - 1] ?? '';
  return { from, to, all: from === range[0] && to === range[range.length - 1] };
}

/** "This day is unpaid" / "2 days of 3 days unpaid — 1 day of planned leave left", or '' when all paid. */
export function unpaidLine(request: Pick<RequestView, 'kind' | 'details'>): string {
  if (request.kind !== 'leave') return '';
  const unpaid = Number(request.details.unpaidIfApproved ?? 0);
  const left = request.details.leaveLeftDays;
  if (!unpaid || left === null || left === undefined) return '';
  const days = Number(request.details.days ?? 0);
  const kind = request.details.leaveKind === 'emergency' ? 'emergency' : request.details.leaveKind === 'paid_other' ? 'paid' : 'planned';
  const dayWord = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const split = unpaid >= days ? (days === 1 ? 'This day is unpaid' : `All ${dayWord(days)} are unpaid`) : `${dayWord(unpaid)} of ${dayWord(days)} unpaid`;
  return `${split} — ${dayWord(Number(left))} of ${kind} leave left`;
}

export type HandoverBody = { mode: 'keep' } | { mode: 'share' } | { mode: 'teammate'; staffId: string };

/** Whether the approval should carry a hand-over choice (full-day leave with work to move). */
export function offersHandover(r: Pick<RequestDetail, 'kind' | 'status' | 'followUps'> | undefined): boolean {
  const fu = r?.followUps;
  return Boolean(r && r.kind === 'leave' && fu && leaveWorkCount(fu) > 0 && fu.handoverNeeded !== false && r.status === 'pending');
}

/** The default choice: share between two or more teammates, the one teammate, else keep. */
export function defaultHandover(fu: RequestDetail['followUps']): string {
  const mates = fu?.teammates ?? [];
  return mates.length > 1 ? 'share' : mates.length === 1 ? mates[0].id : 'keep';
}

export function handoverBody(choice: string): HandoverBody {
  return choice === 'keep' ? { mode: 'keep' } : choice === 'share' ? { mode: 'share' } : { mode: 'teammate', staffId: choice };
}

/** "Their work on those days goes to" — the same picker on every screen. */
export function HandoverSelect({ fu, value, onChange, who, days }: { fu: RequestDetail['followUps']; value: string; onChange: (v: string) => void; who: string; days: number }) {
  const mates = fu?.teammates ?? [];
  return (
    <label className="field" style={{ marginTop: 12 }}>
      Their work {days === 1 ? 'that day' : 'on those days'} goes to
      <SearchSelect value={value} onChange={(e) => onChange(e.target.value)}>
        {mates.length > 1 && <option value="share">{`Share between ${mates.map((m) => firstName(m.name)).join(' and ')}`}</option>}
        {mates.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
        <option value="keep">Keep for their return</option>
      </SearchSelect>
      <span className="tl-sub">
        {leaveWorkLine(fu)}. It moves on the morning the leave starts; shared means each item goes to whoever has the fewest open items. People and app sign-ups (and follow-ups not done) move back to {who} after the leave.
      </span>
    </label>
  );
}

/**
 * Approve a leave from a list (Home, Requests): opens a dialog that loads the
 * request and offers the hand-over choice, so the absent person's work does
 * not sit untouched. Other kinds keep their plain confirm.
 */
export function LeaveApproveButton({ request, extra }: { request: RequestView; extra?: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [choice, setChoice] = useState('');
  const toast = useToast();
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: ['requests', 'one', request.ref],
    queryFn: () => api.get<RequestDetail>(`/requests/${encodeURIComponent(request.ref)}`),
    enabled: open,
  });
  const r = detail.data;
  const offer = offersHandover(r);
  const picked = choice || defaultHandover(r?.followUps);
  const who = request.about && request.about.type !== 'staff' ? request.about.code : firstName(request.person?.name);
  const mutation = useMutation({
    mutationFn: () =>
      api.post(`/requests/${encodeURIComponent(request.ref)}/decide`, {
        decision: 'approved',
        reason: note.trim() || undefined,
        ...(offer ? { followUps: handoverBody(picked) } : {}),
      }),
    onSuccess: () => {
      toast.success('Approved · the request is closed for everyone');
      setOpen(false);
      setNote('');
      void qc.invalidateQueries();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'),
  });
  const unpaid = unpaidLine(request);
  return (
    <>
      <Button variant="success" onClick={() => setOpen(true)}>
        Approve
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Approve: ${request.title.toLowerCase()} · ${request.person?.name ?? who}`}
        dismissible={!mutation.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button variant="success" onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={detail.isPending || detail.isError}>
              Approve
            </Button>
          </>
        }
      >
        <p style={{ marginTop: 0 }}>
          {request.summary}
          {extra ? ` · ${extra}` : ''}
          {unpaid ? ` · ${unpaid}` : ''}
        </p>
        {detail.isPending && <p className="tl-sub">Checking their follow-ups and calls on those days…</p>}
        {detail.isError && <p className="tl-sub">Could not load the request. Close and try again, or open it.</p>}
        {r && offer && <HandoverSelect fu={r.followUps} value={picked} onChange={setChoice} who={who} days={Number(request.details.days ?? 0)} />}
        {r && !offer && r.followUps && leaveWorkCount(r.followUps) > 0 && <p className="tl-sub">A half day: their follow-ups stay with them.</p>}
        <TextField label="Note (optional)" value={note} onChange={setNote} />
      </Modal>
    </>
  );
}
