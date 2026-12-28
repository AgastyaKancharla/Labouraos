import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigationType } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthProvider';
import { describeDraft, FORM_OF, kindOfForm, newDraftId, readRecord, removeRecord, writeRecord, type DraftRecord } from './draftStore';

/**
 * Drafts save automatically, so a dropped call loses nothing (guide, Forms).
 *
 * Every form being typed is its own draft in localStorage (draftStore.ts), with no limit on how many (owner,
 * 28 Dec 2026). It survives a dropped call, a reload, going to another screen, and closing the browser. Opening a form
 * starts a new draft; Resume (the Drafts chip), reload or the browser's Back opens an old one. A draft goes when the
 * form is submitted or discarded. The keys below ("laboura.draft.<form>") only hand a prefill (WhatsApp, a call) to
 * the form, and hold drafts typed before this change until they are moved into the list. Never saved: OTP codes and OTP request
 * ids — any field whose name mentions an OTP is stripped before saving, and
 * the number is checked again on the call back. Drafts saved in the tab by
 * the earlier version (sessionStorage) are still picked up once and moved.
 */
const PREFIX = 'laboura.draft.';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The tab-only store the earlier version used; read once so no draft is lost on the update. */
function legacyStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Field names that hold an OTP code or OTP request id: never written to
 * storage (otp, otpCode, otpRequestId, mobileOtp, mobile_otp, OTP, code,
 * verificationCode). Case-sensitive so a word like "notPresent" is left alone.
 */
const OTP_FIELD = /^otp|Otp|OTP|_otp|^code$|^verificationCode$/;

/** A copy of the draft without any OTP field, at any depth. */
export function withoutOtp<T>(value: T, depth = 0): T {
  if (Array.isArray(value)) return value.map((item) => withoutOtp(item, depth + 1)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      // A bare "code" is only an OTP at the top of the form; nested ones are record codes (RF-0012).
      if (OTP_FIELD.test(key) && (key !== 'code' || depth === 0)) continue;
      out[key] = withoutOtp(item, depth + 1);
    }
    return out as T;
  }
  return value;
}

export function draftKey(form: string, staffId: string | undefined): string {
  return `${PREFIX}${form}.${staffId ?? 'anon'}`;
}

