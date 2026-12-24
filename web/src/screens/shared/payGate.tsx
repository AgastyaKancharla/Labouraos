/**
 * Pay before interview (owner, 22 Dec 2026, CEO switch `pay_before_interview`). The server sends each person a `payGate`
 * (`on`, `state`, `reason`); this file only shows it. Words only: staff never see an amount here, just paid / unpaid.
 * With the switch off the server sends `null` (or `on: false`) and nothing here shows.
 */
export interface PayGate {
  on: boolean;
  state: 'unpaid' | 'first' | 'full';
  /** Why he cannot be booked (plain words), or null. */
  reason: string | null;
}

/** True when the switch is on and this job seeker has not paid: listed, marked Unpaid, not bookable. */
export function payBlocked(gate: PayGate | null | undefined): gate is PayGate & { reason: string } {
  return Boolean(gate && gate.on && gate.state === 'unpaid' && gate.reason);
}

/** The Unpaid chip (nothing while the switch is off or the person has paid). */
export function UnpaidChip({ gate }: { gate: PayGate | null | undefined }) {
  return payBlocked(gate) ? <span className="mt-pill mt-warn" data-testid="unpaid-chip">Unpaid</span> : null;
}

/** A Book button that cannot be pressed, with the reason next to it and in its title. */
export function DisabledBook({ gate }: { gate: PayGate | null | undefined }) {
  if (!payBlocked(gate)) return null;
  return (
    <span className="mt-paygate" data-testid="book-disabled">
      <button type="button" className="btn bp" disabled aria-disabled="true" title={gate.reason}>Book interview</button>
      <span className="sub" role="note">{gate.reason}</span>
    </span>
  );
}
