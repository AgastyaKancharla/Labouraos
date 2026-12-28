import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { formatINR } from '../../../../lib/format/money';
import { usePortal, useScreenPath } from '../../../../portals/PortalContext';
import { Link } from 'react-router-dom';
import { FirstHireCard } from '../../FirstHireCard';
import { PaymentProofBox } from '../../PaymentProofBox';
import { Box } from '../kit/Box';
import { copyLink, LinkTracker, sendLink, type TrackerCell, type TrackerRow } from '../kit/LinkTracker';
import type { BusinessLink, BusinessProfile } from './api';
import { dayMonth, fullDate, humanize, when } from './words';

const enc = encodeURIComponent;

function cellsOf(l: BusinessLink): [TrackerCell, TrackerCell, TrackerCell] {
  const dash: TrackerCell = { tone: 'no', title: '—' };
  if (l.state === 'not_needed') return [{ tone: 'no', title: 'Not needed', text: 'paid at selection' }, dash, dash];
  const sent: TrackerCell = l.sentAt
    ? { tone: 'ok', title: '✓ Sent', text: [when(l.sentAt), l.sentBy, l.channel === 'sms' ? 'SMS' : l.channel ? 'WhatsApp' : null].filter(Boolean).join(' · ') }
    : { tone: 'no', title: l.state === 'done' ? '—' : 'Not sent' };
  const opened: TrackerCell = l.openedAt ? { tone: 'ok', title: '✓ Opened', text: when(l.openedAt) } : dash;
  const done = l.kind === 'agreement' ? '✓ Signed' : '✓ Paid';
  const finished: TrackerCell = l.state === 'done'
    ? { tone: 'ok', title: done, text: l.finishedAt ? when(l.finishedAt) : undefined }
    : l.state === 'expired'
      ? { tone: 'bad', title: '✕ Expired' }
      : l.late
        ? { tone: 'bad', title: 'Late', text: 'not paid by its due time' }
        : l.state === 'waiting' && l.openedAt
          ? { tone: 'wt', title: 'Opened, NOT finished' }
          : dash;
  return [sent, opened, finished];
}

/** Where each link is sent and copied from: the same routes as the other screens. */
function routesOf(l: BusinessLink, businessId: string): { send: string; copy: string } {
  const base = `/businesses/${enc(businessId)}`;
  const placement = `/placements/${enc(l.placementId ?? '')}`;
  switch (l.kind) {
    case 'agreement':
      return { send: `${base}/journey/resend`, copy: `${base}/journey/copy` };
    case 'first_fee':
      return { send: `${base}/first-hire/payment-request`, copy: `${base}/first-hire/payment-request/copy` };
    case 'selection':
      return { send: `${placement}/resend-payment`, copy: `${placement}/resend-payment/copy` };
    case 'guarantee_upgrade':
      return { send: `${placement}/guarantee-upgrade`, copy: `${placement}/guarantee-upgrade/copy` };
  }
}