export function readDraft<T>(key: string): T | null {
  try {
    const raw = storage()?.getItem(key) ?? legacyStorage()?.getItem(key);
    return raw ? withoutOtp(JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, value: unknown) {
  try {
    storage()?.setItem(key, JSON.stringify(withoutOtp(value)));
    legacyStorage()?.removeItem(key);
  } catch {
    /* storage full or blocked: the form still works */
  }
}

export function clearDraft(key: string) {
  for (const store of [storage(), legacyStorage()]) {
    try {
      store?.removeItem(key);
    } catch {
      /* storage unavailable: nothing to clear */
    }
  }
}

/** Which copy a registration form opens on its next visit (this tab only): the waiting draft, or a new form's copy. */
const OPEN_PREFIX = 'laboura.draft.open.';

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function openKey(form: string, staffId: string | undefined): string {
  return `${OPEN_PREFIX}${form}.${staffId ?? 'anon'}`;
}

/** The browser copy of a new form typed while an older draft waits (owner, 17 Dec 2026). */
export function newFormKey(key: string): string {
  return `${key}.new`;
}

/**
 * Resume, or a prefill from WhatsApp or the call list: the form opens with that copy on its next visit.
 * 'draft': the waiting draft itself (Resume; its saves replace it). 'seed': a prefill in the main copy whose first
 * save only creates the draft (a draft waiting on the server, even from another browser, is never replaced).
 * 'new': a new form's copy beside a waiting draft.
 */
export type OpenWhich = 'draft' | 'seed' | 'new' | `id:${string}`;

export function openOnNextVisit(form: string, staffId: string | undefined, which: OpenWhich) {
  try {
    tabStorage()?.setItem(openKey(form, staffId), which);
  } catch {
    /* storage blocked: the form opens empty */
  }
}

function readOpen(form: string, staffId: string | undefined): OpenWhich | null {
  try {
    const v = tabStorage()?.getItem(openKey(form, staffId));
    return v === 'draft' || v === 'seed' || v === 'new' || v?.startsWith('id:') ? (v as OpenWhich) : null;
  } catch {
    return null;
  }
}

function forgetOpen(form: string, staffId: string | undefined) {
  try {
    tabStorage()?.removeItem(openKey(form, staffId));
  } catch {
    /* nothing to clear */
  }
}

/** Drafts typed before the list existed move into it (not one that is on its way to a form right now). */
export function moveOldDrafts(staffId: string | undefined) {
  for (const [kind, form] of Object.entries(FORM_OF)) {
    if (readOpen(form, staffId)) continue;
    const main = draftKey(form, staffId);
    for (const [key, id] of [[main, `old-${form}`], [newFormKey(main), `old-${form}-new`]] as const) {
      const data = readDraft<Record<string, unknown>>(key);
      if (!data) continue;
      const k = kind as DraftRecord['kind'];
      writeRecord(staffId, { id, kind: k, ...describeDraft(k, data), section: null, updatedAt: new Date().toISOString(), data });
      clearDraft(key);
    }
  }
}

/** The draft this tab was last typing in each form: a reload or the browser's Back opens it again. */
function currentKey(form: string, staffId: string | undefined): string {
  return `laboura.draft.current.${form}.${staffId ?? 'anon'}`;
}

function readCurrent(form: string, staffId: string | undefined): string | null {
  try {
    return tabStorage()?.getItem(currentKey(form, staffId)) ?? null;
  } catch {
    return null;
  }
}

function writeCurrent(form: string, staffId: string | undefined, id: string | null) {
  try {
    if (id) tabStorage()?.setItem(currentKey(form, staffId), id);
    else tabStorage()?.removeItem(currentKey(form, staffId));
  } catch {
    /* storage blocked */
  }
}

/** The section heading of the field being typed in, when there is one. */
function currentSection(): string | null {
  const heading = document.activeElement?.closest('fieldset.sec')?.querySelector('legend, h2, h3');
  return heading?.textContent?.trim().slice(0, 80) || null;
}

export interface DraftOptions {
  disabled?: boolean;
  /** Fields that alone do not make a draft (a vacancy opened from a business already has the business). */
  ignore?: string[];
}

interface Opened<T> {
  id: string;
  value: T;
  restored: boolean;
  /** A hand-over key (prefill or old draft) to move into the list once the form is on screen. */
  takeKey: string | null;
}

/**
 * `useDraft('job-seeker', empty)` → `[value, setValue, { id, restored, saved, discard, clear }]`. Saving is debounced by
 * 400 ms and also happens when the form closes or the page is hidden. `saved` is the last copy written (what the server
 * copy mirrors). `clear()` after a successful save and `discard()` delete this draft and return its id.
 */
export function useDraft<T extends object>(form: string, empty: T, opts: DraftOptions = {}) {
  const { session } = useAuth();
  const staffId = session?.staff.id;
  const navigation = useNavigationType();
  const disabled = Boolean(opts.disabled);
  const [opened] = useState<Opened<T>>(() => {
    const fresh: Opened<T> = { id: newDraftId(), value: empty, restored: false, takeKey: null };
    if (disabled) return fresh;
    const open = readOpen(form, staffId);
    if (open && !open.startsWith('id:')) {
      const main = draftKey(form, staffId);
      const key = open === 'new' ? newFormKey(main) : main;
      const data = readDraft<T>(key);
      return data ? { ...fresh, value: { ...empty, ...data }, restored: open === 'draft', takeKey: key } : fresh;
    }
    const id = open ? open.slice(3) : navigation === 'POP' ? readCurrent(form, staffId) : null;
    const record = id ? readRecord(staffId, id) : null;
    return record ? { id: record.id, value: { ...empty, ...(record.data as Partial<T>) }, restored: true, takeKey: null } : fresh;
  });
  const [value, setValue] = useState<T>(opened.value);
  const [restored, setRestored] = useState(opened.restored);
  const [id, setId] = useState(opened.id);
  const [saved, setSaved] = useState<DraftRecord | null>(null);

  const ref = useRef({ id: opened.id, baseline: JSON.stringify(opened.value), stored: opened.restored });
  const latest = useRef(value);
  latest.current = value;
  const ignore = opts.ignore;
  const settings = useRef({ form, staffId, disabled, empty, ignore });
  settings.current = { form, staffId, disabled, empty, ignore };

  const write = useCallback((next: T) => {
    const { form, staffId, disabled, empty, ignore } = settings.current;
    const kind = kindOfForm(form) ?? (form as DraftRecord['kind']);
    if (disabled) return;
    const json = JSON.stringify(next);
    const bare = (v: object) => JSON.stringify({ ...v, ...Object.fromEntries((ignore ?? []).map((k) => [k, null])) });
    ref.current.baseline = json;
    if (bare(next) === bare(empty)) {
      // Nothing typed (or all of it rubbed out): no draft.
      if (ref.current.stored) removeRecord(staffId, ref.current.id);
      ref.current.stored = false;
      writeCurrent(form, staffId, null);
      setSaved(null);
      return;
    }
    const data = withoutOtp(next) as Record<string, unknown>;
    const section = currentSection() ?? readRecord(staffId, ref.current.id)?.section ?? null;
    const record: DraftRecord = { id: ref.current.id, kind, ...describeDraft(kind, data), section, updatedAt: new Date().toISOString(), data };
    writeRecord(staffId, record);
    writeCurrent(form, staffId, record.id);
    ref.current.stored = true;
    setSaved(record);
  }, []);

  const flush = useCallback(() => {
    if (JSON.stringify(latest.current) !== ref.current.baseline) write(latest.current);
  }, [write]);

  // On screen: the hand-over is used up, and the tab remembers this draft (or forgets the last one for a new form).
  useEffect(() => {
    if (disabled) return;
    forgetOpen(form, staffId);
    if (opened.takeKey) {
      write(latest.current);
      clearDraft(opened.takeKey);
    } else if (opened.restored) writeCurrent(form, staffId, opened.id);
    else if (!ref.current.stored) writeCurrent(form, staffId, null);
  }, [disabled, form, staffId, opened, write]);

  useEffect(() => {
    if (disabled || JSON.stringify(value) === ref.current.baseline) return;
    const timer = setTimeout(() => write(value), 400);
    return () => clearTimeout(timer);
  }, [value, disabled, write]);

  // Going to another screen or tab, or closing the browser, within the 400 ms still keeps the last words typed.
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
      flush();
    };
  }, [flush]);

  /** Deletes this draft; what is typed after this is a new one. */
  const end = (next: T): string => {
    const gone = ref.current.id;
    removeRecord(staffId, gone);
    writeCurrent(form, staffId, null);
    const fresh = newDraftId();
    latest.current = next;
    ref.current = { id: fresh, baseline: JSON.stringify(next), stored: false };
    setId(fresh);
    setSaved(null);
    setRestored(false);
    return gone;
  };

  return [
    value,
    setValue,
    {
      id,
      restored,
      saved,
      discard: () => {
        setValue(empty);
        return end(empty);
      },
      clear: () => end(latest.current),
    },
  ] as const;
}
