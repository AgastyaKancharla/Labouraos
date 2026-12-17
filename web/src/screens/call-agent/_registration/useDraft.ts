import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../auth/AuthProvider';

/**
 * Drafts save automatically, so a dropped call loses nothing (guide, Forms).
 *
 * Kept in localStorage, per signed-in staff member and form, so a draft
 * survives a dropped call, a reload, going to another screen and back, and
 * closing the tab or the browser (owner request, 12 Nov). It is cleared when
 * the form is submitted or discarded. Never saved: OTP codes and OTP request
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
 * `which` is 'draft' for the waiting draft, 'new' for a new form's copy (a prefill while an older draft waits).
 */
export function openOnNextVisit(form: string, staffId: string | undefined, which: 'draft' | 'new') {
  try {
    tabStorage()?.setItem(openKey(form, staffId), which);
  } catch {
    /* storage blocked: the form opens empty */
  }
}

function readOpen(form: string, staffId: string | undefined): 'draft' | 'new' | null {
  try {
    const v = tabStorage()?.getItem(openKey(form, staffId));
    return v === 'draft' || v === 'new' ? v : null;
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

export interface DraftOptions {
  disabled?: boolean;
  /**
   * Owner, 17 Dec 2026: "When I click on resume, it will open. If I click on new registration or any other button, it
   * should open a new form." The form opens empty unless Resume (or a prefill) asked for the draft; a waiting draft is
   * kept, and the new form is kept in this browser beside it until it is saved. `otherDraftExists` is whether the
   * server holds a waiting draft of this form (undefined while not known yet).
   */
  newUnlessResumed?: boolean;
  otherDraftExists?: boolean;
}

interface Opened<T> {
  key: string;
  value: T;
  restored: boolean;
  /** True while a fresh form could still find out that an older draft is waiting on the server. */
  undecided: boolean;
}

/**
 * `useDraft('job-seeker', empty)` → `[value, setValue, { restored, discard, clear, beside, undecided }]`.
 * Saving is debounced by 400 ms; `clear()` after a successful save. `beside` is true when this is a new form typed
 * while an older draft waits: it is kept only in this browser and must not replace or remove the waiting draft.
 */
export function useDraft<T extends object>(form: string, empty: T, opts: DraftOptions = {}) {
  const { session } = useAuth();
  const staffId = session?.staff.id;
  const mainKey = draftKey(form, staffId);
  const disabled = Boolean(opts.disabled);
  const [opened, setOpened] = useState<Opened<T>>(() => {
    if (disabled) return { key: mainKey, value: empty, restored: false, undecided: false };
    const open = opts.newUnlessResumed ? readOpen(form, staffId) : null;
    if (!opts.newUnlessResumed || open) {
      // As before (other forms), or Resume / a prefill / this form reloaded in the tab: open that copy.
      const key = open === 'new' ? newFormKey(mainKey) : mainKey;
      const saved = readDraft<T>(key);
      return { key, value: saved ? { ...empty, ...saved } : empty, restored: Boolean(saved), undecided: false };
    }
    // New registration: an empty form. A waiting draft stays as it is; the new form is kept beside it.
    clearDraft(newFormKey(mainKey));
    if (readDraft(mainKey) || opts.otherDraftExists) return { key: newFormKey(mainKey), value: empty, restored: false, undecided: false };
    return { key: mainKey, value: empty, restored: false, undecided: opts.otherDraftExists === undefined };
  });
  const [value, setValue] = useState<T>(opened.value);
  const [restored, setRestored] = useState(opened.restored);
  const key = opened.key;
  const beside = key !== mainKey;
  const firstRender = useRef(true);

  // The server answered that an older draft waits: this fresh form moves beside it before anything is saved over it.
  useEffect(() => {
    if (!opened.undecided || opts.otherDraftExists === undefined) return;
    setOpened((o) => ({ ...o, key: opts.otherDraftExists ? newFormKey(mainKey) : mainKey, undecided: false }));
  }, [opened.undecided, opts.otherDraftExists, mainKey]);

  // While the form is open the tab remembers which copy it is editing, so a reload brings that copy back; leaving the
  // form (any other screen, New registration again) forgets it, so the next visit is a new form.
  useEffect(() => {
    if (disabled || !opts.newUnlessResumed) return;
    openOnNextVisit(form, staffId, beside ? 'new' : 'draft');
    return () => forgetOpen(form, staffId);
  }, [disabled, opts.newUnlessResumed, form, staffId, beside]);

  useEffect(() => {
    if (disabled || opened.undecided) return;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const id = setTimeout(() => writeDraft(key, value), 400);
    return () => clearTimeout(id);
  }, [value, key, disabled, opened.undecided]);

  return [
    value,
    setValue,
    {
      restored,
      beside,
      undecided: opened.undecided,
      discard: () => {
        clearDraft(key);
        setRestored(false);
        setValue(empty);
      },
      clear: () => {
        clearDraft(key);
        setRestored(false);
      },
    },
  ] as const;
}
