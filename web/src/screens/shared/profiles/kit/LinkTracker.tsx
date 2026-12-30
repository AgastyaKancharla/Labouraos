import { useState, type ReactNode } from 'react';
import { useToast } from '../../../../components/Toast';
import { sentByOf } from '../../../../components/SendLinkButtons';
import { useT } from '../../../../i18n/I18nProvider';
import type { MessageKey } from '../../../../i18n/en';
import { api } from '../../../../lib/api/client';
import { isApiError } from '../../../../lib/api/errors';
import { StepCell, type StepTone } from './StepRow';
import { SearchSelect } from '../../../../components/fields/SearchSelect';

export interface TrackerCell {
  tone: StepTone;
  title: string;
  text?: ReactNode;
}

export interface TrackerRow {
  key: string;
  name: string;
  hint: string;
  cells: [TrackerCell, TrackerCell, TrackerCell];
  now: { text: string; tone: 'g' | 'a' | 'r' | 'gy' };
  /** Null: no button (finished, not needed). */
  button: 'send' | 'resend' | 'send_again' | null;
  /** What the Send button says, e.g. "Send ₹400 link". */
  sendLabel: string;
  canSend: boolean;
  reason: string | null;
  toNumbers: Array<{ key: string; label: string; last4: string }>;
  send: (to: string | undefined) => Promise<unknown>;
  /** Makes the link for this person, sends nothing; the server audits it. */
  copy: (to: string | undefined) => Promise<{ text: string }>;
}

const REASONS = ['do_not_call', 'wrong_number', 'waiting_for_trade', 'under_18', 'no_open_request', 'save_number_first', 'not_your_business', 'role'];

export function LinkActions({ row, onDone }: { row: TrackerRow; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState<'send' | 'copy' | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const to = picked ?? (row.toNumbers.find((n) => n.key === 'whatsapp') ?? row.toNumbers[0])?.key;
  const run = async (what: 'send' | 'copy') => {
    setBusy(what);
    try {
      if (what === 'send') {
        const res = await row.send(to);
        if (sentByOf(res) === null) toast.error(`${row.name}: not sent. Use Copy and send it yourself.`);
        else toast.success(`${row.name} sent`);
      } else {
        const { text } = await row.copy(to);
        try {
          await navigator.clipboard.writeText(text);
          setShown(null);
          toast.success('Copied. Nothing was sent.');
        } catch {
          // The clipboard can be refused; the text stays on screen to copy by hand.
          setShown(text);
        }
      }
      onDone();
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  };
  const sendWords = row.button === 'resend' ? 'Resend link' : row.button === 'send_again' ? 'Send again' : row.sendLabel;
  return (
    <>
      {row.toNumbers.length > 1 && (
        <SearchSelect className="in" aria-label={`${row.name} goes to`} value={to} onChange={(e) => setPicked(e.target.value)}>
          {row.toNumbers.map((n) => (
            <option key={n.key} value={n.key}>
              {n.label} …{n.last4}
            </option>
          ))}
        </SearchSelect>
      )}
      <div className="row-btns">
        <button type="button" className={`b${row.button === 'resend' ? '' : ' pr'}`} disabled={!row.canSend || busy !== null} onClick={() => void run('send')}>
          {sendWords}
        </button>
        <button type="button" className="b" disabled={!row.canSend || busy !== null} onClick={() => void run('copy')} aria-label={`Copy ${row.name}`}>
          Copy
        </button>
      </div>
      {!row.canSend && row.reason && <p className="s">{t((REASONS.includes(row.reason) ? `pl.reason.${row.reason}` : 'pl.reason.other') as MessageKey)}</p>}
      {shown && <code className="url">{shown}</code>}
    </>
  );
}

/** The links, one row each: Sent → Opened → Finished → Now, with the button that fits the state and Copy beside it. */
export function LinkTracker({ rows, onDone }: { rows: TrackerRow[]; onDone: () => void }) {
  return (
    <div data-testid="link-tracker">
      <div className="trk head" aria-hidden="true">
        <span className="l">Link</span>
        <span className="l">1 · Sent</span>
        <span className="l">2 · Opened</span>
        <span className="l">3 · Finished</span>
        <span className="l" style={{ textAlign: 'right' }}>Now</span>
      </div>
      {rows.map((row) => (
        <div className="trk" key={row.key} role="group" aria-label={row.name} data-testid={`link-${row.key}`}>
          <div>
            <b style={{ fontSize: 13.5 }}>{row.name}</b>
            <div className="s">{row.hint}</div>
          </div>
          {row.cells.map((cell, i) => (
            <StepCell key={i} tone={cell.tone} title={cell.title}>
              {cell.text}
            </StepCell>
          ))}
          <div className="now">
            <span className={`p ${row.now.tone}`}>{row.now.text}</span>
            {row.button && <LinkActions row={row} onDone={onDone} />}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Send by the existing routes; kept here so both profiles send the same way. */
export const sendLink = (path: string, body: Record<string, unknown>) => api.post(path, body);
export const copyLink = (path: string, body: Record<string, unknown>) => api.post<{ text: string }>(path, body);
