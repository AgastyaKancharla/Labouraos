import { AadhaarCheckCard } from '../../../ceo/_kit/AadhaarCheck';
import { AgentChecksSection } from '../../RegistrationStatus';
import { useState, type ReactNode } from 'react';
import { useToast } from '../../../../components/Toast';
import { SelectField } from '../../../../components/fields';
import { sentByOf, type SendChannel } from '../../../../components/SendLinkButtons';
import { useT } from '../../../../i18n/I18nProvider';
import type { MessageKey } from '../../../../i18n/en';
import { api } from '../../../../lib/api/client';
import { isApiError } from '../../../../lib/api/errors';
import { WhenSmsCodes } from '../../../../lib/api/serverFeatures';
import { formatINR } from '../../../../lib/format/money';
import { PAYER_RELATIONS } from '../../../call-agent/_registration/options';
import { openWithToken } from '../../../finance/_kit/upload';
import { PaymentProofBox } from '../../PaymentProofBox';
import { PayerNumberPicker } from '../../PayLinks/ToNumberPicker';
import { Box } from '../kit/Box';
import { copyLink, LinkTracker, sendLink, type TrackerCell, type TrackerRow } from '../kit/LinkTracker';
import { useRefreshProfile, type JobSeekerProfile, type ProfileLinkKind, type ProfileLinkRow } from './api';
import { dayMonth, humanize, priced, when } from './words';

/** The kind each row asks the server for. */
const KIND = { consent: 'registration', first: 'first_payment', full: 'full_payment', balance: 'balance' } as const;
const NAMES: Record<ProfileLinkKind, { words: string; plain: string; hint: string }> = {
  consent: { words: 'Consent link', plain: 'Consent link', hint: 'registration · free' },
  first: { words: 'link', plain: 'First payment link', hint: 'first payment' },
  full: { words: 'full link', plain: 'Full payment link', hint: 'pay all at once' },
  balance: { words: 'balance link', plain: 'Balance link', hint: 'after a job is final' },
};

function cellsOf(row: ProfileLinkRow, p: JobSeekerProfile): [TrackerCell, TrackerCell, TrackerCell] {
  const manager = p.viewer.role === 'manager';
  const dash: TrackerCell = { tone: 'no', title: '—' };
  if (row.state === 'not_needed') return [{ tone: 'no', title: 'Not needed', text: row.kind === 'full' ? 'paying in two parts' : 'not needed' }, dash, dash];
  const copied = row.copied ? `Copied ${when(row.copied.at)}${row.copied.by ? ` · ${row.copied.by}` : ''}` : null;
  const sent: TrackerCell = row.sent
    ? {
        tone: row.sent.delivery === 'failed' ? 'bad' : 'ok',
        title: row.sent.delivery === 'failed' ? '✕ Not delivered' : '✓ Sent',
        text: [when(row.sent.at), row.sent.by, row.sent.channel === 'sms' ? 'SMS' : row.sent.channel ? 'WhatsApp' : null].filter(Boolean).join(' · '),
      }
    : copied
      ? { tone: 'wt', title: 'Copied, not sent', text: copied }
      : {
          tone: 'no',
          title: row.state === 'done' ? '—' : row.kind === 'balance' ? 'Not sent yet' : 'Not sent',
          text: row.kind === 'balance' && row.state === 'not_sent' ? 'due when selected · can be sent now' : undefined,
        };
  const opened: TrackerCell = row.opened
    ? { tone: 'ok', title: '✓ Opened', text: when(row.opened.at) }
    : row.sent && row.state === 'waiting'
      ? { tone: 'wt', title: 'Not opened yet', text: row.sent.delivery ? `sent ${when(row.sent.at)} · ${row.sent.delivery}` : undefined }
      : dash;
  const consent = row.consentGiven ? `consent ${row.consentGiven.given} of ${row.consentGiven.of}` : null;
  const payment = p.payments.find((x) => x.kind === row.kind && x.state === 'received');
  const paidWords = row.kind === 'consent' ? '✓ Finished' : `✓ Paid${!manager && typeof row.amountPaise === 'number' ? ` ${formatINR(row.amountPaise)}` : ''}`;
  const finished: TrackerCell = row.finished
    ? {
        tone: 'ok',
        title: paidWords,
        text: [when(row.finished.at), consent, payment?.confirmedBy === 'bank_feed' ? 'bank matched' : payment?.confirmedBy ? `confirmed by ${humanize(payment.confirmedBy)}` : null, payment?.utrLast4 ? `UTR …${payment.utrLast4}` : null]
          .filter(Boolean)
          .join(' · '),
      }
    : row.state === 'expired'
      ? { tone: 'bad', title: '✕ Expired', text: row.opened ? 'opened but never finished' : 'never opened' }
      : row.state === 'waiting' && row.opened
        ? { tone: 'wt', title: 'Opened, NOT finished', text: consent ? `stopped at ${consent}` : undefined }
        : row.state === 'done'
          ? { tone: 'ok', title: paidWords, text: consent ?? undefined }
          : dash;
  return [sent, opened, finished];
}

