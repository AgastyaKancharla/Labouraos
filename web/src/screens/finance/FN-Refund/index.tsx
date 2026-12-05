import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatusPill } from '../../../components/Badge';
import { DateField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { formatINR } from '../../../lib/format/money';
import { useScreenPath } from '../../../portals/PortalContext';
import { useAuth } from '../../../auth/AuthProvider';
import { FormAction, maxChars, Note, utrWarning } from '../_kit/kit';
import { approveAndPay, daysLeftText, detailsText, rejectRefund, sendToCeo, type RefundRow } from '../_kit/refunds';
import { PayoutDetailsLink } from '../_kit/payoutLink';
import '../_kit/fin.css';

/**
 * One refund — design FN-Refund.dc.html. Every check the system did, and
 * paying it: "Approve and record payment" raises it on the existing approve
 * endpoint (all rules and limits run there) and records the UTR; "Send to
 * CEO" passes a business refund to the CEO instead.
 */
interface Detail {
  ref: string;
  kind: 'business' | 'job_seeker';
  row: RefundRow | null;
  decided: { status: string; paidAt: string | null; utr: string | null; approvedAt: string | null } | null;
  business?: { id: string; code: string; name: string };
  placement?: { id: string; code: string; role: string | null; workerName: string | null; joinedDate: string | null; dropoutReportedAt: string | null; status: string };
  fee?: { feePaise: number; gstPaise: number; totalPaise: number };
  jobSeeker?: { id: string; code: string; name: string; status: string };
  why: string;
  amountPaise: number;
  percent?: number | null;
  checks: { ok: boolean; text: string }[];
  payTo: { method: string; masked: string; verifiedName: string | null; status: string } | null;
  withinLimit: boolean;
  limitPaise: number;
}

export default function RefundDetail() {
  const { id = '' } = useParams();
  const to = useScreenPath();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['finance', 'refund', id], queryFn: () => api.get<Detail>(`/finance/refunds/${id}`) });
  const d = query.data;
  const [utr, setUtr] = useState('');
  const [name, setName] = useState('');
  const todayIst = istDateKey(useNow(60_000));
  const { session } = useAuth();
  const isCeo = session?.staff.role === 'ceo';
  const [paidOn, setPaidOn] = useState('');
  const pay = useMutation({
    mutationFn: () => approveAndPay(d!.row!, { utr: utr.trim(), receiverNameShown: name.trim(), paidOn: paidOn || todayIst }),
    onSuccess: (res) => {
      toast.success(res.sentToCeo ? (res.message ?? 'Sent to the CEO') : 'Refund paid and recorded');
      void queryClient.invalidateQueries();
      navigate(to('FN-Refunds'));
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'),
  });
  const title = d ? `Refund · ${d.kind === 'business' ? (d.business?.name ?? '') : (d.jobSeeker?.name ?? '')}` : 'Refund';
  const row = d?.row ?? null;
  const payable = Boolean(row && row.approval === 'within_limit' && (row.state === 'due' || row.state === 'to_pay'));
  return (
    <div className="lb-page">
      <TopBar icon="refunds" iconTone="orange" back={{ to: to('FN-Refunds'), label: 'Refunds' }} title={title} subtitle="One refund with every check, ready to pay." showSearch={false} />
      {query.error &&
        // NB-10 (5 Dec 2026): say what was not found, with the way back.
        (query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400) ? (
          <EmptyState title="Refund not found" action={<Link className="btn2 lb-btn" to={to('FN-Refunds')}>Back to Refunds</Link>}>
            No refund has this reference. Open it from Refunds.
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ))}
      {query.isPending && <SkeletonCard height={320} />}
      {d && (
        <>
          <div className="two-col fin-two">
            <Card icon="refunds" tone="orange" title="Refund">
              <div className="fin-kv">
                {d.kind === 'business' ? (
                  <>
                    <span>Business</span>
                    <span>
                      {d.business?.name} · {d.business?.code}
                    </span>
                    <span>Placement</span>
                    <span>
                      {d.placement?.code}
                      {d.placement?.role ? ` · ${d.placement.role}` : ''}
                      {d.placement?.dropoutReportedAt ? ` · left, reported ${formatDateIST(d.placement.dropoutReportedAt)}` : ''}
                    </span>
                    <span>Fee paid</span>
                    <span>{d.fee ? `${formatINR(d.fee.totalPaise)} (${formatINR(d.fee.feePaise)} + ${formatINR(d.fee.gstPaise)} GST)` : '—'}</span>
                  </>
                ) : (
                  <>
                    <span>Job seeker</span>
                    <span>
                      {d.jobSeeker?.name} · {d.jobSeeker?.code}
                    </span>
                  </>
                )}
                <span>Why it's owed</span>
                <span>{d.why}</span>
                <span>Refund</span>
                <span>
                  {formatINR(d.amountPaise)}
                  {d.percent ? ` · ${d.percent}%` : ''}
                </span>
                {d.decided && (
                  <>
                    <span>Now</span>
                    <span>
                      {d.decided.paidAt ? `Paid ${formatDateIST(d.decided.paidAt)}${d.decided.utr ? ` · UTR ${d.decided.utr}` : ''}` : d.decided.status.replace(/_/g, ' ')}
                    </span>
                  </>
                )}
              </div>
            </Card>
            <Card icon="checkRegistrations" tone="good" title="Checks done by the system">
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
                {d.checks.map((c) => (
                  <li key={c.text} className={c.ok ? 'fin-good' : 'fin-crit'}>
                    <span aria-hidden="true">{c.ok ? '✓' : '✗'}</span> <span className="sr-only">{c.ok ? 'Passed:' : 'Not passed:'}</span> {c.text}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
          <Card icon="payouts" tone="royal" title="Pay it">
            {!row && <p className="fin-sub">{d.decided?.paidAt ? 'This refund is paid.' : 'This refund is not waiting for Finance.'}</p>}
            {row && row.approval !== 'within_limit' && (
              <p>
                <StatusPill tone="warn">{row.approvalText}</StatusPill> The CEO decides this one on Refund approvals.
              </p>
            )}
            {payable && (
              <>
                <div className="fin-form">
                  <TextField label="Paid to" value={d.payTo ? `${d.payTo.verifiedName ?? ''} · ${d.payTo.masked}${d.payTo.status === 'verified' ? ' (verified)' : ''}` : 'No payout details yet'} onChange={() => undefined} readOnly />
                  <TextField label="Name the UPI app showed" value={name} onChange={setName} required />
                  <TextField label="UTR from the bank" value={utr} onChange={setUtr} placeholder="12-digit UTR" required hint={utrWarning(utr) ?? 'UPI / IMPS: 12 digits · NEFT / RTGS: the bank reference'} />
                  <DateField label="Paid on" value={paidOn || todayIst} onChange={setPaidOn} max={todayIst} required hint="The day the money left the bank" />
                </div>
                {/* S18 (5 Dec 2026): no payout details means it cannot be paid; pressing pay must not approve it half-way. */}
                {!d.payTo && (
                  <div className="fin-row-actions" style={{ marginTop: 8 }}>
                    <span className="fin-less">{row?.details === 'other_payer' ? detailsText(row) : 'Waiting for bank details: send the payout details link, then pay it here.'}</span>
                    {row?.owner && <PayoutDetailsLink owner={row.owner} />}
                  </div>
                )}
                {row?.state === 'to_pay' && daysLeftText(row.approvedDaysAgo) && <p className="fin-sub">{daysLeftText(row.approvedDaysAgo)} (refunds are paid within 7 days of approval)</p>}
                <div className="fin-row-actions" style={{ marginTop: 12 }}>
                  <Button variant="success" onClick={() => pay.mutate()} loading={pay.isPending} disabled={!utr.trim() || !name.trim() || !d.payTo}>
                    Approve and record payment
                  </Button>
                  {d.kind === 'business' && d.placement && row?.state === 'due' && (
                    <FormAction
                      label="Send to CEO"
                      title="Send this refund to the CEO"
                      description="Not sure? The CEO decides it on Refund approvals. Write what the CEO should look at."
                      fields={[{ name: 'reason', kind: 'text', label: 'Why', required: true }]}
                      run={(v) => sendToCeo(d.placement!.id, String(v.reason))}
                      success="Sent to the CEO"
                    />
                  )}
                  {/* P2-05 (5 Dec 2026): an approved refund is cancelled only by the CEO: Finance asks, with the reason. */}
                  {row && !isCeo && (row.paymentStatus === 'approved' || row.paymentStatus === 'failed') && (
                    <FormAction
                      label="Ask the CEO to cancel"
                      title="Ask the CEO to cancel this refund"
                      description="It is already approved, so only the CEO can cancel it. It leaves your pay list and goes to the CEO's Refund approvals with your reason; the CEO cancels it or approves it again."
                      confirmLabel="Send to the CEO"
                      fields={[{ name: 'reason', kind: 'text', label: 'Why it should be cancelled', required: true, check: maxChars(500) }]}
                      run={async (v) => {
                        const res = await api.post(`/finance/refunds/${encodeURIComponent(row.ref)}/ask-ceo-cancel`, { reason: String(v.reason).trim() });
                        navigate(to('FN-Refunds'));
                        return res;
                      }}
                      success="Sent to the CEO to cancel"
                    />
                  )}
                  {row && (isCeo || !(row.paymentStatus === 'approved' || row.paymentStatus === 'failed')) && (
                    <FormAction
                      label="Reject"
                      variant="danger"
                      title="Reject this refund"
                      description={`Only when the refund is not owed (for example the refund-check call found ${d.kind === 'business' ? 'the worker back at the business' : 'him working at a business we introduced'}). The reason is kept in the history and the month-end review.`}
                      confirmLabel="Reject the refund"
                      fields={[{ name: 'reason', kind: 'text', label: 'Reason', required: true, check: maxChars(500) }]}
                      run={async (v) => {
                        const res = await rejectRefund(row.ref, String(v.reason));
                        navigate(to('FN-Refunds'));
                        return res;
                      }}
                      success="Refund rejected · reason saved"
                    />
                  )}
                </div>
              </>
            )}
            <Note>On recording: the money goes from the company account, the UTR is kept, and the CEO sees it in the month-end review · a business refund returns the fee only — its GST stays owed until the CA answers · not sure? Send it to the CEO</Note>
          </Card>
        </>
      )}
    </div>
  );
}
