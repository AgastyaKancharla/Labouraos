import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DateField, MoneyField, TextField } from '../../../components/fields';
import { Modal } from '../../../components/Modal';
import { ZoomablePhoto } from '../../../components/PhotoLightbox';
import { inyoraEn, inyoraTab } from '../../../i18n/inyora';
import { api, apiBlob } from '../../../lib/api/client';
import { ApiError, isApiError } from '../../../lib/api/errors';
import { formatDateTimeIST, istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActionButton } from '../_kit/actions';
import { CountsLine } from '../_kit/CountsLine';
import { fill, type PaymentCard } from './data';

const w = inyoraTab.pay;
/** Each photo comes from WhatsApp when asked: the first few open by themselves, the rest on a tap. */
const OPEN_BY_ITSELF = 3;
const STATUS_TONE: Record<PaymentCard['status'], StatusTone> = { received: 'good', not_received: 'muted', needs_finance: 'warn', to_check: 'info' };

const amountText = (p: PaymentCard) => (p.amountPaise === null ? w.unknownAmount : formatINR(p.amountPaise));
const utrText = (p: PaymentCard) => p.utr ?? (p.utrLast4 ? fill(w.utrEnds, { last4: p.utrLast4 }) : w.notRead);
/** The time on the photo as a moment, or null when it is missing or not a date. */
const paidMoment = (p: PaymentCard) => {
  const at = p.paidAtShown ? new Date(p.paidAtShown) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
};
const paidAtText = (p: PaymentCard) => {
  const at = paidMoment(p);
  return at ? formatDateTimeIST(at) : (p.paidAtShown ?? w.notRead);
};

export function PaymentsToCheck({ toCheck, decided, note, onNote }: { toCheck: PaymentCard[]; decided: PaymentCard[]; note: string | null; onNote: (text: string) => void }) {
  return (
    <Card title={`${w.title} (${toCheck.length})`} className="iny-pay">
      <div id="inyora-payments" data-testid="inyora-payments">
        {note && (
          <p className="iny-note" role="status">
            {note}
          </p>
        )}
        {toCheck.length > 0 && <p className="iny-text">{w.intro}</p>}
        <ul className="iny-paylist">
          {toCheck.map((p, i) => (
            <PaymentToCheck key={p.id} p={p} openPhoto={i < OPEN_BY_ITSELF} onNote={onNote} />
          ))}
        </ul>
        <DecidedList rows={decided} />
        <CountsLine>{w.counts}</CountsLine>
      </div>
    </Card>
  );
}

function PaymentToCheck({ p, openPhoto, onNote }: { p: PaymentCard; openPhoto: boolean; onNote: (text: string) => void }) {
  const to = useScreenPath();
  const name = p.person.name;
  return (
    <li className="iny-paycard" data-testid={`inyora-payment-${p.id}`}>
      <Photo messageId={p.messageId} name={name} openNow={openPhoto} />
      <div className="iny-paycard__body">
        <div className="iny-paycard__head">
          <div>
            <strong>{name}</strong> <span className="ceo-sub">{p.person.code}</span>
          </div>
          <strong className="iny-amount">{amountText(p)}</strong>
        </div>
        {p.warnings.length > 0 && (
          <div className="iny-warn">
            <strong>{w.warningsHead}</strong>
            <ul>
              {p.warnings.map((code) => (
                <li key={code}>
                  {w.warnings[code] ?? w.warningOther}
                  {code === 'amount_differs' && p.expectedPaise !== null && ` ${fill(w.shouldBe, { amount: formatINR(p.expectedPaise) })}`}
                </li>
              ))}
            </ul>
          </div>
        )}
        <dl className="iny-dl">
          <dt>{w.utr}</dt>
          <dd>{utrText(p)}</dd>
          <dt>{w.payer}</dt>
          <dd>{p.payerName ?? w.notRead}</dd>
          <dt>{w.payee}</dt>
          <dd>{p.payeeName ?? w.notRead}</dd>
          <dt>{w.paidAt}</dt>
          <dd>{paidAtText(p)}</dd>
          <dt>{w.sentAt}</dt>
          <dd>{formatDateTimeIST(p.sentAt)}</dd>
        </dl>
        <p className={p.inBank ? 'iny-bank iny-good' : 'iny-bank'}>{p.inBank ? w.inBank : p.utr ? w.notInBank : w.noBankCheck}</p>
      </div>
      <div className="iny-actions">
        <ReceivedButton p={p} onNote={onNote} />
        <ActionButton
          label={w.notReceived}
          title={fill(w.noTitle, { name })}
          description={w.noText}
          confirmLabel={w.noButton}
          reason={{ label: w.noReason }}
          run={async ({ reason }) => {
            await api.post(`/sales-bot/payments/${encodeURIComponent(p.id)}/not-received`, reason ? { reason } : {});
            onNote(`${name}: ${w.noDone}`);
          }}
          success={w.noDone}
        />
        {p.conversationId && (
          <ButtonLink to={`${to('CA18-WhatsApp')}?c=${p.conversationId}`} aria-label={`${inyoraEn.open}: ${name}`}>
            {w.openChat}
          </ButtonLink>
        )}
      </div>
    </li>
  );
}

