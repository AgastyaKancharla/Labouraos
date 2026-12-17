import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { usePortal } from '../../../portals/PortalContext';
import { clearDraft, draftKey, openOnNextVisit, writeDraft } from './useDraft';
import type { MobileState } from './kit';

/**
 * Unfinished registrations (Master Guide rev 204, 21 Nov): in the call agent
 * console the job seeker, business and referral partner forms are also saved
 * on the server as the agent types (only that agent can read them), so the
 * banner can offer "Resume / Discard" from any screen or another browser.
 * The local draft (useDraft) stays as it was; this mirrors it.
 */
export type DraftKind = 'job_seeker' | 'business' | 'referral';

/** The useDraft form name of each kind. */
export const FORM_OF: Record<DraftKind, string> = { job_seeker: 'job-seeker', business: 'business', referral: 'referral' };
/** The screen that holds each form. */
export const SCREEN_OF: Record<DraftKind, string> = { job_seeker: 'CA08-Register', business: 'CA13-BusinessLead', referral: 'CA15-RegisterReferral' };

export interface ServerDraft {
  id: string;
  kind: DraftKind;
  name: string | null;
  phone: string | null;
  phoneVerified: boolean;
  data: Record<string, unknown>;
  updatedAt: string;
}

export const draftsKey = ['registration-drafts'] as const;

export const draftsApi = {
  mine: () => api.get<{ drafts: ServerDraft[] }>('/registration-drafts'),
  save: (body: { kind: DraftKind; data: unknown; name: string | null; mobile: string | null; otpRequestId?: string | null; createOnly?: boolean }) =>
    api.put<ServerDraft>('/registration-drafts', body),
  discard: (kind: DraftKind) => api.delete<{ deleted: number }>('/registration-drafts', { query: { kind } }),
};

/** What the create routes take for a resumed draft whose number was checked by OTP. */
export function draftOtpRequestId(kind: DraftKind): string {
  return `draft:${kind}`;
}

const VERIFIED_PREFIX = 'laboura.draft.verified.';

function tabStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Resume: the number the draft keeps checked by OTP (this tab only). */
export function rememberResumedCheck(kind: DraftKind, staffId: string | undefined, mobile: string | null) {
  try {
    if (mobile) tabStore()?.setItem(`${VERIFIED_PREFIX}${kind}.${staffId ?? 'anon'}`, mobile);
    else tabStore()?.removeItem(`${VERIFIED_PREFIX}${kind}.${staffId ?? 'anon'}`);
  } catch {
    /* storage blocked: the number is checked again */
  }
}

function resumedCheck(kind: DraftKind, staffId: string | undefined): string | null {
  try {
    return tabStore()?.getItem(`${VERIFIED_PREFIX}${kind}.${staffId ?? 'anon'}`) ?? null;
  } catch {
    return null;
  }
}

