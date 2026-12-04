import { StatusPill } from '../../components/Badge';

/**
 * "Aadhaar partly verified · waiting for Team Lead" (design of 4 Dec 2026, §3): a genuine Aadhaar
 * (UIDAI's signature, 18 or over) whose name is written differently from the registered name. The
 * server sends the words — the status, the reason with both names, the likely cause and what to
 * tell him — only to staff who may already see this person; this box only shows them.
 */
export interface PartlyVerified {
  status: string;
  reason: string;
  hint: string;
  tellHim: string;
  nameKind?: string;
  registeredName?: string;
  nameOnAadhaar?: string;
  /** The Team Lead asked him for another ID (PAN, driving licence or voter ID) meanwhile. */
  anotherIdRequested?: boolean;
}

export function PartlyVerifiedBox({ info, compact = false }: { info: PartlyVerified | null | undefined; compact?: boolean }) {
  if (!info) return null;
  return (
    <div className="warn" role="status" data-testid="partly-verified" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span>
        <StatusPill tone="warn">{info.status}</StatusPill>
      </span>
      <span>{info.reason}</span>
      <span>
        <strong>Likely cause:</strong> {info.hint}
      </span>
      {info.anotherIdRequested ? <span data-testid="partly-verified-another-id">The Team Lead asked him for another ID (PAN, driving licence or voter ID card). His link was sent again.</span> : null}
      {compact ? null : (
        <span data-testid="partly-verified-tell">
          <strong>What to tell him:</strong> “{info.tellHim}”
        </span>
      )}
    </div>
  );
}
