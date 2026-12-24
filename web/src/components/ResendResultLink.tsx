import { useState } from 'react';
import { api } from '../lib/api/client';
import { isApiError } from '../lib/api/errors';
import { formatTimeIST } from '../lib/format/date';
import { Button } from './Button';
import { CopyLinkButton } from '../screens/call-agent/_lib/CopyLinkButton';

/**
 * "Resend the result link to the owner" (4 Dec 2026): once the interview time is over and the
 * owner's result request went (resultRequestSentAt) with no result yet, a fresh result link goes
 * to the owner (POST /interviews/:id/resend-result-link, at most once in 30 minutes per interview;
 * the server checks who may press it). On the test site the answer carries the link, so the
 * yellow test banner shows "Open link".
 */
export function canResendResultLink(i: { status: string; resultRequestSentAt?: string | null; resultRecordedAt?: string | null; result?: string | null }): boolean {
  return i.status === 'confirmed' && !!i.resultRequestSentAt && !i.resultRecordedAt && !i.result;
}

export function ResendResultLink({ interviewId }: { interviewId: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ nextAllowedAt?: string }>(`/interviews/${encodeURIComponent(interviewId)}/resend-result-link`);
      setDone(res?.nextAllowedAt ? `Result link sent to the owner. Can be sent again after ${formatTimeIST(res.nextAllowedAt)}.` : 'Result link sent to the owner.');
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  };
  // 23 Dec 2026: "Copy link" beside the send: the same result link to paste in the owner's chat (nothing is sent).
  const copy = <CopyLinkButton quiet copyPath={`/interviews/${encodeURIComponent(interviewId)}/resend-result-link/copy`} testId="copy-result-link" />;
  if (done) return <span style={{ marginLeft: 8, display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><span className="sub" data-testid="resend-result-done">{done}</span>{copy}</span>;
  return (
    <span style={{ marginLeft: 8, display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <Button variant="secondary" size="compact" loading={busy} disabled={busy} onClick={() => void send()} data-testid="resend-result-link">
        Resend result link to owner
      </Button>
      {copy}
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