/** 10 national digits of a mobile typed or stored any way ("+919845012345" → "9845012345"). */
export function nationalDigits(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * The form's first mobile state: a resumed draft whose number was checked by
 * OTP opens already checked (requestId "draft:<kind>"); otherwise unchecked.
 */
export function initialMobileState(kind: DraftKind, staffId: string | undefined, formMobile: string): MobileState {
  const checked = resumedCheck(kind, staffId);
  if (checked && formMobile && nationalDigits(checked) === nationalDigits(formMobile)) {
    return { mobile: formMobile, requestId: draftOtpRequestId(kind), verifiedAt: null };
  }
  return { mobile: formMobile, requestId: null, verifiedAt: null };
}

/** True only in the call agent console (drafts are the call agent's, not the CEO's or a Team Lead's). */
export function useConsoleDrafts(): boolean {
  const portal = usePortal();
  return portal.key === 'call-agent';
}

/**
 * Saves the form on the server as the agent types (debounced). The OTP request
 * id travels only while the code is fresh, so the server can mark the number
 * checked for this draft; a changed number loses that.
 */
export function useServerDraftSync(
  kind: DraftKind,
  form: object,
  mobile: MobileState,
  name: string,
  opts: {
    disabled?: boolean;
    /** The first save only creates the draft (owner, 17 Dec 2026): a waiting one is never replaced. */
    createFirst?: boolean;
    /** The create-only save worked: this form owns the draft now. */
    onCreated?: () => void;
    /** The server answered that a draft is already waiting (409 draft_exists). */
    onExists?: () => void;
  } = {},
) {
  const enabled = useConsoleDrafts() && !opts.disabled;
  const { session } = useAuth();
  const staffId = session?.staff.id;
  const queryClient = useQueryClient();
  // 29 Nov (browser test): Discard empties the form, and that change used to be autosaved — an
  // empty "Unfinished registration" came back on Home. forget(resetTo) names what the form is
  // reset to; nothing is saved while the form (and mobile) still equal it. Comparing with the
  // known reset state, not waiting for "the next change", means a draft that was already blank
  // cannot swallow the agent's first real edit (review on #209).
  const payload = JSON.stringify(form);
  const formKey = `${payload}|${mobile.mobile}`;
  const latestKey = useRef(formKey);
  latestKey.current = formKey;
  // Nothing is saved while the form is as it opened (a resumed draft is not saved back unchanged); anything typed before
  // saving was allowed is saved as soon as it is (review on #461).
  const openedKey = useRef(formKey);
  const skipKey = useRef<string | null>(null);
  const createFirst = Boolean(opts.createFirst);
  const onCreated = useRef(opts.onCreated);
  onCreated.current = opts.onCreated;
  const onExists = useRef(opts.onExists);
  onExists.current = opts.onExists;
  // One create-only save at a time (review on #463): a second one racing the first would get this form's own 409.
  const creating = useRef(false);
  const [createTick, setCreateTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    if (formKey === openedKey.current) return;
    if (skipKey.current !== null) {
      if (skipKey.current === formKey) return;
      skipKey.current = null;
    }
    if (mobile.requestId !== draftOtpRequestId(kind)) rememberResumedCheck(kind, staffId, null);
    if (createFirst && creating.current) return;
    const id = setTimeout(() => {
      if (createFirst) creating.current = true;
      draftsApi
        .save({
          kind,
          data: JSON.parse(payload),
          name: name.trim() || null,
          mobile: mobile.mobile || null,
          // A number proved without a code (NO_CODE_PROOF) has no code request to keep with the draft.
          otpRequestId: mobile.requestId && !mobile.proof && !mobile.requestId.startsWith('draft:') ? mobile.requestId : null,
          ...(createFirst ? { createOnly: true } : {}),
        })
        .then(() => {
          if (createFirst) onCreated.current?.();
          return queryClient.invalidateQueries({ queryKey: draftsKey });
        })
        .catch((e: unknown) => {
          if (createFirst && isApiError(e) && e.status === 409) onExists.current?.();
        })
        .finally(() => {
          if (!createFirst) return;
          creating.current = false;
          // Edits made while the create was on its way are saved next (now as the owner of the draft).
          setCreateTick((n) => n + 1);
        });
    }, 800);
    return () => clearTimeout(id);
  }, [enabled, kind, payload, formKey, name, mobile.mobile, mobile.requestId, mobile.proof, staffId, queryClient, createFirst, createTick]);

  return {
    /**
     * Discard (on the form) or after the registration is saved: the server copy goes too.
     * `resetTo` is the blank form the screen resets to (its mobile is reset to ""); without it the
     * form as it is now is not saved again.
     */
    forget: (resetTo?: object) => {
      skipKey.current = resetTo ? `${JSON.stringify(resetTo)}|` : latestKey.current;
      rememberResumedCheck(kind, staffId, null);
      if (!enabled) return;
      void draftsApi
        .discard(kind)
        .then(() => queryClient.invalidateQueries({ queryKey: draftsKey }))
        .catch(() => undefined);
    },
  };
}

/** Resume from the banner: the form opens with every field, and the number checked when the draft kept it. */
export function prepareResume(draft: ServerDraft, staffId: string | undefined) {
  writeDraft(draftKey(FORM_OF[draft.kind], staffId), draft.data);
  openOnNextVisit(FORM_OF[draft.kind], staffId, 'draft');
  rememberResumedCheck(draft.kind, staffId, draft.phoneVerified ? draft.phone : null);
}

/** Discard from the banner: the server copy and this browser's copy. */
export async function discardEverywhere(kind: DraftKind, staffId: string | undefined) {
  clearDraft(draftKey(FORM_OF[kind], staffId));
  rememberResumedCheck(kind, staffId, null);
  await draftsApi.discard(kind);
}

/**
 * Whether the server holds a waiting draft of this kind for the signed-in agent (owner, 17 Dec 2026: a new registration
 * opens empty and keeps that draft). Undefined until the first answer; false outside the call agent console.
 */
export function useOtherServerDraft(kind: DraftKind): boolean | undefined {
  const enabled = useConsoleDrafts();
  const { session } = useAuth();
  const drafts = useQuery({ queryKey: draftsKey, queryFn: draftsApi.mine, enabled: enabled && Boolean(session?.staff.id), retry: false, staleTime: 15_000 });
  if (!enabled) return false;
  if (drafts.isError) return false;
  if (!drafts.isFetched && !drafts.data) return undefined;
  return (drafts.data?.drafts ?? []).some((d) => d.kind === kind);
}
