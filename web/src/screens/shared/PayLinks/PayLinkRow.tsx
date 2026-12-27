import { useState, type ReactNode } from 'react';
import { useAuth } from '../../../auth/AuthProvider';
import { Button } from '../../../components/Button';
import { SendLinkButtons, type SendChannel } from '../../../components/SendLinkButtons';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatINR } from '../../../lib/format/money';

export interface PayLinkNumber {
  key: string;
  label: string;
  last4: string;
}

export interface PayLinkButtonData {
  show: boolean;
  canSend: boolean;
  reason: string | null;
  /** The server leaves it out for a Manager. */
  amountPaise?: number;
  toNumbers: PayLinkNumber[];
}

const REASONS = ['do_not_call', 'wrong_number', 'waiting_for_trade', 'under_18', 'no_open_request', 'save_number_first', 'not_your_business', 'role'];

/** The button's words: with the server's amount, or without any rupee figure (a Manager, or no amount given). */
export function usePayLinkLabel() {
  const t = useT();
  const { session } = useAuth();
  const manager = session?.staff.role === 'manager';
  return (key: string, amountPaise?: number, vars: Record<string, string> = {}) =>
    !manager && typeof amountPaise === 'number'
      ? t(key as MessageKey, { ...vars, amount: formatINR(amountPaise) })
      : t((key === 'pl.consent' || key === 'pl.agreement' ? key : `${key}.noMoney`) as MessageKey, vars);
}

/** One link: its own send button, why it cannot be sent when it cannot, and the number it goes to. */
export function PayLinkRow({ label, data, to, run, onSent, memoryKey, testId }: {
  label: string;
  data: { canSend: boolean; reason: string | null };
  to?: ReactNode;
  run: (channel: SendChannel) => Promise<unknown>;
  onSent?: (res: unknown) => void;
  memoryKey: string;
  testId: string;
}) {
  const t = useT();
  return (
    <div className="reg-links__one" data-testid={testId}>
      <SendLinkButtons testId={`${testId}-send`} label={label} run={run} onSent={(res) => onSent?.(res)} disabled={!data.canSend} memoryKey={memoryKey} />
      {!data.canSend && data.reason && (
        <p className="sub">{t((REASONS.includes(data.reason) ? `pl.reason.${data.reason}` : 'pl.reason.other') as MessageKey)}</p>
      )}
      {data.canSend && to}
    </div>
  );
}

/** In a chat the link goes to the chat's own number, so there is one button and no number to pick. */
export function ChatLinkRow({ label, data, onSend, busy, testId }: { label: string; data: { canSend: boolean; reason: string | null }; onSend: () => void; busy?: boolean; testId: string }) {
  const t = useT();
  return (
    <span data-testid={testId} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <Button className="lb-ca-small" loading={busy} disabled={!data.canSend} onClick={onSend}>{label}</Button>
      {!data.canSend && data.reason && (
        <span className="sub">{t((REASONS.includes(data.reason) ? `pl.reason.${data.reason}` : 'pl.reason.other') as MessageKey)}</span>
      )}
    </span>
  );
}

/** In a list row the buttons (and their one request) open only when asked for. */
export function PayLinksToggle({ label, testId, children }: { label: string; testId?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (open) return <>{children}</>;
  return <Button size="compact" variant="primary" onClick={() => setOpen(true)} data-testid={testId}>{label}</Button>;
}