export function trackerRows(p: JobSeekerProfile): TrackerRow[] {
  const manager = p.viewer.role === 'manager';
  return p.links.map((row) => {
    const n = NAMES[row.kind];
    const name = row.kind === 'consent' ? n.words : priced(row.amountPaise, manager, n.words) ?? n.plain;
    const paidAlready = p.links.some((l) => (l.kind === 'first' || l.kind === 'full') && l.state === 'done');
    const now: TrackerRow['now'] =
      row.state === 'done'
        ? { text: 'Done', tone: 'g' }
        : row.state === 'waiting'
          ? { text: 'Waiting for him', tone: 'a' }
          : row.state === 'expired'
            ? { text: 'Expired', tone: 'r' }
            : row.state === 'not_needed'
              ? { text: 'Not needed', tone: 'gy' }
              : { text: row.kind === 'balance' && paidAlready ? 'Not due yet' : 'Not sent', tone: 'gy' };
    const body = (channel: SendChannel | null, to: string | undefined) => {
      const target = to ? { to } : {};
      const chan = channel ? { channel } : {};
      return row.kind === 'balance' ? { jobSeekerId: p.id, ...chan, ...target } : { jobSeekerId: p.id, ...chan, kind: KIND[row.kind], ...target };
    };
    return {
      key: row.kind,
      name,
      hint: n.hint,
      cells: cellsOf(row, p),
      now,
      button: row.button === 'none' ? null : row.button,
      sendLabel: row.kind === 'balance' ? `Send ${name}` : 'Send link',
      canSend: row.canSend,
      reason: row.reason,
      toNumbers: row.toNumbers,
      send: (to) => sendLink(row.kind === 'balance' ? '/two-part-fee/balance-link' : '/consent/links', body('whatsapp', to)),
      copy: (to) => copyLink(row.kind === 'balance' ? '/two-part-fee/balance-link/copy' : '/consent/links/copy', body(null, to)),
    };
  });
}

function Panel({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" className={`b${open ? ' pr' : ''}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {label}
      </button>
      {open && <div className="panel">{children}</div>}
    </div>
  );
}