export function trackerRows(p: BusinessProfile): TrackerRow[] {
  return p.links.map((l) => {
    const price = typeof l.amountPaise === 'number' ? `${formatINR(l.amountPaise)} ` : '';
    const name =
      l.kind === 'agreement' ? 'Agreement link'
        : l.kind === 'first_fee' ? `${price}first payment link`
          : l.kind === 'selection' ? `${price}selection fee link${l.placementCode ? ` · ${l.placementCode}` : ''}`
            : `${price}guarantee link${l.placementCode ? ` · ${l.placementCode}` : ''}`;
    const hint = l.kind === 'agreement' ? 'sign · ID and proofs · vacancies' : l.kind === 'first_fee' ? 'first person' : l.kind === 'selection' ? 'person selected' : 'add the guarantee';
    const now: TrackerRow['now'] =
      l.state === 'done' ? { text: 'Done', tone: 'g' }
        : l.late ? { text: 'Late', tone: 'r' }
          : l.state === 'waiting' ? { text: 'Waiting for them', tone: 'a' }
            : l.state === 'expired' ? { text: 'Expired', tone: 'r' }
              : l.state === 'not_needed' ? { text: 'Not needed', tone: 'gy' }
                : { text: 'Not sent', tone: 'gy' };
    // Only the agreement and the first payment can go to a saved extra number (send-to-other-number).
    const elsewhere = l.kind === 'agreement' || l.kind === 'first_fee';
    const routes = routesOf(l, p.header.id);
    return {
      key: l.kind === 'selection' || l.kind === 'guarantee_upgrade' ? `${l.kind}-${l.placementId}` : l.kind,
      name,
      hint,
      cells: cellsOf(l),
      now,
      button: l.button === 'none' ? null : l.button,
      sendLabel: 'Send link',
      canSend: l.canSend,
      reason: l.reason,
      toNumbers: elsewhere ? l.toNumbers : [],
      send: (to) =>
        elsewhere && to && to !== 'main' && to !== 'whatsapp'
          ? sendLink(`/businesses/${enc(p.header.id)}/send-to-other-number`, { purpose: l.kind === 'agreement' ? 'agreement' : 'payment', extraNumberId: to, channel: 'whatsapp' })
          : sendLink(routes.send, { channel: 'whatsapp' }),
      copy: () => copyLink(routes.copy, {}),
    };
  });
}

export function LinksSection({ profile: p, role }: { profile: BusinessProfile; role: 'ceo' | 'call_agent' }) {
  const qc = useQueryClient();
  const [plan, setPlan] = useState(false);
  return (
    <Box id="money" title="Links and payments · step by step" testId="money" aside={<span className="s">Links go to the business number unless you pick another saved number</span>}>
      <LinkTracker rows={trackerRows(p)} onDone={() => void qc.invalidateQueries()} />
      <Payments profile={p} role={role} />
      <div>
        <button type="button" className={`b${plan ? ' pr' : ''}`} aria-expanded={plan} onClick={() => setPlan((v) => !v)}>Fee plan</button>
        {plan && <FirstHireCard businessId={p.header.id} viewer={role === 'ceo' ? 'ceo' : 'agent'} canChoosePlan={role === 'ceo' ? true : (p.header.verificationStatus ?? 'lead') === 'lead'} />}
      </div>
      <PaymentProofBox subjectType="business" subjectId={p.header.id} />
    </Box>
  );
}

/** The CEO reads amounts and the total received; a call agent only paid or not paid (no rupee totals). */
function Payments({ profile: p, role }: { profile: BusinessProfile; role: 'ceo' | 'call_agent' }) {
  const to = useScreenPath();
  const portal = usePortal();
  const money = role === 'ceo' && p.showsMoney;
  const total = p.payments.filter((x) => x.state === 'received' && x.type !== 'refund').reduce((sum, x) => sum + (x.amountPaise ?? 0), 0);
  return (
    <div data-testid="payments">
      <span className="l">Payments</span>
      {p.payments.length === 0 && <p className="s">No payment yet.</p>}
      {p.payments.map((x) => (
        <div className="kvr" key={x.id}>
          <span>
            {x.code} · {humanize(x.type)} · {dayMonth(x.at)}
            {x.placementId && portal.screens.some((s) => s.id === 'C-Placement') && <> · <Link className="lnk" to={to('C-Placement', { id: x.placementId })}>placement</Link></>}
          </span>
          <span>
            {money && typeof x.amountPaise === 'number' && <b>{formatINR(x.amountPaise)} </b>}
            <span className={`p ${x.state === 'received' ? 'g' : x.state === 'failed' ? 'r' : 'a'}`}>{x.state === 'received' ? 'Paid' : x.state === 'failed' ? 'Failed' : 'Not paid'}</span>
          </span>
        </div>
      ))}
      {money && total > 0 && <div className="kvr"><span>Received in all{p.promise15 ? ` · first paid ${fullDate(p.promise15.paidAt)}` : ''}</span><b>{formatINR(total)}</b></div>}
      {(p.refunds.asked > 0 || p.refunds.paidBack > 0) && <p className="s">Refunds: {p.refunds.asked} asked · {p.refunds.paidBack} paid back</p>}
    </div>
  );
}
