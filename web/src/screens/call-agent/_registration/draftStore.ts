/**
 * The registration drafts kept in this browser (owner, 28 Dec 2026: every unfinished form is kept, with no limit on how
 * many). One localStorage entry per draft, per signed-in staff member. Storage that is full or blocked never breaks a
 * form. Drafts go after DRAFT_KEEP_DAYS, as on the server (rev 204).
 */
export type DraftKind = 'job_seeker' | 'business' | 'vacancy' | 'referral';

/** The useDraft form name of each kind. */
export const FORM_OF: Record<DraftKind, string> = { job_seeker: 'job-seeker', business: 'business', vacancy: 'vacancy', referral: 'referral' };
/** The screen that holds each form. */
export const SCREEN_OF: Record<DraftKind, string> = {
  job_seeker: 'CA08-Register',
  business: 'CA13-BusinessLead',
  vacancy: 'CA09-AddVacancy',
  referral: 'CA15-RegisterReferral',
};

export function kindOfForm(form: string): DraftKind | null {
  return (Object.keys(FORM_OF) as DraftKind[]).find((k) => FORM_OF[k] === form) ?? null;
}

export interface DraftRecord {
  id: string;
  kind: DraftKind;
  /** The name typed so far, or null. */
  name: string | null;
  /** The mobile typed so far, or null. Shown only as its last 4 digits. */
  mobile: string | null;
  /** The section of the form the agent was typing in. */
  section: string | null;
  updatedAt: string;
  data: Record<string, unknown>;
}

const DRAFT_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const DRAFTS_EVENT = 'laboura:drafts';

function prefix(staffId: string | undefined): string {
  return `laboura.drafts.${staffId ?? 'anon'}.`;
}

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function changed() {
  window.dispatchEvent(new Event(DRAFTS_EVENT));
}

export function newDraftId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The name and mobile a form's fields hold, for the list. */
export function describeDraft(kind: DraftKind, data: Record<string, unknown>): { name: string | null; mobile: string | null } {
  if (kind === 'vacancy') {
    const business = (data.business as { name?: unknown } | null | undefined)?.name;
    const trade = data.trade === 'other' ? data.otherTrade : data.trade;
    return { name: [text(business), text(trade)].filter(Boolean).join(' · ') || null, mobile: null };
  }
  return { name: text(data.name) ?? text(data.boardName) ?? text(data.contactName), mobile: text(data.mobile) };
}

export function readRecord(staffId: string | undefined, id: string): DraftRecord | null {
  try {
    const raw = store()?.getItem(prefix(staffId) + id);
    return raw ? (JSON.parse(raw) as DraftRecord) : null;
  } catch {
    return null;
  }
}

export function writeRecord(staffId: string | undefined, record: DraftRecord): void {
  try {
    store()?.setItem(prefix(staffId) + record.id, JSON.stringify(record));
  } catch {
    /* storage full or blocked: the form still works */
  }
  changed();
}

export function removeRecord(staffId: string | undefined, id: string): void {
  try {
    store()?.removeItem(prefix(staffId) + id);
  } catch {
    /* nothing to clear */
  }
  changed();
}

/** Every draft in this browser for this staff member; ones past their keeping time are removed. */
export function listRecords(staffId: string | undefined, now: number = Date.now()): DraftRecord[] {
  const out: DraftRecord[] = [];
  try {
    const s = store();
    if (!s) return out;
    const keys = Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k): k is string => Boolean(k?.startsWith(prefix(staffId))));
    for (const key of keys) {
      try {
        const record = JSON.parse(s.getItem(key) ?? 'null') as DraftRecord | null;
        if (!record?.id) continue;
        if (now - Date.parse(record.updatedAt) > DRAFT_KEEP_MS) s.removeItem(key);
        else out.push(record);
      } catch {
        /* an unreadable entry is skipped */
      }
    }
  } catch {
    /* storage blocked */
  }
  return out;
}