/** A family member or friend pays: the link goes only to their number, which must be saved as an extra number. */
function SomeoneElsePays({ profile }: { profile: JobSeekerProfile }) {
  const t = useT();
  const toast = useToast();
  const refresh = useRefreshProfile();
  const [phone, setPhone] = useState('');
  const [relation, setRelation] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = `/job-seekers/${encodeURIComponent(profile.id)}/payment-only-link`;
  const run = async (what: SendChannel | 'copy') => {
    setBusy(true);
    setError(null);
    try {
      if (what === 'copy') {
        const res = await api.post<{ text: string }>(`${path}/copy`, { phone, relation: relation || undefined });
        try {
          await navigator.clipboard.writeText(res.text);
          setText(null);
          toast.success('Copied. Nothing was sent.');
        } catch {
          setText(res.text);
        }
      } else {
        const res = await api.post(path, { phone, relation: relation || undefined, channel: what });
        if (sentByOf(res) === null) setError('Not sent. Use Copy link and send it yourself.');
        else toast.success('Payment link sent to their number');
      }
      refresh();
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <b>A family member or friend pays for him.</b>
      <p className="s">The payment link goes only to their number. His own number does not change and his other messages still go to him. Their number is saved as his extra number.</p>
      <PayerNumberPicker subjectId={profile.id} value={phone} onChange={setPhone} />
      <SelectField label={t('reg.payer.who')} value={relation} onChange={setRelation} options={PAYER_RELATIONS.map((r) => ({ value: r.value, label: t(r.label as MessageKey) }))} />
      <div className="row-btns">
        <button type="button" className="b pr" disabled={!phone || busy} onClick={() => void run('whatsapp')}>Send on WhatsApp</button>
        <WhenSmsCodes>
          <button type="button" className="b" disabled={!phone || busy} onClick={() => void run('sms')}>Send by SMS</button>
        </WhenSmsCodes>
        <button type="button" className="b" disabled={!phone || busy} onClick={() => void run('copy')}>Copy link</button>
      </div>
      {text && <code className="url">{text}</code>}
      {error && <p className="s red" role="alert">{error}</p>}
    </>
  );
}

/** Only where the server offers it (`refundButton`): the server decides who and when. */
function ApproveRefund({ profile }: { profile: JobSeekerProfile }) {
  const toast = useToast();
  const refresh = useRefreshProfile();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const button = profile.refundButton!;
  const goodwill = button.mode === 'goodwill';
  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/job-seekers/${encodeURIComponent(profile.id)}/refund`, { ...(reason.trim() ? { reason: reason.trim() } : {}), ...(goodwill ? { goodwill: true } : {}) });
      toast.success('Refund approved. Finance pays it and records the UTR.');
      refresh();
    } catch (e) {
      setError(isApiError(e) ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <b>{goodwill ? 'Give the money back outside the refund rules.' : 'The refund is due. Approve it.'}</b>
      <p className="s">Before approving, check he is not working at a business we introduced. The money goes back to whoever paid it.</p>
      <label className="f">
        <span>{goodwill ? 'Why (needed)' : 'Note (optional)'}</span>
        <input className="in" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <p className="s red" role="alert">{error}</p>}
      <div>
        <button type="button" className="b pr" disabled={busy || (goodwill && !reason.trim())} onClick={() => void approve()}>
          Approve refund · {formatINR(button.amountPaise)}
        </button>
      </div>
    </>
  );
}

/** "View signed copy": what the person said yes to, and the exact text they saw (Manager and CEO; the server gives the id only to them). */
function SignedCopy({ profile }: { profile: JobSeekerProfile }) {
  const c = profile.consent;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" className={`b${open ? ' pr' : ''}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>View signed copy</button>
      {open && (
        <div className="panel">
          <b>What {profile.header.name} signed</b>
          <div className="kvr"><span>Signed by</span><b>{profile.header.name}{c.signedPhoneLast4 ? ` · phone ending ${c.signedPhoneLast4}` : ''}</b></div>
          <div className="kvr"><span>How</span><b>{humanize(c.method) || '—'}</b></div>
          <div className="kvr"><span>When</span><b>{when(c.at)}</b></div>
          <div className="kvr"><span>Versions</span><b>{[c.termsVersion ? `terms ${c.termsVersion}` : null, c.noticeVersion ? `notice ${c.noticeVersion}` : null].filter(Boolean).join(' · ') || '—'}</b></div>
          <div className="l">He said yes to</div>
          <div className="rad">{c.items.filter((i) => i.given).map((i) => <span key={i.purpose} className="sel">✓ {humanize(i.purpose)}</span>)}</div>
          <div>
            <button
              type="button"
              className="b"
              onClick={() => openWithToken(`/legal/acceptance-text/${c.acceptanceId}`).catch((e) => toast.error(isApiError(e) ? e.message : 'Could not open the signed copy'))}
            >
              Open the exact text he saw
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const ID_CHECK: Record<JobSeekerProfile['consent']['idCheck'], [string, string]> = { verified: ['Verified', 'g'], pending: ['Waiting', 'a'], failed: ['Failed', 'r'], none: ['Off', 'gy'] };
const PAY_STATE: Record<string, [string, string]> = { received: ['Received', 'g'], waiting: ['Waiting', 'a'], failed: ['Failed', 'r'] };
const PAY_KIND: Record<string, string> = { first: 'First payment', full: 'Full payment', balance: 'Balance', refund: 'Refund', other: 'Payment' };

export function MoneySection({ profile: p }: { profile: JobSeekerProfile }) {
  const refresh = useRefreshProfile();
  const manager = p.viewer.role === 'manager';
  const c = p.consent;
  const payerCanPay = p.links.some((l) => (l.kind === 'first' || l.kind === 'full') && l.button !== 'none' && l.canSend);
  const [idWords, idTone] = ID_CHECK[c.idCheck];
  return (
    <Box id="money" title="Links and payments · step by step" testId="money" aside={<span className="s">Links go to his own number, unless “Someone else pays”</span>}>
      <div className="sc money-body">
        <LinkTracker rows={trackerRows(p)} onDone={refresh} />
        <div className="halves">
          <div role="group" aria-label="Payments">
            <div className="l">Payments</div>
            {p.payments.length === 0 && <p className="s">No payments yet.</p>}
            {p.payments.map((x) => (
              <div className="kvr" key={x.id}>
                <div>
                  <b>{!manager && x.amountPaise !== undefined ? formatINR(x.amountPaise) : PAY_KIND[x.kind]} · {x.code}</b>
                  <div className="s">{[dayMonth(x.at), x.confirmedBy === 'bank_feed' ? 'bank matched' : x.confirmedBy ? `confirmed by ${humanize(x.confirmedBy)}` : null, x.utrLast4 ? `UTR …${x.utrLast4}` : null].filter(Boolean).join(' · ')}</div>
                </div>
                <span className={`p ${PAY_STATE[x.state][1]}`}>{PAY_STATE[x.state][0]}</span>
              </div>
            ))}
            <div className="kvr"><b>Refunds · proofs</b><span className="p gy">{p.refunds} · {p.proofs}</span></div>
            <PaymentProofBox subjectType="job_seeker" subjectId={p.id} />
            {payerCanPay && (
              <Panel label="Someone else pays">
                <SomeoneElsePays profile={p} />
              </Panel>
            )}
            {p.refundButton && !manager && (
              <Panel label="Approve refund early">
                <ApproveRefund profile={p} />
              </Panel>
            )}
          </div>
          <div role="group" aria-label="Consent and terms">
            <div className="l">Consent and terms · legal record</div>
            <div className="kvr">
              <div>
                <b>Consents</b>
                <div className="s">{[`${c.given} of ${c.of}`, c.at ? when(c.at) : null, c.noticeVersion ? `notice ${c.noticeVersion}` : null].filter(Boolean).join(' · ')}</div>
              </div>
              <span className={`p ${c.given >= c.of ? 'g' : 'a'}`}>{c.given} of {c.of}</span>
            </div>
            <div className="kvr">
              <div>
                <b>Terms</b>
                <div className="s">{c.termsVersion ? `job seeker ${c.termsVersion} · ${when(c.termsAcceptedAt)}` : 'not accepted yet'}</div>
              </div>
              <span className={`p ${c.termsVersion ? 'g' : 'gy'}`}>{c.termsVersion ? 'Accepted' : 'No'}</span>
            </div>
            <ul className="consent-items" aria-label="Consent items">
              {c.items.map((i) => (
                <li key={i.purpose} className="s">{humanize(i.purpose)} · {i.given ? `Given ${when(i.at)}` : 'Not given'}</li>
              ))}
            </ul>
            <div className="kvr"><b>ID check</b><span className={`p ${idTone}`}>{idWords}</span></div>
            {c.acceptanceId && <SignedCopy profile={p} />}
            {/* The ID photos, the "Looks right" decision and the under-18 stop: the office's card; a call agent gets their own checks. */}
            {p.viewer.role === 'call_agent' ? <AgentChecksSection refId={p.id} title="Consent and ID checks" /> : <AadhaarCheckCard jobSeekerId={p.id} />}
          </div>
        </div>
      </div>
    </Box>
  );
}
