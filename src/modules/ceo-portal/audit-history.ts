import { Prisma } from '@prisma/client';

/** One History-card row built from the audit trail (same shape as a status-history row). */
export interface AuditHistoryRow {
  at: string;
  status: string;
  by: string | null;
  reason: string | null;
}

type AuditRow = { action: string; before: Prisma.JsonValue; after: Prisma.JsonValue; reason: string | null; changedFields: string[]; createdAt: Date; actor: { name: string | null } | null };

function obj(v: Prisma.JsonValue): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function istDay(iso: unknown): string | null {
  if (typeof iso !== 'string') return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

/** Business fields whose change is a name correction (the business's own names, not a person's). */
const BUSINESS_NAME_FIELDS = ['name', 'legalName', 'tradeName'];

/**
 * C2-16 (CEO check 5 Dec 2026): what a business's History card shows from the audit trail —
 * pause / unpause, suspend / lift, minimum-wage zone changes and name corrections, each with who,
 * when and the reason. Returns null for any other action.
 */
export function businessAuditHistoryRow(a: AuditRow): AuditHistoryRow | null {
  const by = a.actor?.name ?? null;
  const at = a.createdAt.toISOString();
  const before = obj(a.before);
  const after = obj(a.after);
  switch (a.action) {
    case 'business.paused':
      return { at, status: 'Paused', by, reason: a.reason };
    case 'business.unpaused':
      return { at, status: 'Unpaused', by, reason: a.reason };
    case 'business.suspended': {
      const until = istDay(after.suspendedUntil);
      return { at, status: after.permanent ? 'Suspended permanently' : until ? `Suspended until ${until}` : 'Suspended', by, reason: a.reason };
    }
    case 'business.suspension_lifted':
      return { at, status: 'Suspension lifted', by, reason: a.reason };
    case 'business.minimum_wage_zone_set':
      return { at, status: `Minimum wage zone ${before.minimumWageZone ?? '—'} → ${after.minimumWageZone ?? '—'}`, by, reason: a.reason };
    case 'business.update': {
      const fields = (a.changedFields ?? []).filter((f) => BUSINESS_NAME_FIELDS.includes(f));
      if (!fields.length) return null;
      const parts = fields.map((f) => `${String(before[f] ?? '—')} → ${String(after[f] ?? '—')}`);
      return { at, status: `Name corrected (${parts.join('; ')})`, by, reason: a.reason };
    }
    default:
      return null;
  }
}

/** The audit actions businessAuditHistoryRow reads. */
export const BUSINESS_HISTORY_ACTIONS = ['business.paused', 'business.unpaused', 'business.suspended', 'business.suspension_lifted', 'business.minimum_wage_zone_set', 'business.update'];

/** C2-19: a job seeker's name correction in the History card — that it happened, who and why (no names: personal data). */
export function jobSeekerNameCorrected(a: AuditRow): { at: string; kind: 'name_corrected'; text: string; by: string | null; detail: string | null } | null {
  if (a.action !== 'job_seeker.update' || !(a.changedFields ?? []).includes('name')) return null;
  return { at: a.createdAt.toISOString(), kind: 'name_corrected', text: 'name_corrected', by: a.actor?.name ?? null, detail: a.reason };
}