/** The one step that marks money as received: he checks the UTR, the amount and the day himself. Only the day is sent, never a made-up clock time. */
function ReceivedButton({ p, onNote }: { p: PaymentCard; onNote: (text: string) => void }) {
  const now = useNow(60_000);
  const queryClient = useQueryClient();
  const shown = paidMoment(p);
  const firstDay = istDateKey(shown && shown <= now ? shown : p.sentAt);
  const [open, setOpen] = useState(false);
  const [utr, setUtr] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [day, setDay] = useState('');
  const busy = useRef(false);
  const start = () => {
    setUtr(p.utr ?? '');
    setAmount(p.amountPaise);
    setDay(firstDay);
    send.reset();
    setOpen(true);
  };
  const digits = utr.replace(/\s+/g, '');
  const utrOk = /^\d{12}$/.test(digits);
  const send = useMutation({
    mutationFn: () => api.post<{ outcome: 'paid' | 'needs_finance'; message: string }>(`/sales-bot/payments/${encodeURIComponent(p.id)}/received`, { utr: digits, amountPaise: amount, receivedAt: day }),
    onSuccess: async (answer) => {
      onNote(`${p.person.name}: ${answer.message}`);
      setOpen(false);
      await queryClient.invalidateQueries();
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  const submit = () => {
    if (busy.current) return;
    busy.current = true;
    send.mutate();
  };
  return (
    <>
      <Button variant="success" onClick={start}>
        {w.received}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={fill(w.confirmTitle, { name: p.person.name })}
        dismissible={!send.isPending}
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={send.isPending}>
              {w.cancel}
            </Button>
            <Button variant="success" onClick={submit} loading={send.isPending} disabled={!utrOk || !amount || !day}>
              {w.confirmButton}
            </Button>
          </>
        }
      >
        <p className="iny-rule">{w.confirmRule}</p>
        <TextField label={w.confirmUtr} value={utr} onChange={setUtr} inputMode="numeric" autoComplete="off" required error={utr.trim() !== '' && !utrOk ? w.confirmUtrBad : undefined} />
        <MoneyField label={w.confirmAmount} value={amount} onChange={setAmount} mustBePositive required />
        <DateField label={w.confirmDate} value={day} onChange={setDay} max={istDateKey(now)} required />
        {send.error && (
          <p className="ceo-error" role="alert">
            {send.error instanceof ApiError ? send.error.message : w.failed}
          </p>
        )}
      </Modal>
    </>
  );
}

/** The photo as WhatsApp keeps it, asked for through the API and held only while this page is open (as in the chat). */
function Photo({ messageId, name, openNow }: { messageId: string | null; name: string; openNow: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'closed' | 'loading' | 'gone' | 'failed'>('closed');
  const here = useRef(true);
  const load = useCallback(async () => {
    if (!messageId) return;
    setState('loading');
    try {
      const blob = await apiBlob(`/whatsapp/messages/${encodeURIComponent(messageId)}/media`);
      if (here.current) setUrl(URL.createObjectURL(blob));
    } catch (e) {
      if (here.current) setState(isApiError(e) && e.status === 410 ? 'gone' : 'failed');
    }
  }, [messageId]);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // Only when the card first shows: a card that moves up the list later keeps its button.
  const first = useRef(openNow);
  useEffect(() => {
    if (first.current) void load();
  }, [load]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return (
    <div className="iny-photo">
      {url ? (
        <ZoomablePhoto src={url} alt={fill(w.photo, { name })} />
      ) : (
        <div className="iny-photo__empty">
          {!messageId ? (
            w.noPhoto
          ) : state === 'loading' ? (
            w.loadingPhoto
          ) : state === 'gone' ? (
            w.photoGone
          ) : (
            <>
              {state === 'failed' && <span role="alert">{w.photoFailed}</span>}
              <Button onClick={() => void load()}>{state === 'failed' ? w.tryAgain : w.showPhoto}</Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function DecidedList({ rows }: { rows: PaymentCard[] }) {
  const to = useScreenPath();
  return (
    <details className="iny-decided" data-testid="inyora-decided">
      <summary>{`${w.decided} (${rows.length})`}</summary>
      {rows.length === 0 ? (
        <p className="iny-text">{w.decidedNone}</p>
      ) : (
        <ul className="iny-rows">
          {rows.map((p) => (
            <li key={p.id}>
              <div className="iny-rows__main">
                <strong>{p.person.name}</strong> <span className="ceo-sub">{p.person.code}</span>
                <div>{`${amountText(p)} · ${w.utr} ${utrText(p)}`}</div>
                <StatusPill tone={STATUS_TONE[p.status]}>{w.decidedStatus[p.status] ?? p.status}</StatusPill>
              </div>
              {p.conversationId && (
                <ButtonLink to={`${to('CA18-WhatsApp')}?c=${p.conversationId}`} aria-label={`${inyoraEn.open}: ${p.person.name}`}>
                  {w.openChat}
                </ButtonLink>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
